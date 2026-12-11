import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'frontend/test',
  testIgnore: '**/prototype.spec.js',
  outputDir: 'test-results/e2e',
  use: { baseURL: process.env.INVENTORY_TEST_URL || 'http://127.0.0.1:3001' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { viewport: { width: 1100, height: 800 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
});
