import { metrics } from '../analytics/visit.mjs';
import { surfaces } from '../analytics/observe.mjs';
import { check } from './validation.js';

const keys = new Set([...metrics, ...Object.keys(surfaces).map(k => 'impression_' + k)]);

export function counter(db) {
  db.exec('CREATE TABLE IF NOT EXISTS product_counts(metric TEXT PRIMARY KEY, total INTEGER NOT NULL)');
  const add = db.prepare('INSERT INTO product_counts VALUES (?, ?) ON CONFLICT(metric) DO UPDATE SET total = total + excluded.total');
  // Combine requests in memory. Never write a per-request transaction or log.
  const sums = new Map();
  function commit() {
    for (const [key, n] of sums) {
      if (n < 20) continue;
      add.run(key, n);
      sums.delete(key);
    }
  }
  return { commit, async ingest(req) {
    check(req.method === 'POST' && req.headers['content-type'] === 'application/json'
      && !req.headers.cookie && req.headers['sec-fetch-site'] === 'same-origin', 'Invalid request');
    let body = '';
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      body += chunk.toString('latin1');
      check(body.length <= 8192, 'Too large');
    }
    let data;
    try { data = JSON.parse(body); } catch { check(false, 'Invalid counts'); }
    check(data && typeof data === 'object' && !Array.isArray(data), 'Invalid counts');
    const entries = Object.entries(data);
    check(entries.every(([key,n]) => keys.has(key) && Number.isInteger(n) && n > 0 && n <= 1000), 'Invalid counts');
    for (const [key,n] of entries) sums.set(key, (sums.get(key) || 0) + n);
  }};
}
