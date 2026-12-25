import { Buffer } from 'node:buffer';
import { authenticate, currentUser } from './auth.js';
import { createPost, feed, postAction } from './posts.js';
import { ApiError, check } from './validation.js';

export const securityHeaders = {
  'Content-Security-Policy':
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export function json(status, data, headers = new Headers(securityHeaders)) {
  headers.set('Cache-Control', 'no-store');
  return Response.json(data, { status, headers });
}

export function errorResponse(err) {
  if (err instanceof ApiError) return json(err.status, { error: err.message });
  console.error('요청 처리 실패', err.code ?? err.name);
  return json(500, { error: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
}

async function readInput(req) {
  const { origin, host } = req.headers;
  const site = req.headers['sec-fetch-site'];
  const validOrigin =
    !origin || origin === 'https://' + host || (!req.secure && origin === 'http://' + host);
  check(validOrigin && (!site || site === 'same-origin'), '같은 사이트에서 다시 시도해 주세요.', 403);

  const chunks = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.length;
    check(size <= 65536, '요청이 너무 큽니다.', 413);
    chunks.push(chunk);
  }
  if (!size) return {};
  check(
    /^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''),
    'JSON 형식으로 전송해 주세요.',
    415,
  );
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new ApiError(400, '요청 형식이 잘못되었습니다.');
  }
  check(data && typeof data === 'object' && !Array.isArray(data), '요청 형식이 잘못되었습니다.');
  return data;
}

export async function api(db, limit, req, { pathname, searchParams }) {
  const { method } = req;
  const input = method === 'GET' ? null : await readInput(req);
  const action = pathname.match(/^\/api\/(signup|login|logout)$/)?.[1];
  if (action && method === 'POST') {
    const headers = new Headers(securityHeaders);
    const result = await authenticate(db, req, headers, action, input, limit);
    return json(action === 'signup' ? 201 : 200, result, headers);
  }
  const user = currentUser(db, req);
  if (method === 'GET' && pathname === '/api/me') return json(200, { user });
  const view = method === 'POST' && pathname.match(/^\/api\/posts\/([1-9]\d*)\/view$/);
  if (view && Number.isSafeInteger(Number(view[1]))) {
    limit('view:' + req.clientIP, 90);
    return json(200, postAction(db, user, Number(view[1]), 'POST/view'));
  }
  if (method !== 'GET') {
    check(user, '로그인이 필요합니다.', 401);
    limit('write:' + user.id, 90);
  }
  if (pathname === '/api/posts') {
    if (method === 'GET') return json(200, feed(db, searchParams, user));
    if (method === 'POST') return json(201, createPost(db, user, input));
  }
  const match = pathname.match(/^\/api\/posts\/([1-9]\d*)(\/comments|\/save)?$/);
  check(match && Number.isSafeInteger(Number(match[1])), '요청한 주소를 찾을 수 없어요.', 404);
  const operation = method + (match[2] ?? '');
  const result = postAction(db, user, Number(match[1]), operation, input);
  return json(operation === 'POST/comments' ? 201 : 200, result);
}
