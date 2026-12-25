import { route, pages, googleLogin, emulator, localTrial, clientRequest, hrefFor } from './mode.js';
import { avatar, cta, esc, icon, message } from './common.js';
import { feed, guide, listHref, listOptions, saveButton } from './feed.js';
import { commentForm, detail, editor, updateEditor } from './post.js';

// A content blocker or a missing analytics asset must never prevent reading or writing.
let analytics, currentView;
function track(name, fields) {
  analytics?.track(name, fields);
}

function view(name, fields) {
  currentView = name ? { name, fields } : null;
  if (name) track(name, fields);
}

let visiblePosts = new Map();
let commentAuthors = new Map();
let displayedPath;

function postInfo(post) {
  return { id: post.id, type: post.type, author: post.author.id === user?.id };
}

// Count only rendered details. Reserve the browser window before the network round trip.
const recentViews = new Map();
function recordView(post) {
  if (localTrial || post.author.id === user?.id) return;
  const key = 'moadeck:view:' + post.id;
  const counter = main.querySelector('[data-views]');
  async function count() {
    const now = Date.now();
    let last = recentViews.get(key);
    try {
      last = Number(localStorage.getItem(key)) || last;
    } catch { /* Storage may be blocked. */ }
    if (last && now >= last && now - last < 30 * 60 * 1000) return;
    recentViews.set(key, now);
    try {
      localStorage.setItem(key, String(now));
    } catch { /* Keep the in-memory fallback. */ }
    try {
      const { viewCount } = await api('posts/' + post.id + '/view', 'POST', {});
      if (counter?.isConnected) counter.textContent = viewCount.toLocaleString('ko-KR');
    } catch {
      recentViews.delete(key);
      try {
        if (Number(localStorage.getItem(key)) === now) localStorage.removeItem(key);
      } catch { /* Reading must still work without storage or write access. */ }
    }
  }
  if (navigator.locks) navigator.locks.request(key, count).catch(() => {});
  else void count();
}

function visiblePost(id) {
  const post = visiblePosts.get(String(id));
  if (post) return postInfo(post);
}

const $ = (selector) => document.querySelector(selector);
const main = $('#main');
const dialog = $('dialog');
const isList = () => ['/', '/saved', '/mine'].includes(route().pathname);
let user,
  version = 0,
  toastTimer,
  afterLogin;

async function api(path, method = 'GET', data) {
  if (clientRequest) return clientRequest(path, method, data);
  let response, result;
  try {
    response = await fetch('/api/' + path, {
      method,
      headers: data ? { 'Content-Type': 'application/json' } : {},
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    });
    result = await response.json();
  } catch {
    throw new Error('서버에 연결하지 못했어요. 연결 상태를 확인해 주세요.');
  }
  if (!response.ok) {
    if (response.status === 401 && path !== 'login') {
      user = null;
      header();
    }
    throw Object.assign(new Error(result.error), { status: response.status });
  }
  return result;
}

function toast(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 2600);
}

const bookmarkKey = 'moadeck:guest-saves:v1';
function bookmarks() {
  try {
    const ids = JSON.parse(localStorage.getItem(bookmarkKey) || '[]');
    return new Set(ids.filter(id => typeof id === 'string' && /^[a-zA-Z0-9]+$/.test(id)));
  } catch {
    return new Set();
  }
}

function header() {
  const routes = [
    ['/', 'home', '커뮤니티'],
    ['/saved', 'saved', '저장함'],
    ...(user ? [['/mine', 'mine', '내 글']] : []),
  ];
  function links(mobile) {
    return routes
      .map(
        ([
          href,
          symbol,
          name,
        ]) => `<a href="${href}" ${route().pathname === href ? 'aria-current="page"' : ''}>
      ${mobile ? icon(symbol) : ''}${name}</a>`,
      )
      .join('');
  }
  const q = isList() ? listOptions().q : '';
  $('#header').innerHTML = `<div class="wrap top">
    <a href="/" class="logo" aria-label="모아덱 홈"><img src="${pages ? './' : '/'}logo.svg" alt="">MoaDeck</a>
    <nav aria-label="주 메뉴">${links(false)}</nav>
    <form id="search" role="search" class="${q ? 'show' : ''}">
      <button aria-label="검색">${icon('search', 19)}</button>
      <input name="q" aria-label="게시글 검색" placeholder="서비스, 게시글 검색" maxlength="100" value="${esc(q)}">
      <kbd>/</kbd><button type="button" class="clear" data-clear aria-label="검색 지우기">${icon('close', 17)}</button>
    </form>
    <button class="toggle-search" aria-label="검색 열기" data-search>${icon('search')}</button>
    ${
      localTrial
        ? ''
        : user
          ? `<div class="profile">
      <button data-profile aria-label="내 계정" aria-expanded="false">${avatar(user)}${icon('down', 15)}</button>
      <div hidden><strong>${esc(user.name)}</strong><a href="/mine">내 글</a><button data-logout>로그아웃</button></div>
    </div>`
          : '<button data-login>로그인</button>'
    }
    ${cta(isList() ? listOptions().type : '')}
  </div>`;
  $('#mobile').innerHTML =
    links(true) +
    `<a href="/guide" ${route().pathname === '/guide' ? 'aria-current="page"' : ''}>${icon('book')}가이드</a>`;
}

function modal(title, html) {
  dialog.innerHTML = `<div class="modal-head"><h2 id="dialog-heading">${title}</h2>
    <button data-close aria-label="닫기">${icon('close')}</button></div>${html}`;
  if (!dialog.open) dialog.showModal();
}
function emailDialog(action, notice = '') {
  const signup = action === 'emailSignup';
  const verify = action === 'verify';
  const reset = action === 'reset';
  const title = verify ? '이메일 인증' : reset ? '비밀번호 재설정' : signup ? '이메일 회원가입' : '이메일 로그인';
  const submitText = verify ? '인증 완료 확인' : reset ? '재설정 메일 받기' : signup ? '인증 메일 받기' : '로그인';
  const email = '<label>이메일<input type="email" name="email" required autocomplete="username"></label>';
  const password = `<label>비밀번호<input type="password" name="password" required
    ${signup ? 'minlength="8" placeholder="8자 이상" autocomplete="new-password"' : 'autocomplete="current-password"'}></label>`;
  modal(title, `
    <form id="auth" method="post" data-action="${action}">
      ${verify ? '<p>받은 메일에서 인증 링크를 누른 뒤 이 화면으로 돌아와 주세요. 메일이 없으면 스팸함도 확인해 주세요.</p>' : email}
      ${verify || reset ? '' : password}
      ${signup ? `<label>비밀번호 확인<input type="password" name="confirm" required autocomplete="new-password"></label>
        <p class="muted">이메일 인증 후 공개 닉네임을 정하면 가입이 완료돼요.</p>` : ''}
      <p role="status" class="muted">${esc(notice)}</p>
      <p role="alert" class="error"></p>
      <button class="btn primary" type="submit">${submitText}</button>
    </form>
    <div class="switch">
      ${verify ? '<button data-resend>인증 메일 다시 보내기</button><button data-logout>로그아웃</button>' : ''}
      ${action === 'emailLogin' ? '<button data-email="reset">비밀번호 찾기</button><button data-email="emailSignup">이메일로 회원가입</button>' : ''}
      ${signup || reset ? '<button data-email="emailLogin">이메일 로그인</button>' : ''}
      ${verify ? '' : '<button data-email="back">로그인 방법 선택</button>'}
    </div>`);
  $('#auth input, #auth button').focus();
}

function explainPublishing(form) {
  const button = form.querySelector('[type=submit]');
  button.textContent = '로그인 후 ' + button.textContent;
  form.querySelector('.error').insertAdjacentHTML('beforebegin',
    '<p class="muted guest-note">공개 등록할 때만 로그인이 필요해요. 로그인 후 내용을 확인하고 등록해 주세요.</p>');
}

// Keep unpublished writing in memory while the user chooses a sign-in method.
async function resumeWriting() {
  const expectedVersion = version + 1;
  const drafts = [...main.querySelectorAll('#editor, .comment-form')].map(form => ({
    parent: form.dataset.parent, values: new FormData(form), editor: form.id === 'editor',
  }));
  await render();
  if (version !== expectedVersion) return;
  for (const { parent, values, editor } of drafts) {
    if (parent) main.querySelector(`[data-reply="${parent}"]`)?.click();
    const form = editor ? $('#editor') : main.querySelector(`form[data-parent="${parent}"]`);
    if (!form) continue;
    for (const [name, value] of values) form.elements.namedItem(name).value = value;
    if (editor) updateEditor(form);
  }
}

function login(callback = resumeWriting, signup = false) {
  afterLogin = callback;
  if (googleLogin) {
    const fields = signup
      ? '<label>공개 닉네임<input name="name" required minlength="2" maxlength="16" placeholder="한글, 영문, 숫자, 밑줄 2~16자"></label>'
      : emulator
        ? '<label>에뮬레이터 테스트 이메일<input type="email" name="email" required></label>'
        : '';
    modal(
      signup ? '닉네임 정하기' : '모아덱 로그인',
      `<form id="auth" data-action="${signup ? 'signup' : 'login'}">
      ${fields}
      <p class="muted">${
        signup
          ? '닉네임은 글과 댓글에 표시돼요. 실명이나 연락처는 피해주세요.'
          : 'Google 또는 이메일로 로그인하고 공개 닉네임으로 활동해요.'
      }</p>
      <p role="alert" class="error"></p>
      <button class="btn primary" type="submit">${signup ? '가입 완료' : 'Google로 계속하기'}</button></form>
      ${signup ? '<p class="switch"><button data-logout>로그아웃</button></p>' : `
        <button class="btn email-login" data-email="emailLogin">이메일로 로그인</button>
        <p class="switch">처음이신가요? <button data-email="emailSignup">이메일로 회원가입</button></p>`}`,
    );
    $('#auth input, #auth button').focus();
    return;
  }
  const title = signup ? '회원가입' : '로그인';
  modal(
    '모아덱 ' + title,
    `<form id="auth" data-action="${signup ? 'signup' : 'login'}" method="post">
    <label>닉네임<input name="name" required minlength="2" maxlength="16" autocomplete="username"
      placeholder="한글, 영문, 숫자, 밑줄 2~16자"></label>
    <label>비밀번호<input type="password" name="password" required minlength="8" maxlength="128"
      placeholder="8자 이상" autocomplete="${signup ? 'new' : 'current'}-password"></label>
    ${signup ? '<p class="muted">닉네임은 공개되며 로그인할 때 사용해요. 비밀번호 찾기는 아직 지원하지 않아요.</p>' : ''}
    <p role="alert" class="error"></p>
    <button type="submit" class="btn primary">${title}</button></form>
    <p class="switch">${signup ? '이미 계정이 있나요?' : '모아덱이 처음인가요?'}
      <button data-switch>${signup ? '로그인' : '회원가입'}</button></p>`,
  );
  $('#auth input').focus();
}
dialog.addEventListener('close', () => {
  if (!dialog.open) {
    dialog.replaceChildren();
    afterLogin = null;
  }
});

function navigate(url, replace = false, search = false) {
  const from = isList() ? route().pathname + route().search : history.state?.from;
  history[replace ? 'replaceState' : 'pushState']({ from }, '', hrefFor(url));
  return render(undefined, search);
}

async function render(anchor = route().hash.slice(1), search = false) {
  const request = ++version;
  dialog.close();
  const path = route().pathname;
  const screen = path + route().search;
  const options = listOptions();
  const back = history.state?.from || '/';
  const postId = path.match(/^\/posts\/([a-zA-Z0-9]+)(?:\/edit)?$/)?.[1];
  const edit = path.endsWith('/edit');
  const writing = edit || path === '/write';
  main.inert = true;
  main.setAttribute('aria-busy', 'true');
  try {
    const me = await api('me');
    if (request !== version) return;
    user = me.user;
    header();
    let content, event, fields;
    let posts = [],
      comments = [];
    const localIds = user ? null : bookmarks();
    if (!user && (edit || options.scope === 'mine')) {
      content = message(
        '로그인이 필요해요',
        '로그인 후 이용할 수 있어요.',
        '<button data-login class="btn primary">로그인</button>',
        'mine',
      );
    } else if (path === '/guide') {
      content = guide();
    } else if (postId) {
      const data = await api('posts/' + postId);
      if (edit && data.post.author.id !== user.id) throw new Error('작성자만 수정할 수 있어요.');
      if (localIds) data.post.saved = localIds.has(postId);
      posts = [data.post];
      comments = data.comments;
      event = edit ? 'editor_opened' : 'post_viewed';
      fields = edit ? { type: data.post.type, editing: true } : postInfo(data.post);
      content = edit ? editor(data.post.type, data.post, '/posts/' + postId) : detail(data, user, back);
    } else if (writing) {
      event = 'editor_opened';
      fields = { type: options.type || 'made', editing: false };
      content = editor(fields.type, undefined, back);
    } else {
      const params = new URLSearchParams(options);
      if (localIds && options.scope === 'saved') {
        params.set('scope', 'all');
        params.set('bookmarks', [...localIds].join(','));
      }
      const data = await api('posts?' + params);
      if (request !== version) return;
      if (options.page > 1 && !data.posts.length) return navigate(listHref({ page: 1 }), true);
      if (localIds) {
        for (const post of data.posts) post.saved = localIds.has(String(post.id));
      }
      content = feed(data, options, !user);
      posts = data.posts;
      event = 'feed_viewed';
      fields = {
        scope: options.scope,
        type: options.type,
        sort: options.sort,
        search: Boolean(options.q),
        results: posts.length > 0,
      };
    }
    if (request !== version) return;
    main.innerHTML = content;
    if ($('#editor')) updateEditor($('#editor'));
    if (!user) main.querySelectorAll('#editor, .comment-form').forEach(explainPublishing);
    visiblePosts = new Map(posts.map((post) => [String(post.id), post]));
    commentAuthors = new Map(comments.map((comment) => [String(comment.id), comment.author.id]));
    // Login, saves and new comments can redraw the same screen without another visit.
    if (!event || displayedPath !== screen) view(event, fields);
    if (event === 'post_viewed' && displayedPath !== screen) recordView(posts[0]);
    displayedPath = event ? screen : undefined;
    if (search && event === 'feed_viewed' && fields.search) track('search_completed', fields);
  } catch (err) {
    if (request !== version) return;
    header();
    displayedPath = undefined;
    visiblePosts.clear();
    commentAuthors.clear();
    view();
    main.innerHTML = message(
      err.status === 404 ? '게시글을 찾을 수 없어요' : '화면을 열지 못했어요',
      err.status === 404 ? '삭제된 글이거나 주소가 잘못됐어요.' : err.message,
      '<a class="btn outline" href="/">홈으로</a> <button class="btn primary" data-retry>다시 시도</button>',
    );
  }
  if (pages) {
    for (const link of document.querySelectorAll('a[href^="/"]')) {
      link.setAttribute('href', hrefFor(link.getAttribute('href')));
    }
  }
  main.removeAttribute('aria-busy');
  main.inert = false;
  document.title = (main.querySelector('h1,h2')?.textContent || '커뮤니티') + ' · 모아덱';
  main.focus({ preventScroll: true });
  const target = anchor && document.getElementById(anchor);
  if (target) target.scrollIntoView({ block: 'start' });
  else window.scrollTo(0, 0);
}

function searchFocus() {
  $('#search').classList.add('show');
  $('#search input').focus();
}

function closeProfile() {
  const profile = $('[data-profile]');
  if (!profile) return;
  profile.setAttribute('aria-expanded', 'false');
  profile.nextElementSibling.hidden = true;
}

async function share(id) {
  const post = visiblePost(id);
  const url = new URL(hrefFor('/posts/' + id), location.href).href;
  if (navigator.share) {
    try {
      await navigator.share({ url });
      track('post_shared', { ...post, native: true });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    track('post_shared', post);
    toast('게시글 링크를 복사했어요.');
  } catch {
    modal('게시글 공유', `<label>링크를 복사해 주세요.<input readonly value="${esc(url)}"></label>`);
    $('dialog input').select();
  }
}

async function save(button) {
  const { save: id } = button.dataset;
  const remove = button.getAttribute('aria-pressed') === 'true';
  const post = visiblePost(id);
  let saved;
  if (user) {
    ({ saved } = await api(`posts/${id}/save`, remove ? 'DELETE' : 'PUT'));
  } else {
    const ids = bookmarks();
    if (remove) ids.delete(id);
    else ids.add(id);
    try {
      localStorage.setItem(bookmarkKey, JSON.stringify([...ids]));
    } catch {
      throw new Error('브라우저에 저장할 수 없어요. 사이트 데이터 설정을 확인해 주세요.');
    }
    saved = !remove;
  }
  track(saved ? 'post_saved' : 'post_unsaved', post);
  if (!button.isConnected) return;
  if (!saved && route().pathname === '/saved') await render();
  else button.outerHTML = saveButton(id, saved);
  toast(saved ? (user ? '저장함에 담았어요.' : '이 브라우저에 저장했어요.') : '저장함에서 뺐어요.');
}

async function handle(button) {
  const data = button.dataset;
  if ('profile' in data) {
    const menu = button.nextElementSibling;
    menu.hidden = !menu.hidden;
    button.setAttribute('aria-expanded', String(!menu.hidden));
  }
  if ('search' in data) searchFocus();
  if ('clear' in data) {
    $('#search input').value = '';
    $('#search').classList.remove('show');
    if (isList() && listOptions().q) navigate(listHref({ q: '' }));
  }
  if (data.email) return data.email === 'back' ? login(afterLogin) : emailDialog(data.email);
  if ('resend' in data) return submit($('#auth'), {}, 'resend');
  if ('login' in data) login();
  if ('switch' in data) login(afterLogin, $('#auth').dataset.action === 'login');
  if ('close' in data) dialog.close();
  if ('retry' in data) return render();
  if ('logout' in data) {
    await api('logout', 'POST', {});
    if (button.closest('dialog')) dialog.close();
    else await navigate('/');
    toast('로그아웃했어요.');
  }
  if (data.save) return save(button);
  if (data.share) return share(data.share);
  if (data.delete)
    modal(
      '글을 삭제할까요?',
      `<p>게시글과 댓글이 모두 보이지 않게 돼요. 화면에서 되돌릴 수 없어요.</p>
    <div class="buttons"><button data-close class="btn outline">취소</button>
    <button class="btn danger" data-confirm="${data.delete}">삭제하기</button></div><p class="error" role="alert"></p>`,
    );
  if (data.confirm) {
    const post = visiblePost(data.confirm);
    await api('posts/' + data.confirm, 'DELETE');
    track('post_deleted', post);
    await navigate('/mine', true);
    toast('글을 삭제했어요.');
  }
  if (data.reply) {
    if (button.nextElementSibling?.matches('form')) return button.nextElementSibling.remove();
    const id = route().pathname.split('/')[2];
    button.insertAdjacentHTML('afterend', commentForm(id, data.reply));
    if (!user) explainPublishing(button.nextElementSibling);
    button.nextElementSibling.elements.body.focus();
  }
  if ('cancel' in data) button.form.remove();
}

document.addEventListener('click', async (event) => {
  if (!event.target.closest('.profile')) closeProfile();
  let a = event.target.closest('a');
  // Whitespace between independent card controls also opens the post.
  if (!a && !event.target.closest('button, input, textarea, select') && !window.getSelection()?.toString()) {
    a = event.target.closest('.post')?.querySelector('.card-link');
  }
  if (a) {
    if (a.matches('a.external[data-post]')) {
      track('service_clicked', {
        ...visiblePost(a.dataset.post),
        detail: Boolean(a.closest('.detail')),
      });
    }
    if (pages && a.classList.contains('skip')) {
      event.preventDefault();
      main.focus();
      return;
    }
    if (
      pages &&
      a.hash.startsWith('#/') &&
      !a.target &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey &&
      event.button === 0
    ) {
      event.preventDefault();
      const path = a.hash.slice(1);
      navigate(path);
      return;
    }
    if (
      a.target ||
      a.getAttribute('href').startsWith('#') ||
      a.origin !== location.origin ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    if (a.hash === '#comments' && a.pathname === route().pathname && $('#comments')) {
      $('#comments').scrollIntoView();
      $('#comments textarea')?.focus({ preventScroll: true });
      return;
    }
    navigate(a.href);
    return;
  }
  const button = event.target.closest('button');
  if (!button || !Object.keys(button.dataset).length) return;
  button.disabled = true;
  try {
    await handle(button);
  } catch (e) {
    if (dialog.open && $('dialog .error')) $('dialog .error').textContent = e.message;
    else toast(e.message);
  } finally {
    button.disabled = false;
  }
});

async function submit(form, values, action = form.dataset.action) {
  if (form.id === 'auth') {
    const callback = afterLogin;
    const data = await api(action, 'POST', values);
    if (!form.isConnected || !dialog.open) return render();
    if (data.resetRequested) return emailDialog('emailLogin', '등록된 주소라면 재설정 메일이 도착해요. 메일에서 비밀번호를 변경한 뒤 로그인해 주세요.');
    if (data.needsVerification) {
      const notice = data.sendFailed ? '메일 발송에 실패했어요. 다시 보내기를 눌러 주세요.'
        : action === 'resend' ? '인증 메일을 다시 보냈어요.' : '';
      return emailDialog('verify', notice);
    }
    if (data.needsProfile) return login(callback, true);
    user = data.user;
    track(form.dataset.action === 'signup' ? 'signup_completed' : 'login_completed');
    dialog.close();
    header();
    await callback();
    return;
  }
  if (!user && form.matches('#editor, .comment-form')) {
    const parent = form.dataset.parent;
    return login(async () => {
      await resumeWriting();
      const restored = parent == null ? $('#editor') : main.querySelector(`form[data-parent="${parent}"]`);
      restored?.querySelector('[type=submit]').focus();
      if (restored) toast('작성한 내용을 확인하고 등록해 주세요.');
    });
  }
  if (form.id === 'editor') {
    const id = form.dataset.id;
    values.tags = values.tags.split(/[,\s#]+/u).filter(Boolean);
    const { post } = await api(id ? 'posts/' + id : 'posts', id ? 'PATCH' : 'POST', values);
    track(id ? 'post_edited' : 'post_published', { id: post.id, type: values.type, author: true });
    await navigate('/posts/' + post.id, true);
    toast(id ? '수정했어요.' : '게시글을 등록했어요.');
  } else if (form.classList.contains('comment-form')) {
    if (form.dataset.parent)
      values.parentId = googleLogin ? form.dataset.parent : Number(form.dataset.parent);
    const post = visiblePost(form.dataset.id);
    const parent = form.dataset.parent;
    const parentAuthor =
      !!parent && commentAuthors.get(parent) === visiblePosts.get(form.dataset.id)?.author.id;
    const { comment } = await api(`posts/${form.dataset.id}/comments`, 'POST', values);
    track('comment_published', { ...post, thread: parent || comment.id, reply: !!parent, parentAuthor });
    if (!form.isConnected) return;
    const drafts = [...document.querySelectorAll('.comment-form')].filter(
      (f) => f !== form && f.elements.body.value,
    );
    await render('comment-' + comment.id);
    for (const draft of drafts) {
      const parent = draft.dataset.parent;
      if (parent) $(`[data-reply="${parent}"]`)?.click();
      const other = $(`form[data-parent="${parent}"]`);
      if (other) other.elements.body.value = draft.elements.body.value;
    }
  }
}
document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const values = Object.fromEntries(new FormData(form));
  if (form.id === 'search') {
    const q = values.q.trim();
    return navigate(isList() ? listHref({ q }) : '/?q=' + encodeURIComponent(q), false, true);
  }
  const button = form.querySelector('[type=submit]');
  if (button.disabled) return;
  const error = form.querySelector('.error');
  error.textContent = '';
  button.disabled = true;
  try {
    await submit(form, values);
  } catch (e) {
    if (!form.isConnected) return toast(e.message);
    error.textContent = e.message;
    if (form.id !== 'auth' && e.status === 401) login(() => toast('다시 등록해 주세요.'));
  } finally {
    button.disabled = false;
  }
});

document.addEventListener('change', ({ target }) => {
  if (target.matches('.sort select')) navigate(listHref({ sort: target.value }));
  if (target.name === 'type') updateEditor(target.form);
});
document.addEventListener('keydown', (e) => {
  if (dialog.open) return;
  if (e.key === 'Escape') {
    closeProfile();
    if (!$('#search input')?.value) $('#search')?.classList.remove('show');
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.target.matches('input,textarea') && $('#search')) {
    e.preventDefault();
    searchFocus();
  }
});
window.addEventListener('popstate', () => render());
render().then(async () => {
  const key = document.querySelector('meta[name="moadeck-amplitude-key"]')?.content;
  if (pages && googleLogin && !emulator && !localTrial && key) {
    try {
      analytics = await import('./analytics.js');
      analytics.setupAnalytics(
        key,
        () => Boolean(user),
        () => currentView,
      );
    } catch {
      // Optional analytics is unavailable.
    }
  }
});
