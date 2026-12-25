const preference = 'moadeck:analytics:v1';
const day = 86400000;
const types = ['made', 'test', 'need', 'free'];
const postEvents = [
  'post_viewed',
  'post_published',
  'post_edited',
  'post_deleted',
  'post_saved',
  'post_unsaved',
  'post_shared',
  'service_clicked',
  'comment_published',
];

async function key(kind, id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{20}$/.test(id)) throw new Error('Invalid document ID');
  const bytes = new TextEncoder().encode('moadeck:' + kind + ':' + id);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

// Only emit enumerations, booleans and pseudonymous keys. Never spread app data into an event.
async function properties(name, fields, signedIn) {
  const props = { app: 'moadeck', schema_version: 1, signed_in: signedIn };
  if (['community_opened', 'login_completed', 'signup_completed'].includes(name)) return props;
  if (name === 'feed_viewed' || name === 'search_completed') {
    if (
      !['all', 'mine', 'saved'].includes(fields.scope) ||
      !['latest', 'comments', 'popular'].includes(fields.sort)
    )
      return;
    props.scope = fields.scope;
    props.sort = fields.sort;
    props.post_type = types.includes(fields.type) ? fields.type : 'all';
    props.has_search = fields.search === true;
    props.has_results = fields.results === true;
    return props;
  }
  if (!types.includes(fields.type)) return;
  props.post_type = fields.type;
  if (name === 'editor_opened') {
    props.editing = fields.editing === true;
    return props;
  }
  if (!postEvents.includes(name)) return;
  props.post_key = await key('post', fields.id);
  props.is_author = fields.author === true;
  if (name === 'comment_published') {
    props.is_reply = fields.reply === true;
    props.parent_is_author = fields.parentAuthor === true;
    props.thread_key = await key('thread', fields.thread);
  }
  if (name === 'service_clicked') {
    if (!['made', 'test'].includes(fields.type)) return;
    props.surface = fields.detail ? 'detail' : 'feed';
  }
  if (name === 'post_shared') props.method = fields.native ? 'native' : 'clipboard';
  return props;
}

let active;
let signedIn;
let refresh;

export function track(name, fields = {}) {
  const session = active;
  if (!session || session.pending >= 30) return;
  if (session.until <= Date.now()) return refresh();
  const member = signedIn();
  // Serialize hashing and startup, without blocking the app or awaiting a network round trip.
  session.pending++;
  session.queue = session.queue
    .then(async () => {
      if (active !== session) return;
      const data = await properties(name, fields, member);
      const sdk = await session.ready;
      if (data && sdk && session === active && Date.now() < session.until) {
        sdk.track(name, data).catch(() => {});
      }
    })
    .catch(() => {})
    .finally(() => session.pending--);
}

function choice() {
  try {
    const raw = localStorage.getItem(preference);
    if (raw === 'off') return { off: true };
    const data = JSON.parse(raw);
    if (
      typeof data?.id === 'string' &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(data.id) &&
      Number.isSafeInteger(data.until) &&
      data.until > Date.now() &&
      data.until <= Date.now() + 90 * day
    ) {
      return data;
    }
    if (raw) localStorage.removeItem(preference);
  } catch {
    return { off: true };
  }
  return {};
}

export function setupAnalytics(apiKey, isSignedIn, getView) {
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || !crypto.randomUUID) return;
  signedIn = isSignedIn;
  const panel = document.createElement('section');
  panel.className = 'analytics-choice';
  panel.setAttribute('aria-label', '이용 분석 설정');
  panel.innerHTML = `<div class="wrap">
    <div><strong>이용 분석에 참여할까요? <span>선택</span></strong>
      <p>서비스 개선을 위해 활동 기록을 미국 Amplitude에 보내요. 글 내용과 검색어는 제외해요.</p>
      <details><summary>자세히 보기</summary>
        <p>허용하면 무작위 브라우저 ID, 이용 시각, 로그인 여부, 글 유형, 글·댓글 구분 코드와 조회·클릭·작성 등의 행동을 전송해요.
        닉네임, 계정 ID, 주소와 입력한 내용은 보내지 않아요. 연결 과정에서 서버에 IP와 브라우저 정보가 보일 수 있어요.</p>
        <p>이 브라우저에서 동의는 90일간 유지돼요. 거절해도 모든 기능을 쓸 수 있고, 화면 아래 ‘이용 분석 설정’에서 언제든 바꿀 수 있어요.
        철회하면 이후 전송을 멈추고 브라우저 ID를 지워요. 이미 보낸 기록은 자동으로 삭제되지 않아요.</p>
      </details><p class="error" role="alert"></p>
    </div>
    <div class="analytics-buttons"><button class="btn outline" data-analytics-decline>거절</button>
      <button class="btn outline" data-analytics-accept>허용</button></div></div>`;
  const settings = document.createElement('button');
  settings.className = 'analytics-settings';
  settings.dataset.analyticsSettings = '';
  document.querySelector('header').after(panel);
  document.querySelector('main').after(settings);
  let timer;
  refresh = () => {
    clearTimeout(timer);
    const state = choice();
    panel.hidden = !!(state.id || state.off);
    settings.hidden = !panel.hidden;
    settings.textContent = '이용 분석 설정 · ' + (state.id ? '허용' : '거절');
    if (state.id) timer = setTimeout(refresh, Math.min(day, state.until - Date.now()));
    if (state.id === active?.id) {
      if (active) active.until = state.until;
      return;
    }
    active?.sdk?.stop();
    active = null;
    if (!state.id) return;

    const session = { ...state, pending: 0, queue: Promise.resolve() };
    active = session;
    session.ready = import('./amplitude-sdk.js')
      .then(async ({ start }) => {
        if (active !== session) return;
        const sdk = await start(apiKey, state.id);
        if (active !== session) return sdk.stop();
        session.sdk = sdk;
        return sdk;
      })
      .catch(() => {});
    track('community_opened');
    const currentView = getView();
    if (currentView) track(currentView.name, currentView.fields);
  };

  function decide(allow) {
    try {
      const id = allow && (choice().id || crypto.randomUUID());
      localStorage.setItem(
        preference,
        allow ? JSON.stringify({ id, until: Date.now() + 90 * day }) : 'off',
      );
    } catch {
      active?.sdk?.stop();
      active = null;
      clearTimeout(timer);
      // If storage is full, still try to remove the existing grant.
      try {
        localStorage.removeItem(preference);
      } catch {}
      panel.querySelector('.error').textContent =
        '설정을 저장할 수 없어 이 화면에서는 분석을 사용하지 않아요.';
      return;
    }
    panel.querySelector('.error').textContent = '';
    refresh();
  }
  settings.onclick = () => {
    panel.hidden = false;
    panel.querySelector('summary').focus();
  };
  panel.querySelector('[data-analytics-accept]').onclick = () => decide(true);
  panel.querySelector('[data-analytics-decline]').onclick = () => decide(false);
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key === preference) refresh();
  });
  window.addEventListener('pageshow', refresh);
  refresh();
}
