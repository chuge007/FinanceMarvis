import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 45_000,
  use: {
    baseURL: 'http://127.0.0.1:5198',
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server/index.mjs',
    url: 'http://127.0.0.1:5198/__marvis_ping',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      PORT: '5198',
      MARVIS_DATA_DIR: '.tmp-e2e',
      MARVIS_DB_DRIVER: 'jsonl',
      MARVIS_PROFILE: 'lean',
      MARVIS_NO_BACKFILL: '1',
    },
  },
});
