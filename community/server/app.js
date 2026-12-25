import { counter } from './counts.js';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { rateLimiter } from './auth.js';
import { openDatabase } from './database.js';
import { api, errorResponse, securityHeaders } from './api.js';
import { check } from './validation.js';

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

async function servePublic(path, res, aggregate) {
  const route = /^\/(?:posts\/[1-9]\d*(?:\/edit)?|write|saved|mine|guide)?$/;
  const file = route.test(path) ? '/index.html' : path;
  const type = types.get(extname(file));
  if (type && /^\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/.test(file)) {
    try {
      const bytes = await readFile(new URL('../public' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      res.end(aggregate && file === '/index.html'
        ? bytes.toString().replace('<head>', '<head><meta name="aggregate-counts" content="enabled">') : bytes);
      return;
    } catch (err) {
      if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err;
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('페이지를 찾을 수 없어요.');
}

async function send(res, response) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
}

export function createApp({ dbPath, aggregate = false }) {
  const db = openDatabase(dbPath);
  const counts = aggregate && counter(db);
  const timer = counts && setInterval(counts.commit, 60000).unref();
  const limit = rateLimiter();
  const server = createServer(async (req, res) => {
    for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
    try {
      check(req.url.startsWith('/') && !req.url.startsWith('//'), '요청 주소가 잘못되었습니다.');
      const url = new URL(req.url, 'http://localhost');
      if (counts && /^\/metrics\/(start|visit|observe)\.mjs$/.test(req.url)) {
        const source = await readFile(new URL('../analytics/' + url.pathname.slice(9), import.meta.url));
        res.writeHead(200, {'Content-Type':'text/javascript'});
        res.end(source);
      } else if (counts && req.url === '/metrics/counts') {
        await counts.ingest(req);
        res.writeHead(204).end();
      } else if (url.pathname.startsWith('/api/')) {
        const response = await api(
          db,
          limit,
          {
            method: req.method,
            headers: req.headers,
            secure: Boolean(req.socket.encrypted),
            clientIP: req.socket.remoteAddress,
            body: req.iterator({ destroyOnReturn: false }),
          },
          url,
        );
        await send(res, response);
      } else {
        check(req.method === 'GET' || req.method === 'HEAD', '지원하지 않는 요청입니다.', 405);
        await servePublic(url.pathname, res, aggregate);
      }
    } catch (err) {
      req.resume();
      await send(res, errorResponse(err));
    }
  });
  server.once('close', () => { clearInterval(timer); if (counts) counts.commit(); db.close(); });
  return server;
}
