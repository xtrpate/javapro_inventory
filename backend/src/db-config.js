import { createHash, createPublicKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { workspace } from './env.js';

export function configError(message) {
  return Object.assign(new Error(message), { code: 'DB_CONFIG' });
}

export function parseRsaPublicKey(pem) {
  // Some Windows exports append a NUL after the PEM footer.
  const lines = pem.replace(/^\uFEFF/, '').replace(/[\s\0]+$/, '').split(/\r?\n/).map(line => line.trim());
  const marker = /^-----BEGIN (RSA PUBLIC KEY|PUBLIC KEY)-----$/.exec(lines.shift());
  const footer = lines.pop();
  const encoded = lines.join('');
  if (!marker || footer !== '-----END ' + marker[1] + '-----' || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw configError('Expected one complete PEM RSA public key. Use the MySQL server public key exported as UTF-8.');
  }
  try {
    const type = marker[1] === 'RSA PUBLIC KEY' ? 'pkcs1' : 'spki';
    const der = Buffer.from(encoded, 'base64');
    const key = createPublicKey({ key: der, format: 'der', type });
    if (key.asymmetricKeyType !== 'rsa' || der.toString('base64') !== encoded ||
      !key.export({ format: 'der', type }).equals(der)) throw new Error('Invalid RSA public key');
    return {
      pem: key.export({ format: 'pem', type: 'spki' }),
      fingerprint: createHash('sha256').update(key.export({ format: 'der', type: 'spki' })).digest('hex'),
    };
  } catch {
    throw configError('Invalid RSA public key data. Export the complete public key from the intended MySQL server.');
  }
}

export function matchFingerprint(actual, expected) {
  if (!/^[a-f0-9]{64}$/i.test(expected)) throw configError('MySQL RSA fingerprint must contain 64 hexadecimal SHA-256 characters.');
  if (actual !== expected.toLowerCase()) throw configError('MySQL RSA fingerprint mismatch. Obtain the public key for this MySQL instance through a trusted channel.');
}

export function trustPaths(env = process.env, root = workspace) {
  const legacy = env.DB_SERVER_PUBLIC_KEY?.trim();
  const current = env.DB_SERVER_PUBLIC_KEY_FILE?.trim();
  const ca = env.DB_TLS_CA?.trim();
  if (legacy && current) throw configError('Set only one of DB_SERVER_PUBLIC_KEY or DB_SERVER_PUBLIC_KEY_FILE.');
  if (ca && (legacy || current)) throw configError('Select one MySQL trust method. With DB_TLS_CA, clear both RSA key path settings.');
  if (env.DB_SERVER_PUBLIC_KEY_SHA256?.trim() && !(current || legacy)) throw configError('DB_SERVER_PUBLIC_KEY_SHA256 requires an RSA key file.');
  return { key: (current || legacy) ? resolve(root, current || legacy) : undefined, ca: ca ? resolve(root, ca) : undefined };
}

function readTrustFile(path, label) {
  try { return readFileSync(path, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') throw configError(label + ' file is missing. Provision it for this MySQL instance and check the path shown by npm run doctor.');
    throw configError(label + ' file is unreadable. Use a trusted local copy readable by the application.');
  }
}

function certificateAuthority(path) {
  const contents = readTrustFile(path, 'MySQL TLS CA').replace(/^\uFEFF/, '').trim();
  const certificates = contents.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  try {
    if (!certificates.length || contents.replaceAll(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, '').trim()) {
      throw new Error('Invalid certificate file');
    }
    for (const pem of certificates) if (!new X509Certificate(pem).ca) throw new Error('Expected a CA certificate');
    return certificates;
  } catch {
    throw configError('DB_TLS_CA must contain one or more complete PEM CA certificates.');
  }
}

export function databaseConfig(env = process.env, root = workspace) {
  const { DB_NAME: database, DB_USER: user, DB_PASSWORD: password } = env;
  const environment = env.DB_ENV || (env.NODE_ENV === 'production' ? 'production' : 'development');
  const host = env.DB_HOST?.trim() || '127.0.0.1';
  const port = Number(env.DB_PORT || 3306);
  if (!database?.trim() || !user?.trim() || !password) throw configError('Set DB_NAME, DB_USER and DB_PASSWORD in the root .env or process environment.');
  if (user.trim().toLowerCase() === 'root') throw configError('Set DB_USER to a dedicated application account.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw configError('DB_PORT must be a valid TCP port.');
  if (!['development', 'integration', 'production'].includes(environment)) throw configError('DB_ENV must be development, integration or production.');
  if (env.NODE_ENV === 'production' && environment !== 'production') throw configError('NODE_ENV=production requires DB_ENV=production.');
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase());
  if (environment === 'integration' && (!loopback || !/^javapro_inventory_test(?:_[a-z0-9_]+)?$/.test(database) ||
    !/^javapro_test(?:_[a-z0-9_]+)?$/.test(user))) {
    throw configError('Integration requires loopback MySQL, a javapro_inventory_test schema and a dedicated javapro_test account (optional underscore suffixes).');
  }
  const paths = trustPaths(env, root);
  if ((!loopback || environment === 'production') && !paths.ca) {
    throw configError('Remote and production MySQL require DB_TLS_CA and the certificate hostname in DB_HOST.');
  }
  if (!paths.key && !paths.ca) throw configError('Set a trusted DB_SERVER_PUBLIC_KEY_FILE for local MySQL or DB_TLS_CA for verified TLS.');
  const rsa = paths.key ? parseRsaPublicKey(readTrustFile(paths.key, 'MySQL RSA public key')) : undefined;
  if (rsa && env.DB_SERVER_PUBLIC_KEY_SHA256?.trim()) matchFingerprint(rsa.fingerprint, env.DB_SERVER_PUBLIC_KEY_SHA256.trim());
  return { environment, host, port, database, user, password, paths, rsa, ca: paths.ca ? certificateAuthority(paths.ca) : undefined };
}
