import { resolve } from 'node:path';
import { createApp } from './server/app.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const dbPath = resolve(process.env.MOA_DB || resolve(import.meta.dirname, 'data/community.sqlite'));
const server = createApp({ dbPath, aggregate: process.env.MOA_COUNTS === "1" });
server.listen(port, host, () => console.log(`MoaDeck http://${host}:${server.address().port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
