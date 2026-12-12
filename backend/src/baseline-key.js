import { HttpError } from './validation.js';

export function baselineKeyState(env = process.env) {
  const value = env.INVENTORY_BASELINE_KEY;
  if (!value) return 'missing';
  if (!/^[a-f0-9]{64}$/i.test(value) || new Set(Buffer.from(value, 'hex')).size < 16) return 'invalid';
  return 'configured';
}

export function baselineSigningKey(env = process.env) {
  if (baselineKeyState(env) !== 'configured') throw new HttpError(503, 'Configure a persistent Excel baseline signing key.');
  return Buffer.from(env.INVENTORY_BASELINE_KEY, 'hex');
}
