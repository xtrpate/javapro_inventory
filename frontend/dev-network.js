import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function projectNetwork() {
  let fileSettings;
  try { fileSettings = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read the root .env file. Check file permissions and encoding.', { cause: error });
  }
  return developmentNetwork({ ...fileSettings, ...process.env });
}

export function developmentNetwork(env) {
  function port(name, fallback) {
    const value = Number(env[name] || fallback);
    if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(name + ' must be a valid TCP port.');
    return value;
  }
  const backendHost = env.HOST?.trim() || '127.0.0.1';
  const backendPort = port('PORT', 3001);
  const frontendPort = port('FRONTEND_PORT', 5173);
  const connectHost = backendHost === '0.0.0.0' ? '127.0.0.1' : backendHost === '::' ? '::1' : backendHost;
  const address = connectHost.includes(':') ? '[' + connectHost + ']' : connectHost;
  return { backendHost, backendPort, frontendHost: '127.0.0.1', frontendPort, proxy: 'http://' + address + ':' + backendPort };
}

export async function checkPort(host, port) {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen({ host, port, exclusive: true }, () => probe.close(error => error ? reject(error) : resolve()));
  });
}
