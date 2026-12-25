import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../pages/counts.js';

test('한국 자정 기준으로 글, 댓글, 답글을 각각 집계하고 조회는 누적만 표시', () => {
  const now = Date.parse('2026-01-31T15:01:00Z');
  const result = summarize([
    { time:'2026-01-01T15:00:00Z', type:'made', views:9, comments:[
      { time:'2026-01-25T15:00:00Z', reply:false },
      { time:'2026-01-31T15:00:00Z', reply:true },
    ] },
    { time:'2026-01-31T14:59:59Z', type:'test', views:0, comments:[] },
  ], now);
  assert.deepEqual(result.periods.map(p => [p.posts,p.comments,p.replies]),
    [[0,0,1],[1,1,1],[1,1,1],[2,1,1]]);
  assert.equal(result.types.at(-1).views,9);
  assert.equal(result.viewed,1);
  assert.equal(result.discussed,1);
  assert.equal(result.answered,1);
  assert.equal(summarize([],now).types.at(-1).posts,0);
});
