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

// Bundled into connected Pages builds only. Never wait for SDK startup to render.
export let productEvents;
try {
  if (ready && navigator.globalPrivacyControl !== true && navigator.doNotTrack !== '1'
      && localStorage.getItem('moadeck:analytics:v1') !== 'off') {
    const { observe } = await import('./observe.mjs');
    let sdk;
    const queue = [];
    productEvents = observe(name => {
      if (sdk) sdk.track(name);
      else if (queue.length < 200) queue.push(name);
    });
    import('./product-sdk.js').then(module => module.start()).then(client => {
      sdk = client;
      for (const name of queue.splice(0)) sdk.track(name);
      document.addEventListener('visibilitychange', () => { if (document.hidden) sdk.flush(); });
      window.addEventListener('pagehide', () => sdk.flush());
    }).catch(() => { queue.length = 0; });
  }
} catch { /* Storage or module blocking must not block the community. */ }
