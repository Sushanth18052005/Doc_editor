import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 3200);
const BASE_URL = process.env.E2E_BASE_URL || `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 12_000 },
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next dev --port ${PORT}`,
        url: `${BASE_URL}/login`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          DATABASE_URL: 'file:data/e2e.db',
          NEXT_TELEMETRY_DISABLED: '1',
        },
      },
});
