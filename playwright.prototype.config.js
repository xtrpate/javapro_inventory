import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:5173';

export default defineConfig({
  testDir: 'frontend/test',
  testMatch: '**/prototype.spec.js',
  outputDir: 'test-results/prototype',
  webServer: {
    command: 'node node_modules/vite/bin/vite.js frontend',
    url,
    env: { VITE_APP_MODE: 'prototype', PORT: '43999' },
    reuseExistingServer: process.env.INVENTORY_PROTOTYPE_USE_RUNNING_SERVER === '1',
  },
  use: { baseURL: url },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { viewport: { width: 1100, height: 800 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
});
