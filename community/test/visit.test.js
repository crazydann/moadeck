import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { counter } from '../server/counts.js';
import { createVisit } from '../analytics/visit.mjs';

test('한 방문 안에서만 순서대로 완료하고 입력값과 종료 후 행동을 버린다', () => {
  const events = [];
  const v = createVisit(key => events.push(key));
  v.begin(0);
  for (const name of ['screen_detail', 'service_click','screen_feed','secret@example.org',
    'screen_detail','service_click','service_click','pagehide','comment_success']) v.action(name, 1000);
  assert.equal(events.filter(x => x === 'complete_discovery').length, 1);
  assert.equal(events.at(-1), 'exit_detail');
  assert.doesNotMatch(JSON.stringify(events), /secret|example|comment_success/);
});

test('숨겨진 시간 제외', () => {
  const events = [];
  const v = createVisit(key => events.push(key));
  v.begin(0);
  v.action('screen_feed',1000);
  v.action('hidden',3000);
  v.action('visible',92000);
  v.action('screen_detail',96000);
  v.action('pagehide',98000);
  assert.deepEqual(events.filter(x => x.startsWith('duration')), ['duration_feed_5_30','duration_detail_0_5']);
});

test('집계 서버는 잘못된 요청 전체를 버리고 20건부터 합계만 기록한다', async () => {
  const db = new DatabaseSync(':memory:');
  const c = counter(db);
  const send = data => c.ingest({method:'POST',headers:{'content-type':'application/json','sec-fetch-site':'same-origin'},
    iterator: () => [Buffer.from(JSON.stringify(data))]});
  const totals = () => db.prepare('SELECT * FROM product_counts').all().map(row => ({...row}));
  await assert.rejects(send({enter:1,email:1}));
  await assert.rejects(send({enter:'name'}));
  await send({enter:19});
  c.commit();
  assert.deepEqual(totals(), []);
  await send({enter:1, impression_card:1});
  c.commit();
  assert.deepEqual(totals(), [{metric:'enter',total:20}]);
  db.close();
});
