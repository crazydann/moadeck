import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app.js';

// 모든 예시 데이터는 테스트마다 새로 만든 임시 DB에만 기록한다.
const maker = { name: '예시_제작자', password: randomUUID() };
const reader = { name: '예시_독자', password: randomUUID() };
const draft = {
  type: 'made',
  title: '예시 일정표',
  body: '예시 일정을 정리해요.',
  url: 'https://example.com/calendar',
  feedback: '',
  tags: ['달력'],
};

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'moadeck-test-'));
  let server;
  let origin;
  const stop = () => new Promise((resolve) => server.close(resolve));
  t.after(async () => {
    if (server?.listening) await stop();
    await rm(dir, { recursive: true, force: true });
  });
  async function start() {
    if (server?.listening) await stop();
    server = createApp({ dbPath: join(dir, 'test.sqlite') });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  }
  await start();

  function client() {
    let cookie;
    return async function request(method, path, data, status = 200, headers = {}) {
      const res = await fetch(origin + '/api' + path, {
        method,
        headers: {
          origin,
          'content-type': 'application/json',
          ...(cookie && { cookie }),
          ...headers,
        },
        body: JSON.stringify(data),
      });
      const result = await res.json();
      assert.equal(res.status, status, `${method} ${path} → ${res.status} ${result.error ?? ''}`);
      if (status >= 400) assert.match(result.error, /[가-힣]/);
      if ((path === '/signup' || path === '/login') && res.ok) {
        const session = res.headers.get('set-cookie');
        assert.match(session, /HttpOnly/i);
        assert.match(session, /SameSite=(Strict|Lax)/i);
        cookie = session.split(';')[0];
      }
      // 로그아웃 이후에도 이전 쿠키를 보내 서버의 세션 폐기 여부를 검사한다.
      return result;
    };
  }
  const author = client();
  const { user } = await author('POST', '/signup', maker, 201);
  return { author, user, guest: client(), restart: start };
}

test('계정 검증, 중복 가입 방지, 로그아웃 후 세션 폐기 및 재로그인', async (t) => {
  const { author, guest, user } = await setup(t);
  assert.deepEqual(user, { id: user.id, name: maker.name });
  assert.deepEqual(await author('GET', '/me'), { user });
  assert.deepEqual(await guest('GET', '/me'), { user: null });
  await guest('POST', '/signup', { ...maker, name: '<예시>' }, 400);
  await guest('POST', '/signup', { ...reader, password: '짧음' }, 400);
  await guest('POST', '/signup', { ...maker, name: maker.name.normalize('NFD') }, 409);
  await guest('POST', '/login', { ...maker, password: randomUUID() }, 401);
  await author('POST', '/logout', {});
  assert.deepEqual(await author('GET', '/me'), { user: null });
  assert.deepEqual((await guest('POST', '/login', maker)).user, user);
});

test('비회원 읽기와 쓰기 권한 분리, 다른 출처의 요청과 잘못된 본문 차단', async (t) => {
  const { author, guest } = await setup(t);
  await guest('POST', '/posts', draft, 401);
  await guest('GET', '/posts?scope=mine', undefined, 401);
  await guest('GET', '/posts?scope=saved', undefined, 401);
  await author('POST', '/posts', draft, 403, { origin: 'https://example.com' });
  await author('POST', '/posts', draft, 415, { 'content-type': 'text/plain' });
  await author('POST', '/posts', null, 400);
  await author('POST', '/posts', { ...draft, body: '가'.repeat(23000) }, 413);
  assert.equal((await guest('GET', '/posts')).total, 0);
  const { post } = await author('POST', '/posts', draft, 201);
  const path = '/posts/' + post.id;
  assert.deepEqual((await guest('GET', path)).post, post);
  await guest('POST', path + '/comments', { body: '예시 댓글' }, 401);
  await guest('PUT', path + '/save', {}, 401);
  await guest('PATCH', path, draft, 401);
  await guest('DELETE', path, {}, 401);
});

test('유형별 필수 입력, 안전한 링크, 태그와 본문 길이 검사', async (t) => {
  const { author } = await setup(t);
  for (const invalid of [
    { type: 'other' },
    { title: '  ' },
    { body: '가'.repeat(5001) },
    { url: '' },
    { url: 'javascript:alert(1)' },
    { url: 'file:///example.html' },
    { url: 'https://example@example.com' },
    { type: 'test', feedback: '  ' },
    { type: 'test', feedback: '예시 질문', url: '' },
    { feedback: '가'.repeat(301) },
    { tags: ['<예시>'] },
    { tags: ['예시1', '예시2', '예시3', '예시4', '예시5'] },
  ]) {
    await author('POST', '/posts', { ...draft, ...invalid }, 400);
  }
  assert.equal((await author('GET', '/posts')).total, 0);
});

test('네 유형의 공개 피드와 유형 필터, 제목·내용·태그·피드백 검색', async (t) => {
  const { author, guest } = await setup(t);
  await author('POST', '/posts', draft, 201);
  await author('POST', '/posts', { ...draft, type: 'test', feedback: '예시 탐색 메뉴는 어때요?' }, 201);
  await author(
    'POST',
    '/posts',
    { ...draft, type: 'need', url: '', title: '예시 요청', tags: ['Desk'] },
    201,
  );
  await author('POST', '/posts', { ...draft, type: 'free', url: '', body: '예시 CAFÉ 진행률 90%' }, 201);
  const types = async (query) => (await guest('GET', '/posts?' + query)).posts.map((post) => post.type);
  assert.deepEqual(await types('sort=latest'), ['free', 'need', 'test', 'made']);
  assert.deepEqual(await types('type=test'), ['test']);
  assert.deepEqual(await types('q=요청'), ['need']);
  assert.deepEqual(await types('q=desk'), ['need']);
  assert.deepEqual(await types('q=CAFÉ'), ['free']);
  assert.deepEqual(await types('q=탐색'), ['test']);
  assert.deepEqual(await types('q=' + '탐색'.normalize('NFD')), ['test']);
  assert.deepEqual(await types('q=%25'), ['free']);
  assert.deepEqual(await types('q=달력&type=need'), []);
});

test('잘못된 필터·페이지와 너무 긴 검색어에는 오류를 반환한다', async (t) => {
  const { guest } = await setup(t);
  for (const query of [
    'page=0',
    'type=other',
    'scope=unknown',
    'sort=invalid',
    'q=' + '가'.repeat(101),
  ]) {
    await guest('GET', '/posts?' + query, undefined, 400);
  }
});

test('최신순 페이지 경계에서 중복이나 누락이 없다', async (t) => {
  const { author } = await setup(t);
  const ids = [];
  for (let i = 1; i <= 16; i++) {
    const { post } = await author('POST', '/posts', { ...draft, title: '예시 글 ' + i }, 201);
    ids.unshift(post.id);
  }
  const first = await author('GET', '/posts');
  const second = await author('GET', '/posts?page=2');
  assert.equal(first.total, 16);
  assert.equal(first.posts.length, 15);
  assert.deepEqual(
    [...first.posts, ...second.posts].map((post) => post.id),
    ids,
  );
});

test('댓글과 제작자 답글, 글 사이의 잘못된 참조 차단 및 최근 댓글순', async (t) => {
  const { author, guest, user } = await setup(t);
  const { user: visitor } = await guest('POST', '/signup', reader, 201);
  const create = async (title) => (await author('POST', '/posts', { ...draft, title }, 201)).post.id;
  const first = await create('예시 글 1');
  const second = await create('예시 글 2');
  const third = await create('예시 글 3');
  const path = '/posts/' + first;
  const comments = path + '/comments';
  await guest('POST', comments, { body: ' ' }, 400);
  await guest('POST', comments, { body: '가'.repeat(1001) }, 400);
  const { comment } = await guest('POST', comments, { body: '예시 댓글' }, 201);
  assert.deepEqual(comment.author, visitor);
  const reply = { body: '예시 답변', parentId: comment.id };
  const other = '/posts/' + second + '/comments';
  await author('POST', other, reply, 400);
  await guest('POST', other, { body: '다른 예시 댓글' }, 201);
  const recent = async () => (await guest('GET', '/posts?sort=comments')).posts.map((post) => post.id);
  assert.deepEqual(await recent(), [second, first, third]);
  const { comment: answer } = await author('POST', comments, reply, 201);
  assert.deepEqual(answer.author, user);
  assert.equal(answer.parentId, comment.id);
  await guest('POST', comments, { ...reply, parentId: answer.id }, 400);
  const detail = await guest('GET', path);
  assert.deepEqual(detail.comments, [comment, answer]);
  assert.equal(detail.post.commentCount, 2);
  assert.deepEqual(await recent(), [first, second, third]);
});

test('개인 저장함과 내 글 분리, 작성자 전용 수정·삭제, 재시작 후 데이터 유지', async (t) => {
  const { author, guest, restart } = await setup(t);
  await guest('POST', '/signup', reader, 201);
  const { post } = await author('POST', '/posts', draft, 201);
  const path = '/posts/' + post.id;
  assert.equal((await guest('GET', '/posts?scope=mine')).total, 0);
  assert.equal((await author('GET', '/posts?scope=mine')).total, 1);
  await guest('PATCH', path, draft, 403);
  await guest('DELETE', path, {}, 403);
  await guest('PUT', path + '/save', {});
  await guest('PUT', path + '/save', {});
  assert.equal((await author('GET', '/posts?scope=saved')).total, 0);
  assert.equal((await guest('GET', '/posts?scope=saved')).total, 1);
  assert.equal((await guest('GET', path)).post.saved, true);
  await guest('DELETE', path + '/save', {});
  assert.equal((await guest('GET', '/posts?scope=saved')).total, 0);
  await guest('PUT', path + '/save', {});
  const title = '예시 수정본';
  await author('PATCH', path, { ...draft, title });
  await restart();
  await guest('POST', '/login', reader);
  await author('POST', '/login', maker);
  assert.equal((await guest('GET', '/posts?scope=saved')).posts[0].title, title);
  await author('DELETE', path, {});
  await guest('GET', path, undefined, 404);
  await guest('POST', path + '/comments', { body: '예시 댓글' }, 404);
  assert.equal((await guest('GET', '/posts?scope=saved')).total, 0);
  assert.equal((await author('GET', '/posts')).total, 0);
});

test('MOA_DB에 기존 다른 DB를 지정하면 스키마와 데이터를 변경하지 않는다', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'moadeck-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const dbPath = join(dir, 'other.sqlite');
  const other = new DatabaseSync(dbPath);
  other.exec("CREATE TABLE legacy (title TEXT); INSERT INTO legacy VALUES ('예시');");
  other.close();
  assert.throws(() => createApp({ dbPath }), /MOA_DB/);
  const check = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.equal(check.prepare('SELECT count(*) AS n FROM sqlite_schema').get().n, 1);
    assert.equal(check.prepare('SELECT title FROM legacy').get().title, '예시');
    assert.equal(check.prepare('PRAGMA application_id').get().application_id, 0);
  } finally {
    check.close();
  }
});

test('조회수는 본인을 제외하고 인기순 및 상세에 반영한다', async t => {
  const { author, guest } = await setup(t);
  const { post } = await author('POST', '/posts', draft, 201);
  await author('POST', '/posts', draft, 201);
  const path = '/posts/' + post.id;
  assert.equal((await author('POST', path + '/view', {})).viewCount, 0);
  assert.equal((await guest('POST', path + '/view', {})).viewCount, 1);
  assert.equal((await guest('GET', path)).post.viewCount, 1);
  assert.equal((await guest('GET', '/posts?sort=popular')).posts[0].id, post.id);
  await author('DELETE', path);
  await guest('POST', path + '/view', {}, 404);
});
