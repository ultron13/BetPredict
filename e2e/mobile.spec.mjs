// TEST.md §5, E2E-07 and UI-RESP-01: phone widths (375 px project; 320 px set here).
import { test, expect } from '@playwright/test'
import { adult, pick } from './helpers.mjs'

const PAGES = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/sources', '/health', '/responsible-gambling']
// The app polls its health endpoint, so the network never goes idle: wait for loading states and fonts instead.
const settled = async (page) => {
  await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}
const noSideways = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

test('E2E-07 at 375 px: the menu drawer, the assistant sheet and the builder work without sideways scrolling', async ({ page }) => {
  await adult(page)
  await page.goto('/')
  await noSideways(page)
  await page.getByRole('button', { name: 'Open menu' }).click()
  const nav = page.getByRole('complementary', { name: 'Main navigation' })
  await nav.getByRole('link', { name: 'Accumulator builder' }).click()
  await expect(page).toHaveURL(/\/builder$/)
  await pick(page, 'Arsenal', 'Chelsea', 'Match Result', 'Arsenal to win')
  await expect(page.getByRole('link', { name: 'Accumulator builder, 1 selection' })).toBeVisible()
  await noSideways(page)
  await page.getByRole('banner').getByRole('button', { name: 'Ask the assistant' }).click()
  const input = page.getByRole('textbox', { name: 'Ask the assistant' })
  await expect(input).toBeVisible()
  await input.fill('Hello')
  await input.press('Enter')
  await expect(page.getByText('This is the end-to-end test model.')).toBeVisible()
  await noSideways(page)
})

test('UI-RESP-01 at 320 px: no page scrolls sideways; top-bar buttons are at least 44 px; the menu opens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await adult(page)
  for (const p of PAGES) {
    await page.goto(p)
    await expect(page.locator('h1')).toBeVisible()
    await settled(page)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(over, `${p} scrolls sideways by ${over}px`).toBeLessThanOrEqual(0)
  }
  await page.goto('/')
  await settled(page)
  await expect(page.getByRole('banner').getByRole('button', { name: 'Ask the assistant' })).toBeVisible() // shown once the server says it is configured
  const sizes = await page.locator('.topbar .icon-btn:visible').evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label'), e.getBoundingClientRect().width, e.getBoundingClientRect().height]))
  for (const [name, w, h] of sizes) expect(Math.min(w, h), `${name} is ${w}×${h}`).toBeGreaterThanOrEqual(44)
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(page.getByRole('complementary', { name: 'Main navigation' }).getByRole('link', { name: 'Overview' })).toBeVisible()
})
