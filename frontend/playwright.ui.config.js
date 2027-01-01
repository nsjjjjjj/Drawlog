import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: ['ui.spec.js', 'resilience.spec.js'],
  workers: 1,
  fullyParallel: false,
  timeout: 45000,
  outputDir: '/tmp/drawlog-ui-results',
  projects: ['chromium', 'webkit'].map((browserName) => ({ name: browserName, use: { browserName } })),
  use: {
    baseURL: 'http://127.0.0.1:5197',
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: 'npx vite --mode mock --host 127.0.0.1 --port 5197 --strictPort',
    url: 'http://127.0.0.1:5197/',
    reuseExistingServer: false,
    timeout: 30000,
  },
});
