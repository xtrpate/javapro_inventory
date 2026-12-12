import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { projectNetwork } from './dev-network.js';

export default defineConfig(() => {
  const network = projectNetwork();
  return {
    plugins: [react()],
    server: { host: network.frontendHost, port: network.frontendPort, strictPort: true, proxy: { '/api': network.proxy } },
  };
});
