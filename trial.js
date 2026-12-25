import { postFields, commentFields, feedFilters, check } from './validation.js';

export const localTrial = true;
export const googleLogin = false;
export const emulator = false;
export { pages, route, hrefFor } from './routes.js';

// This identity represents the visitor, without creating a public user or asking for credentials.
const user = { id: 1, name: '나' };
const storageKey = 'moadeck:trial:v1';

function read() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? { nextId: 1, posts: [] };
  } catch {
    throw new Error('이 브라우저에서 체험 글을 불러올 수 없어요. 사이트 데이터 설정을 확인하세요.');
  }
}

function list(posts, params) {
  const { scope, q, page, type, sort } = feedFilters(params);
  const results = posts.filter(
    (p) =>
      (scope !== 'saved' || p.saved) &&
      (!type || p.type === type) &&
      [p.title, p.body, p.feedback, ...p.tags].some((t) => t.toLowerCase().includes(q.toLowerCase())),
  );
  if (sort === 'popular') results.sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
  if (sort === 'comments') {
    const last = (p) => p.comments.at(-1)?.id || 0;
    results.sort((a, b) => last(b) - last(a));
  }
  return { total: results.length, posts: results.slice((page - 1) * 15, page * 15) };
}

function change(state, pathname, method, input) {
  const [, , id, action] = pathname.split('/');
  const now = new Date().toISOString();
  let post = state.posts.find((p) => p.id === Number(id));
  if (id) check(post, '이 브라우저에 글이 없어요.', 404);
  if (method === 'GET') return { post, comments: post.comments };
  if (action === 'save') {
    post.saved = method === 'PUT';
    return { saved: post.saved };
  }
  if (action === 'comments') {
    const fields = commentFields(input);
    if (fields.parentId !== null) {
      check(
        post.comments.some((c) => c.id === fields.parentId && c.parentId === null),
        '댓글을 확인해 주세요.',
      );
    }
    const comment = { ...fields, id: state.nextId++, author: user, createdAt: now };
    post.comments.push(comment);
    post.commentCount = post.comments.length;
    return { comment };
  }
  if (method === 'DELETE') {
    state.posts.splice(state.posts.indexOf(post), 1);
    return { ok: true };
  }
  const fields = postFields(input);
  if (!post) {
    post = {
      id: state.nextId++,
      author: user,
      createdAt: now,
      saved: false,
      commentCount: 0,
      comments: [],
    };
    state.posts.unshift(post);
  }
  Object.assign(post, fields, { tags: JSON.parse(fields.tags), updatedAt: now });
  return { post };
}

export function clientRequest(path, method, input) {
  if (path === 'me') return { user };
  const url = new URL('/' + path, location.origin);
  const state = read();
  if (url.pathname === '/posts' && method === 'GET') return list(state.posts, url.searchParams);
  const result = change(state, url.pathname, method, input);
  if (method !== 'GET') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      throw new Error('글을 저장하지 못했어요. 브라우저의 저장 공간을 확인하세요.');
    }
  }
  return result;
}
