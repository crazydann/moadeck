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

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      salt BLOB NOT NULL,
      password_hash BLOB NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      digest BLOB PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY,
      author_id INTEGER NOT NULL REFERENCES users(id),
      type TEXT NOT NULL CHECK(type IN ('made', 'test', 'need', 'free')),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      url TEXT NOT NULL,
      feedback TEXT NOT NULL,
      tags TEXT NOT NULL CHECK(json_valid(tags)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS posts_by_author ON posts(author_id, id);
    CREATE INDEX IF NOT EXISTS posts_by_type ON posts(type, id);

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id),
      author_id INTEGER NOT NULL REFERENCES users(id),
      parent_id INTEGER REFERENCES comments(id),
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS post_comments ON comments(post_id, id);

    CREATE TABLE IF NOT EXISTS saves (
      user_id INTEGER NOT NULL REFERENCES users(id),
      post_id INTEGER NOT NULL REFERENCES posts(id),
      PRIMARY KEY(user_id, post_id)
    ) STRICT;
    COMMIT;
  `);
  return db;
}
