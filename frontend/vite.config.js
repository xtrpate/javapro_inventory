import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const workspace = fileURLToPath(new URL('../', import.meta.url));
export default defineConfig(({ command, mode }) => {
  const { PORT = '3001' } = loadEnv(mode, workspace, 'PORT');
  const { VITE_APP_MODE: configuredMode } = loadEnv(mode, workspace, 'VITE_APP_MODE');
  const appMode = configuredMode || (command === 'serve' || mode === 'prototype' ? 'prototype' : 'integrated');
  if (!['prototype', 'integrated'].includes(appMode)) throw new Error('VITE_APP_MODE must be prototype or integrated.');
  return {
    plugins: [react()],
    define: { 'import.meta.env.VITE_APP_MODE': JSON.stringify(appMode) },
    server: { host: '127.0.0.1', port: 5173, strictPort: true,
      ...(appMode === 'integrated' && { proxy: { '/api': 'http://127.0.0.1:' + PORT } }) },
  };
});
