import { route, localTrial, pages } from './mode.js';
import { icon, esc, badge, types, time, avatar, cta, writeLink, message } from './common.js';

export const banner = `<section class="banner">
  <div><h1>혼자 만들고, <strong>함께 완성하는 곳</strong></h1>
  <p>가입 없이 둘러보고 마음에 드는 글을 저장하세요.</p>
  <a href="/guide">모아덱 이용 가이드 ${icon('arrow', 16)}</a></div>
  <img src="${pages ? './' : '/'}welcome.svg" alt="">
</section>`;

export function sidebar() {
  return `<aside>
    <section class="card suggestions">
      <h2>어떤 글을 쓸까요?</h2>
      ${Object.entries(types)
        .map(
          ([key, v]) => `<a href="${writeLink(key)}">
        <span class="symbol ${key}">${icon(key, 21)}</span>
        <span>${v.name}<small>${v.hint}</small></span>${icon('right', 16)}</a>`,
        )
        .join('')}
    </section>
    <section class="tip">
      <h2>${icon('need')} 피드백을 나눌 때</h2>
      <p>어떤 점이 편했는지, 어디에서 막혔는지 알려 주세요. 짧은 한마디도 만드는 사람에게 큰 도움이 돼요.</p>
      <a href="/guide#feedback">피드백 가이드 ${icon('arrow', 16)}</a>
    </section>
    <small class="credit">© MoaDeck</small>
  </aside>`;
}

export function guide() {
  return `<div class="layout"><article class="card guide">
    <a class="back" href="/">${icon('back', 18)} 커뮤니티</a>
    <h1>모아덱 이용 가이드</h1><p>직접 만든 서비스를 나누고, 다른 사람이 만든 서비스를 써보는 공간이에요. 개발 경험이 없어도 참여할 수 있어요.</p>
    <h2>처음 글을 쓴다면</h2>
    <p>글의 목적에 맞는 유형을 선택하세요. 아래 예시에서 시작해도 좋아요.</p>
    ${Object.entries(types)
      .map(
        ([k, v]) =>
          `<a class="example" href="${writeLink(k)}">${badge(k)}<span>예시 · ${v.example}</span>${icon('right', 18)}</a>`,
      )
      .join('')}
    <h2 id="feedback">피드백을 주고받는 법</h2>
    <p>서비스 주소를 확인한 후 직접 사용해 보세요. 댓글에 사용 환경, 기대한 동작과 실제 결과를 적으면 제작자가 상황을 이해하기 쉬워요.</p>
    <blockquote>예시 · 휴대폰에서 일정을 추가하기는 편했어요. 저장한 뒤 달력에서 오늘 날짜를 바로 찾을 수 있으면 좋겠어요.</blockquote>
    <p>제작자는 댓글 아래 ‘답글’로 변경 사항을 알려 주세요. ‘내 글’에서 소개를 수정하거나, 개선한 내용을 새 글로 공유할 수 있어요.</p>
    <h2>서로를 보호해 주세요</h2>
    <p>${localTrial ? '체험판에서는 이 브라우저에만 저장돼요.' : '닉네임과 글, 댓글은 공개돼요.'} 연락처, 비밀번호, 개인용 접속 주소는 올리지 마세요. 외부 서비스는 운영자가 다르니 민감한 정보를 입력하지 마세요.</p>
  </article>${sidebar()}</div>`;
}

export function listOptions() {
  const params = new URLSearchParams(route().search);
  const type = params.get('type');
  return {
    type: Object.hasOwn(types, type) ? type : '',
    sort: ['comments', 'popular'].includes(params.get('sort')) ? params.get('sort') : 'latest',
    q: (params.get('q') || '').trim().slice(0, 100),
    scope: route().pathname === '/mine' ? 'mine' : route().pathname === '/saved' ? 'saved' : 'all',
    page: /^[1-9]\d{0,8}$/.test(params.get('page')) ? Number(params.get('page')) : 1,
  };
}

export function listHref(changes) {
  const { scope, type, sort, q, page } = { ...listOptions(), page: 1, ...changes };
  const params = new URLSearchParams();
  if (type) params.set('type', type);
  if (q) params.set('q', q);
  if (sort !== 'latest') params.set('sort', sort);
  if (page > 1) params.set('page', page);
  return (scope === 'all' ? '/' : '/' + scope) + (params.size ? '?' + params : '');
}

export function saveButton(id, saved) {
  return `<button data-save="${id}" aria-pressed="${saved}">${icon('saved', 17)}${saved ? '저장됨' : '저장'}</button>`;
}
export function byline(post) {
  return `<div class="byline">${badge(post.type)}${avatar(post.author)}
    <span>${esc(post.author.name)}</span> <span class="dot">·</span> ${time(post.createdAt)}
    ${post.createdAt !== post.updatedAt ? '<small>수정됨</small>' : ''}
    <span class="views" title="누적 조회수">조회 <b data-views>${Number(post.viewCount ?? 0).toLocaleString('ko-KR')}</b></span></div>`;
}
function feedbackBox({ feedback, type }) {
  return feedback ? `<div class="feedback">${icon('free', 18)}<p><b>${types[type].ask}</b> ${esc(feedback)}</p></div>` : '';
}

export function postLinks(post, detail = false) {
  const { id, type, url, saved, tags, commentCount } = post;
  const label = ['made', 'test'].includes(type) ? '서비스 써보기' : '관련 링크';
  const link = url
    ? `<a class="external" data-post="${id}" target="_blank" rel="noopener noreferrer nofollow ugc"
    href="${esc(url)}" title="${esc(url)}">${label} ${icon('go', 16)}</a>`
    : '';
  return `${detail ? feedbackBox(post) : ''}
    ${tags.length ? `<div class="tags">${tags.map((tag) => `<a href="/?q=${encodeURIComponent(tag)}">#${esc(tag)}</a>`).join('')}</div>` : ''}
    ${detail && link ? `<div class="visit">${icon('link', 18)}<span>${esc(new URL(url).host)}</span>${link}</div>` : ''}
    <div class="actions">
      <a href="/posts/${id}#comments">${icon('comment', 17)}댓글 ${commentCount}</a>
      ${saveButton(id, saved)}
      ${localTrial ? '' : `<button data-share="${id}">${icon('share', 17)}공유</button>`}
      ${detail ? '' : link}
    </div>`;
}

function summary(post, scope) {
  return `<article class="card post">
    <a class="card-link" href="/posts/${post.id}" aria-labelledby="title-${post.id}">
      ${byline(post)}
      <h2 id="title-${post.id}" class="open-post">${esc(post.title)}</h2>
      <p class="excerpt">${esc(post.body)}</p>
      ${feedbackBox(post)}
    </a>
    ${postLinks(post)}
    ${scope === 'mine' ? `<a class="edit" href="/posts/${post.id}/edit">수정</a>` : ''}
  </article>`;
}

function empty({ scope, q, type }) {
  if (q || type)
    return message(
      q ? '검색 결과가 없어요' : '이 유형의 글이 아직 없어요',
      q ? '검색어를 줄이거나 다른 단어를 입력해 보세요.' : '다른 유형의 글도 둘러보세요.',
      `<a class="btn outline" href="${listHref({ type: '', q: '' })}">전체 보기</a>`,
      'search',
    );
  if (scope === 'saved')
    return message(
      '저장한 글이 없어요',
      '다시 보고 싶은 글에서 저장 버튼을 눌러 보세요.',
      '<a class="btn primary" href="/">글 둘러보기</a>',
      'saved',
    );
  if (scope === 'mine')
    return message(
      '작성한 글이 없어요',
      '직접 만든 서비스나 일상의 아이디어를 공유해 보세요.',
      cta(),
      'write',
    );
  return message(
    '첫 번째 이야기를 들려주세요',
    '만든 서비스나 평소에 필요했던 도구가 있나요?',
    cta('', '첫 글 쓰기'),
    'free',
  );
}

export function feed({ posts, total, more }, options, guest = false) {
  const { scope, q, type, sort, page } = options;
  const title = { all: '커뮤니티', saved: '저장함', mine: '내 글' }[scope];
  const pageCount = total == null ? page + Number(more) : Math.ceil(total / 15);
  const filters = { '': { name: '전체' }, ...types };
  return `${scope === 'all' && !q && page === 1 ? banner : ''}
    <div class="layout">
    <section class="feed">
      <div class="feed-title">
        <h2>${title}</h2>
        <label class="sort">${icon('sort', 17)}<select aria-label="정렬">
        <option value="latest">최신순</option><option value="comments" ${sort === 'comments' ? 'selected' : ''}>최근 댓글순</option>
        <option value="popular" ${sort === 'popular' ? 'selected' : ''}>인기순</option>
        </select>${icon('down', 15)}</label>
      </div>
      ${guest && scope === 'saved' ? '<p class="muted guest-note">이 브라우저에 저장한 글이에요. 계정 저장함과 별도로 보관되며 사이트 데이터를 지우면 사라져요.</p>' : ''}
      <nav class="filters" aria-label="글 유형">${Object.entries(filters)
        .map(
          ([k, v]) => `<a
        href="${listHref({ type: k })}" ${k === type ? 'aria-current="page"' : ''}>${icon(k || 'grid', 17)}${v.name}</a>`,
        )
        .join('')}</nav>
      ${
        q
          ? `<div class="query"><span>‘${esc(q)}’ 검색 결과 ${total}개</span>
        <a href="${listHref({ q: '' })}" aria-label="검색 해제">${icon('close', 17)}</a></div>`
          : ''
      }
      ${posts.length ? posts.map((p) => summary(p, scope)).join('') : empty(options)}
      ${
        pageCount > 1
          ? `<nav class="pages" aria-label="페이지">
        ${page > 1 ? `<a href="${listHref({ page: page - 1 })}">이전</a>` : ''}${total == null ? page : `${page} / ${pageCount}`}
        ${page < pageCount ? `<a href="${listHref({ page: page + 1 })}">다음</a>` : ''}</nav>`
          : ''
      }
    </section>${sidebar()}</div>`;
}
