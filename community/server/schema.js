// Shared by local SQLite and the hosted SQLite Durable Object.
export const schema = `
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

    CREATE TABLE IF NOT EXISTS post_views (
      post_id INTEGER PRIMARY KEY REFERENCES posts(id),
      views INTEGER NOT NULL DEFAULT 0
    );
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
`;
