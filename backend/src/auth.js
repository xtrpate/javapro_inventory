import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db, transaction } from './db.js';
import { consolidatedDatabase } from './schema.js';
import { HttpError, password, requestFields, username } from './validation.js';

const derive = promisify(scrypt);
const cookie = 'javapro_session';
const lifetime = 8 * 60 * 60 * 1000;
const secure = process.env.COOKIE_SECURE === 'true';
const cookieOptions = { httpOnly: true, secure, sameSite: 'strict', path: '/' };
const missingUserHash = '00000000000000000000000000000000:' + '00'.repeat(64);
const consolidated = process.env.DB_NAME === consolidatedDatabase;
const sessionFields = 'u.id, u.username, u.role' + (consolidated ? ', u.display_name, u.avatar_path' : '');

export async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password(value, true), salt, 64);
  return salt + ':' + hash.toString('hex');
}

function hashToken(token) {
  return createHash('sha256').update(token).digest();
}

async function matchesPassword(value, stored) {
  const valid = typeof stored === 'string' && /^[a-f\d]{32}:[a-f\d]{128}$/i.test(stored);
  const [salt, hash] = (valid ? stored : missingUserHash).split(':');
  const matches = timingSafeEqual(await derive(value, salt, 64), Buffer.from(hash, 'hex'));
  return valid && matches;
}

function sessionAccount(user) {
  const { id, username, role } = user;
  if (!consolidated) return { id, username, role };
  const avatar = user.avatar_path;
  const profileImage = typeof avatar === 'string' && /^\/(?!\/)[^\\\s]*$/.test(avatar) ? avatar : null;
  return { id, username, role, name: user.display_name?.trim() || username, profileImage };
}

export async function signIn(req, res) {
  requestFields(req.body, ['username', 'password']);
  const name = username(req.body?.username);
  const value = password(req.body?.password);
  const [[user]] = await db.execute(
    'SELECT ' + sessionFields + ', u.password_hash FROM users u WHERE u.username = ? AND u.active = TRUE', [name],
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
  res.json({ ...sessionAccount(user), ...(res.locals?.stockAlerts && { stockAlerts: true }) });
}

export async function authenticate(req, _res, next) {
  const header = req.headers.cookie ?? '';
  const match = header.match(/(?:^|;\s*)javapro_session=([a-f0-9]{64})(?:;|$)/);
  if (!match) throw new HttpError(401, 'Sign in to continue.');
  req.tokenHash = hashToken(match[1]);
  const [[user]] = await db.execute(
    'SELECT ' + sessionFields + ' FROM sessions s JOIN users u ON u.id = s.user_id ' +
    'WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.active = 1', [req.tokenHash],
  );
  if (!user) throw new HttpError(401, 'Session expired. Sign in to continue.');
  req.user = sessionAccount(user);
  next();
}

export async function signOut(req, res) {
  requestFields(req.body ?? {}, []);
  await db.execute('DELETE FROM sessions WHERE token_hash = ?', [req.tokenHash]);
  res.clearCookie(cookie, cookieOptions).sendStatus(204);
}

export async function changePassword(req, res) {
  requestFields(req.body, ['current', 'replacement']);
  const current = password(req.body?.current);
  const replacement = password(req.body?.replacement, true);
  const [[user]] = await db.execute('SELECT password_hash FROM users WHERE id=? AND active=TRUE', [req.user.id]);
  if (!user || !(await matchesPassword(current, user.password_hash))) {
    throw new HttpError(400, 'The current password is incorrect.');
  }
  const hash = await hashPassword(replacement);
  await transaction(async connection => {
    const [result] = await connection.execute(
      'UPDATE users SET password_hash=?' + (consolidated ? ', updated_at=UTC_TIMESTAMP()' : '') +
      ' WHERE id=? AND password_hash=? AND active=TRUE',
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
