import { defineConfig } from '@playwright/test'

// End-to-end scenarios (issue #19): a real browser against the real running app, which is the
// Go server, PostgreSQL and the React app. Nothing is mocked. `npm run e2e` starts the Go server
// and the Vite dev server by itself, on ports of its own so a running dev setup is not touched.
//
//   E2E_DATABASE_URL   required. A PostgreSQL URL for the member_app role. The scenarios run
//                      against this live database: each run creates its own two accounts
//                      (e2e-<run>-...@e2e.invalid), uses only those and removes them at the end;
//                      no other row is read for any purpose but a before/after count, or changed.
//   E2E_API_PORT       optional, default 8090
//   E2E_WEB_PORT       optional, default 5174
//   E2E_BROWSER        optional, default "chrome" (the installed Google Chrome);
//                      "chromium" uses the one from `npx playwright install chromium`
const databaseUrl = process.env.E2E_DATABASE_URL
if (!databaseUrl) {
  throw new Error('E2E_DATABASE_URL is not set. See web/e2e/README.md.')
}
const apiPort = process.env.E2E_API_PORT ?? '8090'
const webPort = process.env.E2E_WEB_PORT ?? '5174'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  // One worker, one file at a time: every scenario starts by resetting the same database.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://localhost:${webPort}`,
    channel: process.env.E2E_BROWSER ?? 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      // A fresh server every run, so the in-memory sign-in limit (S14) starts empty.
      command: 'go run ./cmd/server',
      cwd: '../backend',
      env: { DATABASE_URL: databaseUrl, PORT: apiPort },
      url: `http://127.0.0.1:${apiPort}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${webPort} --strictPort`,
      env: { API_PROXY_TARGET: `http://127.0.0.1:${apiPort}` },
      url: `http://localhost:${webPort}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
