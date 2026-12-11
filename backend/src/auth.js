import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db, transaction } from './db.js';
import { HttpError, password, username } from './validation.js';

const derive = promisify(scrypt);
const cookie = 'javapro_session';
const lifetime = 8 * 60 * 60 * 1000;
const secure = process.env.COOKIE_SECURE === 'true';
const cookieOptions = { httpOnly: true, secure, sameSite: 'strict', path: '/' };
const missingUserHash = '00000000000000000000000000000000:' + '00'.repeat(64);

export async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password(value, true), salt, 64);
  return salt + ':' + hash.toString('hex');
}

function hashToken(token) {
  return createHash('sha256').update(token).digest();
}

async function matchesPassword(value, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await derive(value, salt, 64), Buffer.from(hash, 'hex'));
}

export async function signIn(req, res) {
  const name = username(req.body?.username);
  const value = password(req.body?.password);
  const [[user]] = await db.execute(
    'SELECT id, username, password_hash, role FROM users WHERE username = ? AND active = 1', [name],
  );
  if (!(await matchesPassword(value, user?.password_hash ?? missingUserHash)) || !user) {
    throw new HttpError(401, 'Invalid username or password.');
  }
  const token = randomBytes(32).toString('hex');
  await db.execute('DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP()');
  const [session] = await db.execute('INSERT INTO sessions (token_hash, user_id, expires_at) ' +
    'SELECT ?,id,? FROM users WHERE id=? AND active=TRUE AND password_hash=?',
  [hashToken(token), new Date(Date.now() + lifetime), user.id, user.password_hash]);
  if (!session.affectedRows) throw new HttpError(401, 'Invalid username or password.');
  res.cookie(cookie, token, { ...cookieOptions, maxAge: lifetime });
  res.json({ id: user.id, username: user.username, role: user.role });
}

export async function authenticate(req, _res, next) {
  const header = req.headers.cookie ?? '';
  const match = header.match(/(?:^|;\s*)javapro_session=([a-f0-9]{64})(?:;|$)/);
  if (!match) throw new HttpError(401, 'Sign in to continue.');
  req.tokenHash = hashToken(match[1]);
  const [[user]] = await db.execute(
    'SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id ' +
    'WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.active = 1', [req.tokenHash],
  );
  if (!user) throw new HttpError(401, 'Session expired. Sign in to continue.');
  req.user = user;
  next();
}

export async function signOut(req, res) {
  await db.execute('DELETE FROM sessions WHERE token_hash = ?', [req.tokenHash]);
  res.clearCookie(cookie, cookieOptions).sendStatus(204);
}

export async function changePassword(req, res) {
  const current = password(req.body?.current);
  const replacement = password(req.body?.replacement, true);
  const [[user]] = await db.execute('SELECT password_hash FROM users WHERE id=? AND active=TRUE', [req.user.id]);
  if (!user || !(await matchesPassword(current, user.password_hash))) {
    throw new HttpError(400, 'The current password is incorrect.');
  }
  const hash = await hashPassword(replacement);
  await transaction(async connection => {
    const [result] = await connection.execute(
      'UPDATE users SET password_hash=? WHERE id=? AND password_hash=? AND active=TRUE',
      [hash, req.user.id, user.password_hash],
    );
    if (!result.affectedRows) throw new HttpError(409, 'Account changed. Sign in again.');
    await connection.execute('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', [req.user.id, req.tokenHash]);
  });
  res.sendStatus(204);
}

export function admin(req, _res, next) {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Administrator access is required.');
  next();
}
