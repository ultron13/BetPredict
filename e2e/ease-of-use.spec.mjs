// Iteration 171 (UX review of 2026-12-28): the answer is on the screen, and the focus stays put.
import { test, expect } from './test.mjs'
import { adult } from './helpers.mjs'

test('on a phone, Results shows won or lost and an opened match shows its picks without a sideways scroll (U7)', async ({ page }) => {
  await adult(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/results')
  const result = page.locator('.cards-table .rbadge, .cards-table [class*="badge"]').filter({ hasText: /^(Won|Lost)$/ }).first()
  await expect(result).toBeVisible()
  const box = await result.boundingBox()
  expect((box?.x ?? 999) + (box?.width ?? 0)).toBeLessThan(375)
  await page.goto('/predictions')
  await page.getByRole('button', { name: /: show all \d+ predictions$/ }).first().click()
  const slip = page.getByRole('button', { name: /^Add to accumulator/ }).first()
  await expect(slip).toBeVisible()
  const at = await slip.boundingBox()
  expect((at?.x ?? 999) + (at?.width ?? 0)).toBeLessThan(375)
})

test('on a phone, no table on Data sources or Performance runs off the side (iteration 172)', async ({ page }) => {
  await adult(page)
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 })
    for (const [path, table] of [['/sources', '.cards-table'], ['/analytics', '.bt-table']]) {
      await page.goto(path)
      await expect(page.locator(table).first()).toBeVisible()
      const wide = await page.evaluate(() => [...document.querySelectorAll('.table-scroll, .table-wrap')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.querySelector('table')?.className} ${el.scrollWidth} > ${el.clientWidth}`))
      expect(wide, `${path} at ${width}`).toEqual([])
    }
  }
  // Every figure of a card carries its column's name, as the header row is out of sight.
  const labels = await page.locator('.bt-table tbody tr').first().locator('td').evaluateAll((tds) => tds.map((td) => td.getAttribute('data-label')))
  expect(labels).toEqual(['Graded', 'Hit rate (95%)', 'Priced bets', 'Profit', 'Yield (95%)', 'Closing line'])
})

test('a wrong password puts the focus on the password, and signing up on the account button (U4)', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email').fill('nobody@example.com')
  await dialog.getByLabel('Password', { exact: true }).fill('not the password')
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.getByLabel('Password', { exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: 'Create an account' }).click()
  await dialog.getByLabel('Email').fill(`focus-${Date.now()}@example.com`)
  await dialog.getByLabel('Password', { exact: true }).fill('a long enough password')
  await dialog.getByRole('button', { name: 'Create account' }).click()
  const account = page.getByRole('button', { name: /^Account: focus-/ })
  await expect(account).toBeFocused()
  await account.press('Enter')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.locator('.account-signin')).toBeFocused()
})
