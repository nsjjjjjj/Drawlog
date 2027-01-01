import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['ui.spec.js', 'resilience.spec.js'],
  workers: 2,
  fullyParallel: false,
  outputDir: '/tmp/drawlog-engine-results',
  projects: ['chromium', 'webkit'].map((browserName) => ({ name: browserName, use: { browserName } })),
  use: { viewport: { width: 512, height: 512 }, baseURL: 'http://127.0.0.1:5196' },
  webServer: {
    command: 'npm run dev -- --port 5196 --strictPort',
    url: 'http://127.0.0.1:5196/e2e/index.html',
  },
});
