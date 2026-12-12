import { fork } from 'node:child_process';
import { watch } from 'node:fs';
import { once } from 'node:events';
import { createInterface, emitKeypressEvents } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createLogger, createServer } from 'vite';
import { databaseConfig } from '../backend/src/db-config.js';
import { checkPort, developmentNetwork } from '../frontend/dev-network.js';
import { nodeRequirement, supportedNode } from './node-version.mjs';

const frontend = fileURLToPath(new URL('../frontend/', import.meta.url));
const backendSource = new URL('../backend/src/', import.meta.url);
let backend;
let frontendServer;
let watcher;
let timer;
let restart = Promise.resolve();
let stopping = false;

const frontendLogger = createLogger();
for (const level of ['info', 'warn', 'warnOnce', 'error']) {
  const log = frontendLogger[level].bind(frontendLogger);
  frontendLogger[level] = (message, options) => log('[frontend] ' + message, options);
}

async function startBackend() {
  const child = fork(new URL('server.js', backendSource), [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  backend = child;
  for (const [source, output] of [[child.stdout, console.log], [child.stderr, console.error]]) {
    createInterface({ input: source }).on('line', line => output('[backend] ' + line));
  }
  child.once('exit', () => {
    if (backend === child) {
      backend = undefined;
      if (!stopping && watcher) console.error('[backend] Waiting for a backend file change to restart.');
    }
  });
  await Promise.race([
    once(child, 'message'),
    once(child, 'exit').then(() => { throw new Error('The backend stopped before it was ready.'); }),
  ]);
}

async function stopBackend() {
  const child = backend;
  backend = undefined;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const deadline = setTimeout(() => child.kill(), 7000);
  try {
    if (child.connected) child.send('shutdown', error => { if (error) child.kill(); });
    else child.kill();
    await exited;
  } finally { clearTimeout(deadline); }
}

const stdin = process.stdin;
const rawMode = Boolean(stdin.isTTY && stdin.isRaw);
function onKey(_text, key) {
  if (key?.ctrl && key.name === 'c') void stop();
}

async function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  clearTimeout(timer);
  watcher?.close();
  if (stdin.isTTY) {
    stdin.off('keypress', onKey);
    stdin.setRawMode(rawMode);
    stdin.pause();
  }
  const results = await Promise.allSettled([stopBackend(), frontendServer?.close()]);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('Development shutdown failed:', result.reason.message);
      process.exitCode = 1;
    }
  }
}

for (const signal of ['SIGINT', 'SIGTERM', ...(process.platform === 'win32' ? ['SIGBREAK'] : [])]) {
  process.on(signal, () => { void stop(); });
}
if (stdin.isTTY) {
  emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.on('keypress', onKey);
}

try {
  if (!supportedNode(process.versions.node)) throw new Error(nodeRequirement);
  databaseConfig();
  const network = developmentNetwork(process.env);
  for (const [label, host, port] of [['Backend', network.backendHost, network.backendPort], ['Frontend', network.frontendHost, network.frontendPort]]) {
    await checkPort(host, port).catch(error => {
      if (error.code === 'EADDRINUSE') throw new Error(label + ' port ' + port + ' is occupied. Use the existing server, stop it in its own terminal, or configure a different port.');
      throw error;
    });
  }
  await startBackend();
  if (!stopping) {
    frontendServer = await createServer({ root: frontend, customLogger: frontendLogger });
    if (stopping) await frontendServer.close();
    else {
      await frontendServer.listen();
      frontendServer.printUrls();
      if (!stopping) watcher = watch(backendSource, { recursive: true }, (_event, filename) => {
        if (!filename?.endsWith('.js')) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          restart = restart.then(async () => {
            if (stopping) return;
            await stopBackend();
            if (!stopping) await startBackend();
          }).catch(error => console.error('[backend] ' + error.message));
        }, 150);
      });
    }
  }
} catch (error) {
  if (!stopping) {
    console.error('Development startup failed:', error.message);
    await stop(1);
  }
}
