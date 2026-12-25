import { observe } from './observe.mjs';

export function startCounts() {
  let pending = Object.create(null);
  function flush() {
    if (!Object.keys(pending).length) return;
    const body = JSON.stringify(pending);
    pending = Object.create(null);
    fetch('/metrics/counts', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', keepalive: true, headers: {'Content-Type':'application/json'}, body,
    }).catch(() => {});
  }
  const visit = observe(key => {
    pending[key] = Math.min(1000, (pending[key] || 0) + 1);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);
  setInterval(flush, 30000);
  return { record: visit.record, screen: visit.screen };
}
