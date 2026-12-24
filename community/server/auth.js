import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { check, credentials } from './validation.js';

const deriveKey = promisify(scrypt);
const sessionSeconds = 30 * 24 * 60 * 60;
const digest = (token) => createHash('sha256').update(token).digest();

// Bound the number of expensive password checks as well as writes per client.
// This service runs as a single process. Do not trust a client-supplied forwarding address.
export function rateLimiter() {
  const counts = new Map();
  let resetAt = Date.now() + 60_000;
  return (key, limit) => {
    if (Date.now() >= resetAt) {
      counts.clear();
      resetAt = Date.now() + 60_000;
    }
    const count = counts.get(key) ?? 0;
    check(count < limit, '요청이 너무 많아요. 1분 후 다시 시도해 주세요.', 429);
    counts.set(key, count + 1);
  };
}

function sessionDigest(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)moadeck=([\w-]{43})(?:;|$)/)?.[1];
  return token ? digest(token) : null;
}

export function currentUser(db, req) {
  const hash = sessionDigest(req);
  if (!hash) return null;
  return (
    db
      .prepare(
        `
    SELECT u.id, u.name FROM users u JOIN sessions s ON s.user_id=u.id
    WHERE s.digest=? AND s.expires_at>?
  `,
      )
      .get(hash, Date.now()) ?? null
  );
}

function setSession(db, req, res, user) {
  const previous = sessionDigest(req);
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
  if (previous) db.prepare('DELETE FROM sessions WHERE digest=?').run(previous);
  const secure = req.socket.encrypted || req.headers.origin?.startsWith('https://');
  const token = user ? randomBytes(32).toString('base64url') : '';
  if (user) {
    db.prepare('INSERT INTO sessions(digest,user_id,expires_at) VALUES(?,?,?)').run(
      digest(token),
      user.id,
      now + sessionSeconds * 1000,
    );
  }
  res.setHeader(
    'Set-Cookie',
    `moadeck=${token}; Path=/; Max-Age=${user ? sessionSeconds : 0}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
  );
  return { user };
}

export async function authenticate(db, req, res, action, input, limit) {
  if (action === 'logout') return setSession(db, req, res, null);
  limit('auth:' + req.socket.remoteAddress, 30);
  const { name, password } = credentials(input);
  const existing = db.prepare('SELECT * FROM users WHERE name=?').get(name);
  const signup = action === 'signup';
  const salt = signup || !existing ? randomBytes(16) : existing.salt;
  const hash = await deriveKey(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  if (signup) {
    const user = db
      .prepare(
        `
      INSERT INTO users(name, salt, password_hash) VALUES(?,?,?)
      ON CONFLICT(name) DO NOTHING RETURNING id,name
    `,
      )
      .get(name, salt, hash);
    check(user, '이미 사용 중인 닉네임입니다.', 409);
    return setSession(db, req, res, user);
  }
  check(
    existing && timingSafeEqual(hash, existing.password_hash),
    '닉네임 또는 비밀번호를 확인해 주세요.',
    401,
  );
  return setSession(db, req, res, { id: existing.id, name: existing.name });
}
