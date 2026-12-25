import assert from 'node:assert/strict';
import test from 'node:test';
import { feedGroups } from '../feed.js';

const missingIndex = Object.assign(new Error('The query requires an index.'), {
  code: 'failed-precondition',
});

async function* failure(error = missingIndex) {
  throw error;
}

function example(id, created, commented = null) {
  const time = (nanoseconds) => ({ seconds: 100, nanoseconds });
  return {
    id,
    data: () => ({
      createdAt: time(created),
      lastCommentAt: commented === null ? null : time(commented),
    }),
  };
}

test('색인 조회가 성공하면 원래 순서와 묶음을 유지한다', async () => {
  const groups = [[example('a', 1)], [example('b', 2)]];
  assert.deepEqual(await Array.fromAsync(feedGroups(groups, assert.fail, 'latest')), groups);
});

test('색인 누락 외 오류와 이미 일부 결과를 반환한 뒤의 오류는 그대로 전달한다', async () => {
  for (const error of [
    { code: 'permission-denied', message: missingIndex.message },
    { code: 'failed-precondition', message: 'The database is not ready.' },
  ]) {
    await assert.rejects(Array.fromAsync(feedGroups(failure(error), assert.fail, 'latest')), error);
  }
  async function* interrupted() {
    yield [example('a', 1)];
    throw missingIndex;
  }
  const groups = feedGroups(interrupted(), assert.fail, 'latest');
  assert.equal((await groups.next()).value[0].id, 'a');
  await assert.rejects(groups.next(), missingIndex);
});

test('색인이 없으면 모든 공개 글을 시각과 문서 ID 내림차순으로 정렬하고 댓글 없는 글을 뒤에 둔다', async () => {
  const docs = [
    example('Z', 10),
    example('a', 10),
    example('b', 2, 21),
    example('c', 1, 22),
    example('d', 3, 21),
  ];
  const read = async (size, cursor) => {
    assert.equal(size, 50);
    assert.equal(cursor, undefined);
    return docs;
  };
  async function ids(sort) {
    const groups = await Array.fromAsync(feedGroups(failure(), read, sort));
    return groups.flat().map((item) => item.id);
  }
  assert.deepEqual(await ids('latest'), ['a', 'Z', 'd', 'b', 'c']);
  assert.deepEqual(await ids('comments'), ['c', 'd', 'b', 'a', 'Z']);
});

test('정확히 50개일 때 다음 1개를 확인하고 51개부터는 부분 목록을 반환하지 않는다', async () => {
  const docs = Array.from({ length: 51 }, (_, i) => example(String(i), i));
  for (const count of [50, 51]) {
    const calls = [];
    const read = async (size, cursor) => {
      calls.push([size, cursor]);
      const start = cursor ? docs.indexOf(cursor) + 1 : 0;
      return docs.slice(start, Math.min(count, start + size));
    };
    const groups = feedGroups(failure(), read, 'latest');
    if (count === 50) {
      const { value } = await groups.next();
      assert.deepEqual(value, docs.slice(0, 50).reverse());
    } else {
      await assert.rejects(groups.next(), { status: 503, message: /복합 색인/ });
    }
    assert.deepEqual(calls, [
      [50, undefined],
      [1, docs[49]],
    ]);
  }
});

test('인기순은 페이지를 합쳐 누적 조회수로 정렬하고 동점과 기존 글은 최신순을 유지한다', async () => {
  const post = (id, viewCount) => ({ id, data: () => ({ viewCount }) });
  const pages = [[post('a'), post('b', 1)], [post('c', 4), post('d', 1), post('e', 0)]];
  const result = await Array.fromAsync(feedGroups(pages, assert.fail, 'popular'));
  assert.deepEqual(result.flat().map(p => p.id), ['c', 'b', 'd', 'a', 'e']);
});
