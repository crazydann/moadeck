import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayNumber, database, writes, names } from '../analytics/daily.mjs';
import { sendDay, eventsFor } from '../analytics/export.mjs';

test('한국 자정과 허용된 카운터만 처리', () => {
  const midnight = Date.parse('2026-01-01T00:00:00+09:00');
  assert.equal(dayNumber(midnight), dayNumber(midnight-1)+1);
  const result = writes(dayNumber(), {enter:1, password:42, hidden:-1, visible:101, auth_open:'name'});
  assert.equal(result.length,1);
  assert.equal(result[0].transform.fieldTransforms[0].increment.integerValue,'1');
  const rules = readFileSync(new URL('../firebase/firestore.rules',import.meta.url),'utf8');
  assert.ok(names.size <= 200);
  for (const name of names) assert.ok(rules.includes("'" + name + "'"), name);
});

test('전날 20회 이상 합계만 전송하며 재시도 ID는 고정한다', async () => {
  const day = dayNumber()-1;
  const row = (name,n) => ({document:{name:database+'/dailyCounts/'+day+'/metrics/'+name,
    updateTime:'secret',fields:{total:{integerValue:String(n)},private:{stringValue:'secret'}}}});
  const rows = [row('enter',20),row('hidden',19),row('secret',22)];
  const calls = [];
  assert.equal(await sendDay(day,'test',async (url,options) => {
    calls.push([url,JSON.parse(options.body)]);
    return Response.json(calls.length === 1 ? rows : {events_ingested:1});
  }),1);
  assert.equal(calls.length,2);
  assert.ok(!JSON.stringify(calls[0]).includes('test'));
  assert.deepEqual(calls[1][1].events, eventsFor(day,rows));
  assert.equal(calls[1][1].events[0].event_properties.count,20);
  assert.doesNotMatch(JSON.stringify(calls[1]),/secret|hidden|user_id/);
  await assert.rejects(sendDay(day+1,'test'));
  await assert.rejects(sendDay(day,'test',async () => Response.json({}, {status:403})));
});
