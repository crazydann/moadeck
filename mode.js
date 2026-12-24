import { checkAuth, checkFeed } from './status.js';

const trial = new URLSearchParams(location.search).get('trial') === '1';
const note = document.querySelector('.trial-note');
const { domain } = trial ? {} : await checkAuth();
const ready = domain === 'ok' && (await checkFeed()) === 'ok';
const client = await (ready ? import('./firebase.js') : import('./trial.js'));

if (ready) {
  note.remove();
} else {
  note.hidden = false;
  if (trial) {
    const link = note.querySelector('a');
    link.href = './';
    link.textContent = '커뮤니티로';
  }
}

export const { pages, route, hrefFor, clientRequest, localTrial, googleLogin, emulator } = client;
