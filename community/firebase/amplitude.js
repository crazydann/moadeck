import { createInstance, Types } from '@amplitude/analytics-browser/lite';

const endpoint = 'https://api2.amplitude.com/2/httpapi';


export async function start() {
  const apiKey = __PUBLIC_KEY__;
  const deviceId = crypto.randomUUID();
  const session = Date.now();
  const client = createInstance();

  // Register before init. The SDK's context plugin adds session and user-agent
  // fields even in Lite. Rebuild each event from the app's validated input only.
  client.add({
    name: 'moadeck-privacy',
    type: 'enrichment',
    async execute({ event_type, time, insert_id, extra }) {
      if (!extra?.moadeck) return null;
      return {
        event_type,
        event_properties: {app:"moadeck", schema_version:2},
        session_id: session,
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
    transport: { type: 'fetch', enableKeepalive: true, referrerPolicy: 'no-referrer' },
    httpClient: {
      async send(url, options) {
        if (url !== endpoint || options.method !== 'POST') {
          throw new Error('Analytics upload blocked');
        }
        return fetch(endpoint, { ...options, credentials: 'omit', redirect: 'error', referrerPolicy:'no-referrer', keepalive:true });
      },
    },
  }).promise;

  return {
    track(name) {
      client.track(name, undefined, {extra:{moadeck:true}});
    },
    flush() { client.flush(); },
  };
}
