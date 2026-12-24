import { checkAuth, checkFeed, domain } from './status.js';

const byId = (id) => document.getElementById(id);
const retry = byId('retry');
const rules = byId('rules');
const copyRules = byId('copy-rules');
const labels = {
  auth: { ok: '연결됨', missing: '시작하기 필요', disabled: '사용 설정 필요', denied: '권한 확인' },
  domain: { ok: '등록됨', missing: '도메인 추가 필요', unknown: '인증 설정 후 확인' },
  db: {
    ok: '피드 조회 가능',
    disabled: '사용 설정 필요',
    missing: 'DB 생성 필요',
    denied: '규칙 확인 필요',
  },
  index: { ok: '정렬 가능', index: '색인 추가 필요', pending: 'DB 연결 후 확인' },
};

function show(name, code) {
  const node = byId(name + '-state');
  const common = {
    key: '웹 앱 설정 확인',
    quota: '사용량 한도 초과',
    network: '연결 실패',
    unknown: '확인 불가',
    loading: '확인 중',
  };
  node.textContent = labels[name][code] || common[code] || '확인 필요';
  node.dataset.code = code;
  node.dataset.state =
    code === 'ok' ? 'ok' : ['key', 'network', 'quota'].includes(code) ? 'error' : 'warn';
}

async function refresh() {
  retry.disabled = true;
  for (const name of Object.keys(labels)) show(name, 'loading');
  const [{ auth, domain }, db] = await Promise.all([checkAuth(), checkFeed()]);
  show('auth', auth);
  show('domain', domain);
  show('db', db);
  if (db === 'ok') {
    const checks = await Promise.all([
      checkFeed(['createdAt']),
      checkFeed(['lastCommentAt', 'createdAt']),
    ]);
    show('index', checks.find((code) => code !== 'ok') ?? 'ok');
  } else {
    show('index', 'pending');
  }
  retry.disabled = false;
}

let timer;
async function copy(value, label) {
  const status = byId('copy-status');
  clearTimeout(timer);
  try {
    await navigator.clipboard.writeText(value);
    status.textContent = label + ' 복사 완료';
  } catch {
    if (label === '보안 규칙') rules.closest('details').open = true;
    status.textContent = '복사할 내용을 길게 누르거나 직접 선택해 주세요.';
  }
  timer = setTimeout(() => (status.textContent = ''), 3500);
}

async function loadRules() {
  copyRules.disabled = true;
  try {
    const result = await fetch('./firestore.rules', { cache: 'no-store' });
    const text = await result.text();
    if (!result.ok || !text.startsWith("rules_version = '2';")) throw new Error();
    rules.textContent = text;
    copyRules.disabled = false;
  } catch {
    rules.textContent = '보안 규칙을 불러오지 못했어요. 아래 파일을 내려받거나 다시 확인을 누르세요.';
  }
}

byId('copy-domain').onclick = () => copy(domain, '도메인');
copyRules.onclick = () => copy(rules.textContent, '보안 규칙');
retry.onclick = () => {
  if (copyRules.disabled) loadRules();
  refresh();
};
loadRules();
refresh();
