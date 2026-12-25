import { createVisit } from './visit.mjs';

export const surfaces = {
    write: 'a[href^="/write"]', menu: '#mobile a:not([href^="/write"])', search: '#search', filters: '.filters a', sort: '.sort select', intro: '.intro',
    card: '.card-link', tag: '.tags a', pagination: '.pages a', detail: '.detail-head',
    service: '.external', save: '[data-save]', share: '[data-share]', comment: '.comment',
    commentForm: '.comment-form', editor: '#editor', auth: '#auth', login: '[data-login]',
    reply: '[data-reply]', submit: '[type=submit]', dialog: 'dialog[open]', error: '.error:not(:empty)',
  };

export function observe(count = () => {}) {
  const visit = createVisit(count);
  const record = visit.action;
  visit.begin(performance.now(), document.hidden);
  const started = new WeakSet();
  let depth = 0;
  const buttons = {
    login: 'auth_open', switch: 'auth_switch', email: 'auth_switch', close: 'dialog_close',
    retry: 'retry', profile: 'profile', clear: 'search_clear', search: 'search_open',
    delete: 'delete_prompt', cancel: 'reply_cancel',
  };
  const links = {
    '.external': 'service_click', '.card-link': 'post_click', '.tags a': 'tag',
    '.actions a': 'comments_click', '.pages a': 'page_change', '.back': 'back',
    '.query a': 'search_clear',
  };
  const draft = form => form.id === 'editor' ? 'editor' : form.dataset.parent ? 'reply' : 'comment';

  document.addEventListener('click', ({ target, isTrusted }) => {
    if (!isTrusted) return;
    const button = target.closest('button');
    if (button) {
      for (const [key, value] of Object.entries(buttons)) {
        if (key in button.dataset) return record(value);
      }
      if (button.hasAttribute('data-reply')) {
        record(button.nextElementSibling?.matches('form') ? 'reply_cancel' : 'reply_open');
      }
      return;
    }
    const link = target.closest('a');
    if (!link) {
      if (target.closest('.post') && !window.getSelection()?.toString()) record('post_click');
      return;
    }
    if (link.closest('.filters')) {
      const index = [...link.parentElement.children].indexOf(link);
      return record(['filter_all','filter_made','filter_test','filter_need','filter_free'][index]);
    }
    for (const [selector, value] of Object.entries(links)) {
      if (link.matches(selector)) return record(value);
    }
    record('navigate');
  }, true);

  document.addEventListener('input', ({ target }) => {
    const form = target.closest('#editor,.comment-form');
    if (!form || started.has(form) || target.type === 'radio') return;
    started.add(form);
    record(draft(form) + '_start');
  });
  document.addEventListener('change', ({ target }) => {
    if (target.matches('.sort select')) record('sort_' + target.value);
    if (target.matches('#editor [name=type]')) record('editor_type');
  }, true);
  document.addEventListener('invalid', () => record('form_invalid'), true);
  document.addEventListener('submit', ({ target }) => {
    if (target.id === 'search') record('search_submit');
  }, true);
  document.addEventListener('cancel', () => record('dialog_close'), true);
  document.addEventListener('visibilitychange', () => record(document.hidden ? 'hidden' : 'visible'));
  window.addEventListener('popstate', () => record('history'));
  window.addEventListener('pagehide', e => record(e.persisted ? 'hidden' : 'pagehide'));
  window.addEventListener('pageshow', e => { if (e.persisted) record('restore'); });
  document.addEventListener('scroll', () => {
    const range = document.documentElement.scrollHeight - innerHeight;
    if (range <= 0 || document.hidden) return;
    while (depth < 100 && (scrollY + 1) * 100 >= (depth + 25) * range) {
      depth += 25;
      record('scroll_' + depth);
    }
  }, { passive: true });
  function screen(name) {
    depth = 0;
    record('screen_' + name);
  }
  // Count each rendered element once. Keep impressions out of action paths.
  const seen = new WeakSet();
  const pending = new Map();
  const observer = new IntersectionObserver(entries => {
    for (const {target, intersectionRatio} of entries) {
      const type = pending.get(target);
      if (!type || intersectionRatio < 0.5 || document.hidden || !target.isConnected ||
          (target.checkVisibility && !target.checkVisibility({visibilityProperty: true, opacityProperty: true}))) continue;
      count('impression_' + type);
      seen.add(target);
      pending.delete(target);
      observer.unobserve(target);
    }
  }, { threshold: 0.5 });
  function refresh() {
    observer.disconnect();
    pending.clear();
    if (document.hidden) return;
    for (const [type, selector] of Object.entries(surfaces)) {
      for (const node of document.querySelectorAll(selector)) {
        if (seen.has(node) || pending.has(node)) continue;
        pending.set(node, type);
        observer.observe(node);
      }
    }
  }
  const changes = new MutationObserver(refresh);
  changes.observe(document, { subtree: true, childList: true, attributeFilter: ['open','hidden','class'] });
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    changes.disconnect();
    document.removeEventListener('visibilitychange', refresh);
    observer.disconnect();
    pending.clear();
  });
  refresh();
  return { record, screen };
}
