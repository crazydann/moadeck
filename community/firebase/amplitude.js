import { createInstance, Types } from '@amplitude/analytics-browser/lite';

const endpoint = 'https://api2.amplitude.com/2/httpapi';

// A new instance and abort signal belong to one uninterrupted consent period.
export async function start(apiKey, deviceId) {
  const client = createInstance();
  const controller = new AbortController();
  const { signal } = controller;

  // Register before init. The SDK's context plugin adds session and user-agent
  // fields even in Lite. Rebuild each event from the app's validated input only.
  client.add({
    name: 'moadeck-privacy',
    type: 'enrichment',
    async execute({ event_type, time, insert_id, extra }) {
      if (signal.aborted || !extra?.moadeck) return null;
      return {
        event_type,
        event_properties: extra.moadeck,
        device_id: deviceId,
        ip: '0.0.0.0',
        time,
        insert_id,
      };
    },
  });

  await client.init(apiKey, {
    instanceName: 'moadeck',
    deviceId,
    identityStorage: 'none',
    // A disabled persistence provider selects the SDK's in-memory queue.
    storageProvider: { isEnabled: async () => false },
    autocapture: false,
    fetchRemoteConfig: false,
    enableDiagnostics: false,
    trackingOptions: { ipAddress: false, language: false, platform: false },
    offline: Types.OfflineDisabled,
    logLevel: Types.LogLevel.None,
    flushIntervalMillis: 250,
    flushMaxRetries: 1,
    serverUrl: endpoint,
    transport: { type: 'fetch', enableKeepalive: false, referrerPolicy: 'no-referrer' },
    httpClient: {
      async send(url, options) {
        // SDK opt-out alone does not cancel events already in its flush queue.
        if (signal.aborted || url !== endpoint || options.method !== 'POST') {
          throw new Error('Analytics upload blocked');
        }
        return fetch(endpoint, { ...options, credentials: 'omit', redirect: 'error', signal });
      },
    },
  }).promise;

  return {
    track(name, properties) {
      if (signal.aborted) return;
      return client.track(name, undefined, { extra: { moadeck: { ...properties } } }).promise;
    },
    stop() {
      if (signal.aborted) return;
      controller.abort();
      client.setOptOut(true);
      client.setDeviceId('');
    },
  };
}
