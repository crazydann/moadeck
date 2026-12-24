const paths = {
  home: 'M3 10 12 3l9 7v10H15v-7H9v7H3z',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  write: 'm4 15 12-12q1-1 2 0l3 3q1 1 0 2L9 20l-6 1z M14 5l5 5',
  saved: 'M5 5q0-2 2-2h10q2 0 2 2v16l-7-4-7 4Z',
  mine: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2',
  made: 'M8 13Q10 4 21 3q0 10-10 13z M9 10 4 10 2 14 8 13 M14 15l0 5-4 2 1-6 M7 17q-3 0-4 4 4 0 4-4 M17 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  test: 'M3 10v4q0 1 2 1h5l10 5V4L10 9H5q-2 0-2 1 M10 9v6 M6 15l1.5 6h3L9 15 M22 10v4',
  need: 'M8 16q0-2-1-3a7 7 0 1 1 10 0q-1 1-1 3z M9 19h6 M11 22h2 M12 16v-5l2-2 M12 11l-2-2',
  free: 'M21 11a9 8 0 0 1-12 7.5L3 21l1.5-5.5A9 8 0 1 1 21 11Z M8 11h.2 M12 11h.2 M16 11h.2',
  comment: 'M21 11.5A9 8.5 0 0 1 9 19.5L3 21l1.4-5A9 8.5 0 1 1 21 11.5Z',
  share: 'M12 15V3m-5 5 5-5 5 5M5 11H3v10h18V11h-2',
  link: 'M10 14a4.8 4.8 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2 M14 10a4.8 4.8 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M20 12H4m6 6-6-6 6-6',
  go: 'M6 18 18 6H7M18 6v11',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  close: 'M5 5l14 14M19 5 5 19',
  check: 'm4 13 5 5L20 6',
  reply: 'M4 4v7q0 4 4 4h12m-5-5 5 5-5 5',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  sort: 'M4 7h12M4 12h8M4 17h4M19 10v10m-3-3 3 3 3-3',
  alert: 'M12 7v6m0 4h.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
};

export const icon = (name, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85"><path d="${paths[name]}"/></svg>`;
export const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export const types = {
  made: {
    name: '만들었어요',
    hint: '직접 만든 서비스 소개',
    title: '어떤 서비스를 만드셨나요?',
    label: '서비스 소개',
    body: '어떤 불편을 해결하고 싶었나요? 주요 기능과 사용법을 알려 주세요.',
    ask: '궁금한 점',
    example: '처음 써볼 때 어떤 기능이 가장 유용했나요?',
  },
  test: {
    name: '써주세요',
    hint: '테스트와 피드백 요청',
    title: '어떤 기능을 써보면 좋을까요?',
    label: '테스트 안내',
    body: '누구에게 필요한 서비스인가요? 테스트할 환경과 순서를 알려 주세요.',
    ask: '받고 싶은 피드백',
    example: '모바일에서 결제 화면까지 가는 과정을 따라가기 쉬웠나요?',
  },
  need: {
    name: '필요해요',
    hint: '필요한 서비스 제안',
    title: '어떤 서비스가 필요하신가요?',
    label: '겪고 있는 불편',
    body: '언제 어떤 불편을 겪나요? 지금은 어떻게 해결하는지 알려 주세요.',
    ask: '바라는 기능',
    example: '반복되는 업무 일정을 캘린더에 자동으로 넣고 싶어요.',
  },
  free: {
    name: '자유게시판',
    hint: '질문과 일상 이야기',
    title: '어떤 이야기를 나누고 싶으세요?',
    label: '내용',
    body: '작은 발견이나 질문, 만들면서 겪은 경험을 자유롭게 나눠 주세요.',
    ask: '함께 나눌 질문',
    example: '여러분은 AI 도구를 어떻게 활용하시나요?',
  },
};

export function time(value) {
  const date = new Date(value);
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  const ago =
    minutes < 1
      ? '방금 전'
      : minutes < 60
        ? minutes + '분 전'
        : minutes < 1440
          ? `${Math.floor(minutes / 60)}시간 전`
          : minutes < 10080
            ? `${Math.floor(minutes / 1440)}일 전`
            : date.toLocaleDateString('ko-KR');
  return `<time datetime="${esc(value)}" title="${date.toLocaleString('ko-KR')}">${ago}</time>`;
}
export function avatar(user) {
  return `<span class="avatar tone${(typeof user.id === 'number' ? user.id : user.id.charCodeAt(0)) % 4}" aria-hidden="true">${esc(user.name[0])}</span>`;
}
export function badge(key) {
  return `<span class="badge ${key}">${icon(key, 15)}${types[key].name}</span>`;
}
export function writeLink(type = '') {
  return '/write' + (type ? '?type=' + type : '');
}
export function cta(type = '', label = '글쓰기') {
  return `<a class="btn primary" href="${writeLink(type)}">${icon('write', 17)}${label}</a>`;
}
export function message(title, text, action, symbol = 'alert') {
  return `<section class="card empty"><div class="empty-icon">${icon(symbol, 36)}</div>
    <h2>${esc(title)}</h2><p>${esc(text)}</p>${action}</section>`;
}
