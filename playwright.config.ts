import { defineConfig } from '@playwright/test';

// Ensure local server readiness probes and test requests bypass any system HTTP proxy
delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
delete process.env.http_proxy;
delete process.env.https_proxy;
process.env.NO_PROXY = 'localhost,127.0.0.1,::1';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  webServer: [
    {
      command: 'npx ts-node src/server.ts',
      cwd: './BACKEND',
      url: 'http://localhost:5000/health',
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
      env: {
        ...process.env,
        PORT: '5000',
        NODE_ENV: 'development',
      },
    },
    {
      command: 'npx next dev -p 3000',
      cwd: './FRONTEND',
      url: 'http://localhost:3000',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: 'http://localhost:5000',
      },
    },
    {
      command: 'npx next dev -p 3001',
      cwd: './admin',
      url: 'http://localhost:3001/login',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: 'http://localhost:5000',
      },
    },
  ],
});
