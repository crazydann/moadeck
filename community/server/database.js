import { schema } from './schema.js';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const appId = 0x4d4f4144; // MOAD

export function openDatabase(path) {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    // Create a private database before SQLite opens it. Never truncate an existing file.
    closeSync(openSync(path, 'a', 0o600));
  }
  const db = new DatabaseSync(path);
  // Don't initialize an unrelated SQLite file if MOA_DB was set incorrectly.
  const { application_id } = db.prepare('PRAGMA application_id').get();
  const { user_version } = db.prepare('PRAGMA user_version').get();
  const empty = !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
  if (
    !(application_id === appId && user_version === 1) &&
    !(empty && application_id === 0 && user_version === 0)
  ) {
    db.close();
    throw new Error('다른 앱 또는 지원하지 않는 버전의 DB입니다. MOA_DB 경로를 확인하세요.');
  }
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    BEGIN IMMEDIATE;
    PRAGMA application_id = ${appId};
    PRAGMA user_version = 1;

    ${schema}
    COMMIT;
  `);
  return db;
}
