import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

// 실제 SDK를 실행하되 모듈을 불러오기 전에 전송을 로컬 함수로 대체한다.
const key = 'example-project';
const success = () => Response.json({ code: 200, events_ingested: 1 });

test('분석 SDK는 URL·계정 정보 없이 수동 이벤트만 보내며 쿠키와 브라우저 저장소에 접근하지 않는다', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async () => success());
  const accesses = [];
  function override(name, descriptor) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, ...descriptor });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) {
    override(name, {
      get: () => {
        accesses.push(name);
      },
    });
  }
  override('location', {
    value: new URL('https://example.test/?ampSessionId=123&deviceId=private&query=private'),
  });
  override('document', {
    value: {
      referrer: 'https://private.example/',
      get cookie() {
        accesses.push('cookie read');
        return '';
      },
      set cookie(value) {
        accesses.push('cookie write');
      },
    },
  });

  const { start } = await import('../amplitude.js');
  const sdk = await start(key, 'anonymous-device');
  t.after(sdk.stop);
  await delay(300);
  assert.equal(requests.mock.callCount(), 0);
  const props = { type: 'made' };
  const pending = sdk.track('feed_viewed', props);
  props.unwanted = 'private';
  assert.equal((await pending).code, 200);
  assert.deepEqual(accesses, []);
  assert.equal(requests.mock.callCount(), 1);
  const [url, options] = requests.mock.calls[0].arguments;
  assert.equal(url, 'https://api2.amplitude.com/2/httpapi');
  assert.equal(options.method, 'POST');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.keepalive, false);
  assert.doesNotMatch(options.body, /private/);
  const payload = JSON.parse(options.body);
  assert.equal(payload.api_key, key);
  assert.equal(payload.events.length, 1);
  const { time, insert_id, ...event } = payload.events[0];
  assert.ok(Number.isSafeInteger(time));
  assert.match(insert_id, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(event, {
    event_type: 'feed_viewed',
    event_properties: { type: 'made' },
    device_id: 'anonymous-device',
    ip: '0.0.0.0',
  });
});

test(
  '동의 철회는 전송 대기·진행 중 요청을 막고 재동의 시 새 기기 ID를 사용한다',
  { timeout: 5000 },
  async (t) => {
    const started = Promise.withResolvers();
    let hold = true;
    const requests = t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
      if (!hold) return success();
      started.resolve(signal);
      await delay(3000, null, { signal });
      return success();
    });
    const { start } = await import('../amplitude.js');
    const first = await start(key, 'anonymous-one');
    t.after(first.stop);
    const queued = first.track('queued');
    await delay(40);
    first.stop();
    await queued;
    assert.equal(requests.mock.callCount(), 0);

    const second = await start(key, 'anonymous-two');
    t.after(second.stop);
    const inFlight = second.track('in_flight');
    const signal = await started.promise;
    second.stop();
    assert.equal(signal.aborted, true);
    await inFlight;
    await second.track('after_stop');

    hold = false;
    const third = await start(key, 'anonymous-three');
    t.after(third.stop);
    assert.equal((await third.track('new_consent')).code, 200);
    assert.equal(requests.mock.callCount(), 2);
    const { events } = JSON.parse(requests.mock.calls[1].arguments[1].body);
    assert.equal(events.length, 1);
    assert.equal(events[0].device_id, 'anonymous-three');
  },
);
