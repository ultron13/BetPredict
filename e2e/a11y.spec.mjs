// Automated accessibility checks (axe-core, WCAG 2.0/2.1/2.2 A and AA plus best practice)
// on every page and in the states a user opens: match details, the command palette, the
// sign-in dialog, the phone menu, the builder with picks. Added after live scans on
// 2026-12-14 found six violations that no other test caught (PRs #164, #165).
import { test, expect } from './test.mjs'
import { axeViolations } from './axe.mjs'
import { adult, openSignIn, pick } from './helpers.mjs'
import { obscuredFocus } from './focus-obscured.mjs'

const PAGES = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/calls', '/how-we-grade', '/numbers', '/sources', '/source-record?source=sm', '/health', '/responsible-gambling']

const settled = async (page) => {
  await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}

// The theme is the app's own setting (useTheme, localStorage), not the system preference:
// emulating prefers-color-scheme scanned the dark theme twice and missed two light-theme
// contrast failures (2026-12-14).
for (const theme of ['dark', 'light']) {
  test.describe(`axe, ${theme} theme`, () => {
    for (const path of PAGES) {
      test(`${path} has no accessibility violations`, async ({ page }) => {
        await adult(page)
        await page.addInitScript((t) => { window.localStorage.setItem('betpredict.theme', t) }, theme)
        await page.goto(path)
        await settled(page)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        expect(await axeViolations(page)).toEqual([])
      })
    }
  })
}

test('the first-visit 18+ gate has no accessibility violations', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
})

for (const theme of ['dark', 'light']) test(`opened states have no accessibility violations, ${theme} theme: match details, palette, sign-in, builder picks`, async ({ page }) => {
  await adult(page)
  await page.addInitScript((t) => { window.localStorage.setItem('betpredict.theme', t) }, theme)
  await page.goto('/predictions')
  await settled(page)
  // Several matches open at once (landmark names must stay distinct).
  const show = page.getByRole('button', { name: /: show (all \d+ predictions|1 prediction|match details)$/ })
  for (let i = 0; i < 2; i++) await show.first().click()
  await expect(page.getByRole('region', { name: /^Match statistics: / })).toHaveCount(2)
  expect(await axeViolations(page), 'two matches open').toEqual([])

  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await axeViolations(page), 'command palette').toEqual([])
  await page.keyboard.press('Escape')

  const dlg = await openSignIn(page)
  await expect(dlg).toBeVisible()
  expect(await axeViolations(page), 'sign-in dialog').toEqual([])
  await page.keyboard.press('Escape')

  await page.goto('/builder')
  await pick(page, 'Arsenal', 'Chelsea', 'Match Result', 'Arsenal to win')
  expect(await axeViolations(page), 'builder with a pick').toEqual([])
})

test('closing a dialog or the assistant with Escape returns focus to the button that opened it', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  await settled(page)
  const banner = page.getByRole('banner')
  for (const name of ['Sign in', 'Ask the assistant', /^Search pages/]) {
    const opener = banner.getByRole('button', { name }).first()
    await opener.focus()
    await page.keyboard.press('Enter')
    // Focus moved into what opened (the assistant's button is renamed while it is open).
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toMatch(/^(INPUT|TEXTAREA)$/)
    await page.keyboard.press('Escape')
    await expect(opener, String(name)).toBeFocused()
  }
})

// Found live 2026-12-14: Shift+Tab back up a long page left focus behind the sticky top bar.
test('a control reached with Tab or Shift+Tab is never hidden behind the sticky top bar (WCAG 2.4.11)', async ({ page }) => {
  await adult(page)
  for (const path of ['/predictions', '/builder', '/tracker']) {
    await page.goto(path)
    await settled(page)
    await page.locator('#main').focus()
    expect(await obscuredFocus(page, { key: 'Tab', presses: 50, within: '#main' }), `${path}, Tab`).toEqual([])
    expect(await obscuredFocus(page, { key: 'Shift+Tab', presses: 50, within: '#main' }), `${path}, Shift+Tab`).toEqual([])
  }
})
