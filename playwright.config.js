import { defineConfig, devices } from '@playwright/test';

const port = 4179;
const baseURL = 'http://127.0.0.1:' + port + '/robot/';
const channel = process.env.KINETICA_BROWSER_CHANNEL || undefined;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: {
    ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 }, channel, baseURL,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --configLoader runner --host 127.0.0.1 --strictPort --port ' + port + ' --base /robot/',
    url: baseURL,
  },
});
