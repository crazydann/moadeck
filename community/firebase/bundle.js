import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function webConfig(file) {
  // A web app identifier is public. Never embed admin credentials or unknown fields.
  const { projectId, apiKey, authDomain, appId } = JSON.parse(readFileSync(file, 'utf8'));
  if (
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
    projectId === 'golfer-maker-mvp' ||
    authDomain !== projectId + '.firebaseapp.com' ||
    !/^AIza[\w-]{35}$/.test(apiKey) ||
    !/^1:\d+:web:[a-z0-9]+$/i.test(appId)
  ) {
    throw new Error('모아덱 전용 Firebase 웹 앱 설정을 확인해 주세요.');
  }
  return { projectId, apiKey, authDomain, appId };
}

export async function bundle(out, file) {
  const emulator = file === '--emulator';
  const config = emulator
    ? { projectId: 'demo-moadeck', apiKey: 'demo-moadeck', authDomain: 'localhost' }
    : webConfig(file);
  await build({
    entryPoints: [join(import.meta.dirname, 'client.js')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    minify: true,
    outfile: join(out, 'mode.js'),
    define: { __EMULATOR__: JSON.stringify(emulator), __WEB_CONFIG__: JSON.stringify(config) },
  });
  return emulator
    ? "connect-src 'self' http://127.0.0.1:9099 http://127.0.0.1:8787"
    : `script-src 'self' https://apis.google.com; style-src 'self' 'unsafe-inline'; frame-src https://${config.authDomain}; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://apis.google.com https://${config.authDomain}`;
}
