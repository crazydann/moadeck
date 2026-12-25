import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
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
  if (!emulator) {
    writeFileSync(join(out, 'web-config.js'), `export default ${JSON.stringify(config)};\n`);
    const guide = readFileSync(join(import.meta.dirname, '../pages/setup.html'), 'utf8');
    writeFileSync(join(out, 'setup.html'), guide.replaceAll('moadeck-82064', config.projectId));
  }
  await build({
    entryPoints: [join(import.meta.dirname, 'client.js')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    minify: true,
    outfile: join(out, emulator ? 'mode.js' : 'firebase.js'),
    banner: emulator ? {} : { js: "import __WEB_CONFIG__ from './web-config.js';" },
    define: emulator
      ? { __EMULATOR__: 'true', __WEB_CONFIG__: JSON.stringify(config) }
      : { __EMULATOR__: 'false' },
  });
  const key = !emulator && process.env.MOA_BROWSER_KEY;
  if (key) {
    if (config.projectId !== 'moadeck-82064' || !/^[0-9a-f]{32}$/.test(key)) throw Error('Check public project key');
    await build({
      entryPoints:[join(import.meta.dirname,'amplitude.js')], bundle:true, format:'esm',
      platform:'browser', minify:true, outfile:join(out,'product-sdk.js'),
      define:{ __PUBLIC_KEY__: JSON.stringify(key) },
    });
    for (const file of ['observe.mjs','visit.mjs']) {
      writeFileSync(join(out,file),readFileSync(join(import.meta.dirname,'../analytics',file)));
    }
  }
  return emulator
    ? "connect-src 'self' http://127.0.0.1:9099 http://127.0.0.1:8787"
    : `script-src 'self' https://apis.google.com; style-src 'self' 'unsafe-inline'; frame-src https://${config.authDomain}; connect-src 'self' ${key ? 'https://api2.amplitude.com ' : ''}https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://apis.google.com https://${config.authDomain}`;
}
