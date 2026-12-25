import { observe } from './observe.mjs';
import { base, dayNumber, writes } from './daily.mjs';

export function startCounts() {
  let pending = Object.create(null);
  let day = dayNumber();
  let enabled = true;
  function flush() {
    const batch = writes(day, pending);
    pending = Object.create(null);
    if (!enabled || !batch.length || day !== dayNumber()) return;
    // Use unauthenticated REST even when Firebase Auth has a logged-in user.
    fetch(base + ':commit', {
      method:'POST', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
      keepalive:true, headers:{'Content-Type':'application/json'}, body:JSON.stringify({writes:batch}),
    }).then(response => { if (!response.ok) enabled = false; }).catch(() => {});
  }
  const visit = observe(name => {
    if (!enabled) return;
    if (day !== dayNumber()) {
      day = dayNumber();
      pending = Object.create(null);
    }
    pending[name] = Math.min(100, (pending[name] || 0) + 1);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);
  setInterval(flush, 60000);
  return { record: visit.record, screen: visit.screen };
}
