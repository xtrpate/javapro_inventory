import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { environmentFile, workspace } from '../backend/src/env.js';

try {
  let template = readFileSync(resolve(workspace, '.env.example'), 'utf8');
  template = template.replace(/^INVENTORY_BASELINE_KEY=$/m, 'INVENTORY_BASELINE_KEY=' + randomBytes(32).toString('hex'));
  const values = Object.entries(process.env).filter(([name]) => name.startsWith('JAVAPRO_SETUP_DB_'));
  for (const [name, value] of values) {
    const setting = name.slice('JAVAPRO_SETUP_'.length);
    const escaped = [value, ...['"', "'", '`'].map(quote => quote + value + quote)]
      .find(candidate => !/[\r\n]/.test(value) && parseEnv(setting + '=' + candidate + '\n')[setting] === value);
    if (escaped === undefined) throw new Error('A setup value cannot be stored in dotenv. Set that value through the process environment.');
    template = template.replace(new RegExp('^' + setting + '=.*$', 'm'), () => setting + '=' + escaped);
  }
  writeFileSync(environmentFile, template, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  console.log('Created the local root .env.');
} catch (error) {
  if (error.code === 'EEXIST') console.log('The existing root .env was preserved.');
  else {
    console.error(error.code ? 'Could not create the root .env (' + error.code + ').' : error.message);
    process.exitCode = 1;
  }
}
