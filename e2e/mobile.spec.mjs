// TEST.md §5, E2E-07 and UI-RESP-01: phone widths (375 px project; 320 px set here).
import { test, expect } from '@playwright/test'
import { adult, pick } from './helpers.mjs'

const PAGES = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/sources', '/health', '/responsible-gambling']
// The app polls its health endpoint, so the network never goes idle: wait for loading states and fonts instead.
const settled = async (page) => {
  await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}
// B-36: measured against the layout viewport (clientWidth). With isMobile, Chrome widens
// window.innerWidth to fit content that overflows, so scrollWidth - innerWidth stayed 0.
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const noSideways = async (page) => expect(await overflow(page)).toBeLessThanOrEqual(0)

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
  // It loads every page: 22.8-28.7 s on a quiet machine, so the 30 s default failed under load (B-15).
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 320, height: 700 })
  await adult(page)
  for (const p of PAGES) {
    await page.goto(p)
    await expect(page.locator('h1')).toBeVisible()
    await settled(page)
    const over = await overflow(page)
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

test('E2E-12 at 375 px: accumulator sizes and tickets, Results and the stale notice fit the screen', async ({ page }) => {
  await adult(page)
  await page.goto('/accumulators')
  await expect(page.getByRole('group', { name: 'Accumulator size' }).getByRole('button', { name: '6 selections', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('group', { name: 'Tickets for 6 selections' }).getByRole('button', { name: 'Ticket 2' }).click()
  await expect(page.getByRole('article', { name: '6-selection accumulator, ticket 2' })).toBeVisible()
  await noSideways(page)
  await page.getByRole('group', { name: 'Accumulator size' }).getByRole('button', { name: '30 selections', exact: true }).click()
  await expect(page.getByText('Not enough selections for 30 legs', { exact: true })).toBeVisible()
  await noSideways(page)
  await page.goto(`/results?date=${new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}`)
  await expect(page.getByRole('row', { name: /Derby v Stoke/ })).toBeVisible()
  await noSideways(page)
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 86_400_000))
  await page.goto('/')
  await expect(page.getByText("Today's slate is not published yet.")).toBeVisible()
  await noSideways(page)
})

test('E2E-14 at 375 px: Performance keeps its rates and intervals inside the panels', async ({ page }) => {
  await adult(page)
  await page.goto('/analytics')
  await expect(page.getByRole('table', { name: 'Hit rate by provider' })).toBeVisible()
  const over = await page.evaluate(() => [...document.querySelectorAll('.panel')].flatMap((panel) => {
    const right = panel.getBoundingClientRect().right
    return [...panel.querySelectorAll('*')]
      .filter((el) => !el.closest('.table-scroll, .table-wrap, .sr-only') && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > right + 1)
      .map((el) => `${panel.querySelector('h2')?.textContent}: ${el.className || el.tagName}`)
  }))
  expect(over).toEqual([])
  await noSideways(page)
})

