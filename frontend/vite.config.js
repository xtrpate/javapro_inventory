import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const workspace = fileURLToPath(new URL('../', import.meta.url));
export default defineConfig(({ mode }) => {
  const { PORT = '3001' } = loadEnv(mode, workspace, 'PORT');
  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:' + PORT } },
  };
});
