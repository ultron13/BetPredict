// S-02: `npm run smoke:prod`, the read-only production smoke test (e2e/prod-smoke.spec.mjs).
// No web server: it checks the deployed site, production unless SMOKE_URL says otherwise.
import { defineConfig, devices } from '@playwright/test'

export const PRODUCTION_URL = 'https://betpredict-xi.vercel.app'

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'prod-smoke.spec.mjs',
  outputDir: 'e2e/.results-smoke',
  // One page at a time: a light, sequential read of production (PROMPT_SOLID.md load rule).
  workers: 1,
  fullyParallel: false,
  // One more try, so a dropped connection is not an alarm; a fault that stays still fails.
  retries: 1,
  // When the whole site is down every page fails alike: five say it.
  maxFailures: 5,
  // On GitHub each failure's reason is also shown on the run's own page.
  reporter: [['list'], ...(process.env.GITHUB_ACTIONS ? [/** @type {[string]} */ (['github'])] : [])],
  timeout: 60_000,
  use: { baseURL: process.env.SMOKE_URL || PRODUCTION_URL, ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
})
