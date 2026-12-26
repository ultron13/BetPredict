// End-to-end tests (backlog B17, TEST.md §5): `npm run e2e`. Not part of `npm run verify` or
// the coverage gate. The web server is the real app on the production build with in-memory
// storage and a scripted model (e2e/server.mjs): no Redis, network or OpenRouter.
import { defineConfig, devices } from '@playwright/test'

const PORT = Number(process.env.E2E_PORT || 4317)
// One instant for the whole run, inherited by the server and the workers (e2e/test.mjs): the
// workers load this file again, and keep the main process's value.
process.env.E2E_NOW ||= new Date().toISOString()

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.mjs',
  // S-02: the production smoke test runs only with playwright.smoke.config.mjs.
  testIgnore: /prod-smoke\.spec/,
  outputDir: 'e2e/.results',
  // One worker: the tests share the server's in-memory accounts and settings.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'line' : [['list']],
  timeout: 30_000,
  expect: { timeout: 8_000 },
  // The offline worker answers requests before `page.route` sees them; e2e/offline.spec.mjs allows it.
  use: { serviceWorkers: 'block', baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }, testIgnore: /mobile\.spec|vitals\.spec|prod-smoke\.spec/ },
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true }, testMatch: /mobile\.spec/ },
    // Iteration 69: the Web Vitals ceilings (config/budgets.json webVitals); the spec sets its own
    // throttled phone context per page.
    { name: 'vitals', use: { ...devices['Desktop Chrome'], serviceWorkers: 'allow' }, testMatch: /vitals\.spec/ },
  ],
  webServer: {
    command: 'npm run build && node e2e/server.mjs',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { E2E_PORT: String(PORT), E2E_NOW: process.env.E2E_NOW },
  },
})
