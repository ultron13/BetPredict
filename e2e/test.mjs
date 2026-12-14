// The specs' `test`: every page's clock reads one instant for the whole run, the instant the
// server built its slates from (E2E_NOW, set once by playwright.config.mjs). A run that crossed
// midnight in the slates' zone (2026-12-15, 00:00 Johannesburg) had the server's "today" still
// on the 14th while the browser's had moved on: four tests failed for the date, not the app.
// Timers still run; only Date is pinned. A test may set its own time after this.
import { test as base, expect } from '@playwright/test'
import { E2E_NOW } from './now.mjs'

export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.clock.setFixedTime(E2E_NOW)
    await provide(page)
  },
})
export { expect }
