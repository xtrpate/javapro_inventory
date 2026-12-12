import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const workspace = fileURLToPath(new URL('../../', import.meta.url));
export const environmentFile = resolve(workspace, '.env');

export function loadEnvironment(path = environmentFile) {
  try {
    process.loadEnvFile(path);
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read the root .env file. Check file permissions and encoding.', { cause: error });
    return false;
  }
}

export const hasEnvironmentFile = loadEnvironment();
