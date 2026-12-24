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
let connections = "connect-src 'none'";
if (config) {
  const { bundle } = await import('../firebase/bundle.js');
  connections = await bundle(out, config);
} else {
  copyFileSync(join(import.meta.dirname, 'routes.js'), join(out, 'routes.js'));
  copyFileSync(join(import.meta.dirname, 'trial.js'), join(out, 'mode.js'));
  copyFileSync(join(import.meta.dirname, '../server/validation.js'), join(out, 'validation.js'));
}
const html = readFileSync(join(source, 'index.html'), 'utf8')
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
    config
      ? '</header>'
      : `</header>
  <div class="trial-note"><strong>체험판</strong> 글과 댓글은 이 브라우저에만 저장되며 다른 사람에게 보이지 않아요.</div>`,
  );
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, '.nojekyll'), '');
