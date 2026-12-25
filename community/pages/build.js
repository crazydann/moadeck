import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

if (!process.argv[2]) throw new Error('출력할 새 폴더를 지정하세요.');
const out = resolve(process.argv[2]);
mkdirSync(out);
const source = resolve(import.meta.dirname, '../public');
for (const file of [
  'app.js',
  'feed.js',
  'post.js',
  'common.js',
  'style.css',
  'logo.svg',
  'welcome.svg',
]) {
  copyFileSync(join(source, file), join(out, file));
}
const config = process.argv[3];
const connected = config && config !== '--emulator';
let connections = "connect-src 'none'";
if (config) {
  const { bundle } = await import('../firebase/bundle.js');
  connections = await bundle(out, config);
}
if (connected) {
  for (const file of ['status.js', 'setup.js', 'setup.css', 'stats.html', 'stats.css', 'stats.js', 'counts.js']) {
    copyFileSync(join(import.meta.dirname, file), join(out, file));
  }
  copyFileSync(join(import.meta.dirname, 'connected.js'), join(out, 'mode.js'));
  copyFileSync(join(import.meta.dirname, '../firebase/firestore.rules'), join(out, 'firestore.rules'));
}
if (!config || connected) {
  copyFileSync(join(import.meta.dirname, 'routes.js'), join(out, 'routes.js'));
  copyFileSync(join(import.meta.dirname, 'trial.js'), join(out, connected ? 'trial.js' : 'mode.js'));
  copyFileSync(join(import.meta.dirname, '../server/validation.js'), join(out, 'validation.js'));
}
let html = readFileSync(join(source, 'index.html'), 'utf8')
  .replaceAll('href="/', 'href="./')
  .replaceAll('src="/', 'src="./')
  .replace(
    '<head>',
    `<head>
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; ${connections}; object-src 'none'; base-uri 'none'; form-action 'none'">
  <meta name="referrer" content="no-referrer">`,
  )
  .replace(
    '</header>',
    config === '--emulator'
      ? '</header>'
      : `</header>
  <div class="trial-note"${connected ? ' hidden' : ''}><strong>체험판</strong> 글과 댓글은 이 브라우저에만 저장되며 다른 사람에게 보이지 않아요.${
    connected ? ' <a href="./setup.html" target="_blank" rel="noopener">연결 상태 확인</a>' : ''
  }</div>`,
  );
if (connected && process.env.MOA_DAILY_COUNTS === '1') {
  const configData = JSON.parse(readFileSync(config, 'utf8'));
  if (configData.projectId !== 'moadeck-82064') throw new Error('Unexpected analytics project');
  mkdirSync(join(out, 'metrics'));
  for (const file of ['pages.mjs','daily.mjs','observe.mjs','visit.mjs']) {
    copyFileSync(join(import.meta.dirname, '../analytics', file), join(out, 'metrics', file));
  }
  html = html.replace('<head>', '<head><meta name="aggregate-counts" content="daily">');
}
if (connected) {
  // The connection check runs before the app mounts.
  html = html.replace(
    '<noscript>',
    '<p role="status" class="muted">모아덱을 불러오는 중이에요…</p><noscript>',
  );
}
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, '.nojekyll'), '');
