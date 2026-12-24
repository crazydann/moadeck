import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { calculateMetrics } from '../analytics/metrics.mjs';

// 테스트 전용 예시 이벤트다. 실제 계정, 프로젝트, 서비스와 연결하지 않는다.
const cutoff = '2026-06-08T00:00:00Z';
const key = (n) => n.toString(16).padStart(64, '0');
const at = (hours) => new Date(Date.UTC(2026, 5, 1) + hours * 3600000).toISOString();

function example(num, hours, props = {}) {
  return {
    event_type: 'post_published',
    event_time: at(hours),
    event_properties: {
      app: 'moadeck',
      schema_version: 1,
      post_key: key(num),
      post_type: 'made',
      ...props,
    },
  };
}

function feedback(num, hours, thread, props = {}) {
  const event = example(num, hours, {
    thread_key: key(thread),
    is_author: false,
    is_reply: false,
    parent_is_author: false,
    ...props,
  });
  return { ...event, event_type: 'comment_published' };
}

function reply(num, hours, thread, props) {
  return feedback(num, hours, thread, { is_author: true, is_reply: true, ...props });
}

test('발행 글 단위로 중복을 제거하고 같은 스레드의 제작자 답변만 집계한다', async () => {
  const events = [
    example(1, 0),
    example(1, 1),
    example(2, 0, { post_type: 'test' }),
    example(3, 0),
    feedback(1, 9, 12),
    feedback(1, 2, 11),
    feedback(1, 2, 11),
    reply(1, 11, 12),
    reply(1, 12, 12),
    feedback(2, 4, 21),
    reply(2, 8, 22),
    reply(2, 8, 11),
    reply(2, 1, 21),
    reply(2, 5, 21, { parent_is_author: true }),
    reply(2, 5, 21, { parent_is_author: null }),
    feedback(3, 2, 31, { is_author: true }),
    feedback(3, 3, 31, { is_reply: true }),
    feedback(3, 4, 32, { thread_key: '예시' }),
    feedback(3, 5, 33, { is_author: 'false' }),
    feedback(3, 6, 34, { parent_is_author: undefined }),
    feedback(3, 7, 35, { app: 'example' }),
  ];
  const { totals } = await calculateMetrics(events.reverse(), cutoff);
  assert.deepEqual(totals, {
    published: 3,
    pending: 0,
    eligible: 3,
    with_feedback: 2,
    with_maker_reply: 1,
    feedback_coverage: 2 / 3,
    maker_reply_coverage: 1 / 2,
    median_first_feedback_hours: 3,
  });
});

test('발행 시각부터 168시간 미만만 인정하고 관찰이 끝나지 않은 글은 분모에서 뺀다', async () => {
  const { totals } = await calculateMetrics(
    [
      example(1, 0),
      feedback(1, -1, 10),
      feedback(1, 168, 11),
      example(2, 0),
      feedback(2, 167.5, 20),
      reply(2, 168, 20),
      example(3, 1),
      feedback(3, 2, 30),
      reply(3, 3, 30),
      example(4, 169),
      feedback(4, 170, 40),
    ],
    cutoff,
  );
  assert.deepEqual(totals, {
    published: 3,
    pending: 1,
    eligible: 2,
    with_feedback: 1,
    with_maker_reply: 0,
    feedback_coverage: 0.5,
    maker_reply_coverage: 0,
    median_first_feedback_hours: 167.5,
  });
});

test('시간대 없는 Amplitude 시각은 UTC이며 한국 월요일 0시에 발행 주차가 바뀐다', async () => {
  const report = await calculateMetrics(
    [
      { ...example(1, 0), event_time: '2026-05-31 15:00:00.000000' },
      { ...example(2, 0), event_time: '2026-05-31T14:59:59.999Z' },
      feedback(1, -8, 10),
    ],
    '2026-06-08T00:00:00+09:00',
  );
  assert.equal(report.as_of, '2026-06-07T15:00:00.000Z');
  assert.deepEqual(
    report.cohorts.map((group) => group.week_kst),
    ['2026-05-25', '2026-06-01'],
  );
  assert.equal(report.cohorts[0].feedback_coverage, 0);
  assert.equal(report.cohorts[0].maker_reply_coverage, null);
  assert.equal(report.cohorts[1].median_first_feedback_hours, 1);
});

test('대상 외 이벤트·잘못된 시각·키를 무시하고 분모가 없으면 null을 반환한다', async () => {
  const events = [
    null,
    {},
    example(1, 0, { post_type: 'free' }),
    example(2, 0, { post_type: 'need' }),
    example(3, 0, { schema_version: '1' }),
    example(4, 0, { app: 'example' }),
    { ...example(5, 0), event_time: undefined },
    { ...example(6, 0), event_time: '2026-02-30T00:00:00Z' },
    example(7, 0, { post_key: '예시' }),
    feedback(8, 2, 10),
    reply(8, 3, 10),
  ];
  const report = await calculateMetrics(events, cutoff);
  assert.deepEqual(report.cohorts, []);
  assert.equal(report.totals.published, 0);
  assert.equal(report.totals.feedback_coverage, null);
  assert.equal(report.totals.maker_reply_coverage, null);
  assert.equal(report.totals.median_first_feedback_hours, null);
  await assert.rejects(calculateMetrics([], undefined));
  await assert.rejects(calculateMetrics([], '2026-05-32T00:00:00Z'));
});

test('NDJSON 표준 입력과 파일 결과가 같고 오류에도 개인 정보나 내부 키를 출력하지 않는다', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'moadeck-example-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'EXAMPLE_PRIVATE.ndjson');
  const script = fileURLToPath(new URL('../analytics/metrics.mjs', import.meta.url));
  const row = JSON.stringify({ ...example(1, 0), user_id: 'EXAMPLE_PRIVATE' }) + '\n';
  writeFileSync(file, row);
  function run(args, input) {
    const result = spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' });
    assert.doesNotMatch(result.stdout + result.stderr, /EXAMPLE_PRIVATE|[a-f0-9]{64}/i);
    return result;
  }
  const args = ['--as-of', cutoff];
  const stdin = run(args, row);
  const disk = run([...args, file], '');
  assert.equal(stdin.status, 0);
  assert.equal(disk.status, 0);
  assert.equal(JSON.parse(stdin.stdout).totals.published, 1);
  assert.equal(stdin.stdout, disk.stdout);
  assert.equal(run(args, row + 'EXAMPLE_PRIVATE').status, 1);
  assert.equal(run([], row).status, 1);
});
