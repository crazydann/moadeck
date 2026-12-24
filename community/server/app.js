import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { authenticate, currentUser, rateLimiter } from './auth.js';
import { openDatabase } from './database.js';
import { createPost, feed, postAction } from './posts.js';
import { ApiError, check } from './validation.js';

const types = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.jpg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
]);

async function servePublic(path, res) {
  const route = /^\/(?:posts\/[1-9]\d*(?:\/edit)?|write|saved|mine|guide)?$/;
  const file = route.test(path) ? '/index.html' : path;
  const type = types.get(extname(file));
  if (type && /^\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/.test(file)) {
    try {
      const bytes = await readFile(new URL('../public' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      res.end(bytes);
      return;
    } catch (err) {
      if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err;
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('페이지를 찾을 수 없어요.');
}

function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function readInput(req) {
  const { origin, host } = req.headers;
  const site = req.headers['sec-fetch-site'];
  const validOrigin =
    !origin || origin === 'https://' + host || (!req.socket.encrypted && origin === 'http://' + host);
  check(validOrigin && (!site || site === 'same-origin'), '같은 사이트에서 다시 시도해 주세요.', 403);

  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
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

async function api(db, limit, req, res, { pathname, searchParams }) {
  const { method } = req;
  const input = method === 'GET' ? null : await readInput(req);
  const action = pathname.match(/^\/api\/(signup|login|logout)$/)?.[1];
  if (action && method === 'POST') {
    const result = await authenticate(db, req, res, action, input, limit);
    return json(res, action === 'signup' ? 201 : 200, result);
  }
  const user = currentUser(db, req);
  if (method === 'GET' && pathname === '/api/me') return json(res, 200, { user });
  if (method !== 'GET') {
    check(user, '로그인이 필요합니다.', 401);
    limit('write:' + user.id, 90);
  }
  if (pathname === '/api/posts') {
    if (method === 'GET') return json(res, 200, feed(db, searchParams, user));
    if (method === 'POST') return json(res, 201, createPost(db, user, input));
  }
  const match = pathname.match(/^\/api\/posts\/([1-9]\d*)(\/comments|\/save)?$/);
  check(match && Number.isSafeInteger(Number(match[1])), '요청한 주소를 찾을 수 없어요.', 404);
  const operation = method + (match[2] ?? '');
  const result = postAction(db, user, Number(match[1]), operation, input);
  json(res, operation === 'POST/comments' ? 201 : 200, result);
}

export function createApp({ dbPath }) {
  const db = openDatabase(dbPath);
  const limit = rateLimiter();
  const server = createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      check(req.url.startsWith('/') && !req.url.startsWith('//'), '요청 주소가 잘못되었습니다.');
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        await api(db, limit, req, res, url);
      } else {
        check(req.method === 'GET' || req.method === 'HEAD', '지원하지 않는 요청입니다.', 405);
        await servePublic(url.pathname, res);
      }
    } catch (err) {
      req.resume();
      if (err instanceof ApiError) return json(res, err.status, { error: err.message });
      console.error('요청 처리 실패', err.code ?? err.name);
      json(res, 500, { error: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
    }
  });
  server.once('close', () => db.close());
  return server;
}
