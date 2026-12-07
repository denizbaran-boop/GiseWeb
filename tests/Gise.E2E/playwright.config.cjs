const { defineConfig } = require('@playwright/test');
const firefoxHome = process.env.GISE_TEST_FIREFOX_HOME;

module.exports = defineConfig({
  testDir: './specs',
  use: { baseURL: 'http://127.0.0.1:5187', trace: 'retain-on-failure', launchOptions: { timeout: 20_000 } },
  webServer: {
    command: 'node serve.mjs', url: 'http://127.0.0.1:5187/api/events', timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
  projects: [
    { name: 'Chrome', use: { channel: 'chrome' } },
    { name: 'Edge', use: { channel: 'msedge' } },
    { name: 'Firefox', use: {
      browserName: 'firefox',
      launchOptions: {
        timeout: 20_000,
        ...(firefoxHome ? { env: { ...process.env, CFFIXED_USER_HOME: firefoxHome } } : {}),
      },
    } },
    { name: 'WebKit', use: { browserName: 'webkit' } },
  ],
  workers: 2,
});
