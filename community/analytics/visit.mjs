// A fixed vocabulary is the only input. Never attach payloads or user identifiers.
const screens = ['feed', 'saved', 'mine', 'guide', 'detail', 'write', 'edit', 'error'];
const operations = ['login', 'emailLogin', 'emailSignup', 'signup', 'verify', 'resend', 'reset',
  'logout', 'save', 'unsave', 'delete', 'publish', 'update', 'comment', 'reply', 'share'];
export const allowed = new Set([
  'enter', 'hidden', 'visible', 'pagehide', 'restore', 'timeout', 'history',
  'post_click', 'comments_click', 'service_click', 'navigate', 'back', 'page_change',
  'filter_all', 'filter_made', 'filter_need', 'filter_test', 'filter_free',
  'sort_latest', 'sort_comments', 'sort_popular', 'tag', 'search_open', 'search_clear',
  'search_submit', 'search_empty', 'search_results', 'profile', 'auth_open', 'auth_switch',
  'auth_required', 'dialog_close', 'verification_pending', 'profile_required', 'form_invalid',
  'delete_prompt', 'reply_open', 'reply_cancel', 'editor_type', 'editor_start', 'comment_start',
  'reply_start', 'retry', 'share_cancel', 'share_manual', 'scroll_25', 'scroll_50', 'scroll_75', 'scroll_100',
  ...screens.map(s => 'screen_' + s),
  ...operations.flatMap(op => ['attempt', 'success', 'failure'].map(result => op + '_' + result)),
]);

const funnels = {
  discovery: ['screen_feed', 'screen_detail', 'service_click'],
  publish: ['screen_write', 'editor_start', 'publish_success'],
  feedback: ['screen_detail', 'comment_start', 'comment_success'],
};

export function createVisit(count = () => {}) {
  const progress = {};
  let begun = false, screen, started, visibleMs = 0, ended = false;
  function closeScreen() {
    if (!screen) return;
    const band = visibleMs < 5000 ? '0_5' : visibleMs < 30000 ? '5_30' : visibleMs < 120000 ? '30_120' : '120_plus';
    count('duration_' + screen + '_' + band);
    visibleMs = 0;
  }
  function action(name, time = performance.now()) {
    if (ended || !allowed.has(name)) return;
    if (started != null) visibleMs += Math.max(0, time - started);
    if (name === 'hidden') started = null;
    else if (name === 'visible' || name === 'restore' || started != null) started = time;
    if (name.startsWith('screen_')) {
      closeScreen();
      screen = name.slice(7);
    }
    count(name);
    for (const [key, steps] of Object.entries(funnels)) {
      const step = progress[key] ?? 0;
      if (steps[step] === name) {
        progress[key] = step + 1;
        if (step + 1 === steps.length) count('complete_' + key);
      }
    }

    if (name === 'pagehide' || name === 'timeout') {
      closeScreen();
      if (screen) count('exit_' + screen);
      ended = true;
    }
  }
  function begin(time = performance.now(), hidden = false) {
    if (begun) return;
    begun = true;
    started = hidden ? null : time;
    action('enter', time);
  }
  return { action, begin };
}

export const metrics = new Set([
  ...allowed,
  ...screens.map(s => 'exit_' + s),
  ...screens.flatMap(s => ['0_5', '5_30', '30_120', '120_plus'].map(b => 'duration_' + s + '_' + b)),
  ...Object.keys(funnels).map(k => 'complete_' + k),
]);
