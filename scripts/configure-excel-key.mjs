import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { environmentFile } from '../backend/src/env.js';
import { baselineKeyState } from '../backend/src/baseline-key.js';

try {
  const contents = readFileSync(environmentFile, 'utf8');
  const configured = parseEnv(contents).INVENTORY_BASELINE_KEY;
  if (baselineKeyState() === 'invalid') throw new Error('An existing Excel signing key is invalid. Use the documented rotation procedure.');
  if (baselineKeyState() === 'configured' || configured) {
    console.log('The existing Excel baseline signing key was preserved.');
  } else {
    const newline = contents.includes('\r\n') ? '\r\n' : '\n';
    const assignment = 'INVENTORY_BASELINE_KEY=' + randomBytes(32).toString('hex');
    const setting = /^[ \t]*(?:export[ \t]+)?INVENTORY_BASELINE_KEY[ \t]*=[^\r\n]*/gm;
    const count = [...contents.matchAll(setting)].length;
    if (count > 1) throw new Error('Resolve duplicate Excel key definitions before provisioning.');
    const updated = count ? contents.replace(setting, assignment)
      : contents + (contents.endsWith('\n') ? '' : newline) + assignment + newline;
    writeFileSync(environmentFile, updated, { encoding: 'utf8', mode: 0o600 });
    console.log('Provisioned the private Excel baseline signing key in the root .env.');
  }
} catch (error) {
  console.error(error.code ? 'Excel signing key setup failed (' + error.code + ').' : error.message);
  process.exitCode = 1;
}
