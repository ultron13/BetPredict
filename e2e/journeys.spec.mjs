// TEST.md §5, E2E-01..06: the main journeys on desktop, against e2e/server.mjs.
import { readFile } from 'node:fs/promises'
import { test, expect } from './test.mjs'
import * as OTPAuth from 'otpauth'
import { axeViolations } from './axe.mjs'
import { adult, newAccount, openSignIn, register, signIn, signOut, pick } from './helpers.mjs'
import { ADMIN, HOME_ODDS } from './server.mjs'

const round2 = (n) => Math.round(n * 100) / 100

test('E2E-01 first visit: the 18+ gate, then the dashboard with real data and its freshness', async ({ page }) => {
  await page.goto('/')
  const gate = page.getByRole('dialog', { name: 'BetPredict is for adults only' })
  await expect(gate).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toHaveCount(0) // nothing behind the gate yet
  await gate.getByRole('button', { name: 'I am 18 or older' }).click()
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  const top = page.getByRole('banner')
  await expect(top.getByText('Live')).toBeVisible() // served by the API, not the static snapshot
  await expect(top.getByText(/Updated (just now|\d+ min ago)/)).toBeVisible()
  await expect(page.getByText('Arsenal').first()).toBeVisible() // a fixture from the server's slate
  // The answer is remembered: a reload goes straight to the dashboard.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'BetPredict is for adults only' })).toHaveCount(0)
})

test('E2E-02 predictions: filter by sport, expand a match, add a selection; the counter is 1', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  const slipLink = page.getByRole('link', { name: /^Accumulator builder, \d+ selections?$/ })
  await expect(slipLink).toHaveAccessibleName('Accumulator builder, 0 selections')
  await page.getByRole('tab', { name: /Basketball/ }).click()
  await expect(page.getByText('Celtics').first()).toBeVisible()
  await expect(page.getByText('Arsenal')).toHaveCount(0)
  await page.getByRole('tab', { name: /Football/ }).click()
  const row = page.locator('.match', { hasText: 'Arsenal' }).first()
  await row.getByRole('button', { name: /: show (all \d+ predictions|1 prediction)$/ }).click()
  await expect(row.getByRole('button', { name: /: hide details$/ })).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('button', { name: 'Add to accumulator: Arsenal v Chelsea, Match Result Arsenal to win' }).first().click()
  await expect(slipLink).toHaveAccessibleName('Accumulator builder, 1 selection')
})

// Iteration 150: the details are a file of their own, fetched once a list is on the page.
test('an opened match shows its details at once, and a failed download can be tried again', async ({ page, browser, baseURL }) => {
  await adult(page)
  const file = page.waitForResponse(/\/assets\/MatchDetails-/)
  await page.goto('/predictions')
  await (await file).finished()
  const open = (/** @type {import('@playwright/test').Page} */ p) => p.locator('.match', { hasText: 'Arsenal' }).first().getByRole('button', { name: /: show (all \d+ predictions|1 prediction)$/ }).click()
  await open(page)
  await expect(page.getByRole('table', { name: /^All predictions/ })).toBeVisible({ timeout: 1000 })

  const other = await browser.newPage({ baseURL })
  await adult(other)
  await other.route(/\/assets\/MatchDetails-/, (r) => r.abort())
  await other.goto('/predictions')
  await open(other)
  const again = other.getByRole('button', { name: 'Could not load this. Try again' })
  await expect(again).toBeVisible()
  await other.unroute(/\/assets\/MatchDetails-/)
  await again.click()
  await expect(other.getByRole('table', { name: /^All predictions/ })).toBeVisible()
  await other.close()
})

// Iteration 213: a visitor's own bets are for those who have some. (The odds and grading themselves, slip-*.js, still
// come for everybody once the page is drawn: "Open in builder" gets them ready.)
test('the Overview loads the part for your bets only when you have some', async ({ page }) => {
  const asked = /** @type {string[]} */ ([])
  page.on('request', (r) => { if (/\/assets\/YourBets-/.test(r.url())) asked.push(r.url()) })
  await adult(page)
  await page.goto('/')
  const bets = page.getByRole('region', { name: 'Your bets' })
  await expect(bets.getByText('No tracked bets')).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(asked).toEqual([])
  const leg = { date: '2026-12-01', sport: 'football', matchId: 'x', home: 'Roma', away: 'Lazio', market: 'Match Result', pick: 'Roma to win', odds: 2 }
  await page.evaluate((l) => window.localStorage.setItem('betpredict.saved.v1', JSON.stringify([{ id: 'a', name: 'Mine', legs: [l], stake: 10, currency: 'R', savedAt: '2026-12-01T09:00:00Z', placedAt: '2026-12-01T09:00:00Z' }])), leg)
  await page.reload()
  await expect(bets.getByText('No tracked bet has settled yet.')).toBeVisible()
  expect(asked.length).toBeGreaterThan(0)
})

test('E2E-M13 model provenance and frequency framing (M-35): where model numbers come from, as x in 10; Sources credits the data', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  const row = page.locator('.match', { hasText: 'Arsenal' }).first()
  await row.getByRole('button', { name: /: show (all \d+ predictions|1 prediction)$/ }).click()
  await expect(row.getByText(/Dixon–Coles model fitted to Premier League results up to/)).toBeVisible()
  await expect(row.getByText(/beat the closing market in a 2025\/26 backtest \(380 matches\): the error of its chances, measured by log-loss, was 1\.2% smaller/)).toBeVisible()
  await expect(row.getByRole('link', { name: 'football-data.co.uk' })).toHaveAttribute('href', 'https://www.football-data.co.uk')
  // M-35: the model's probabilities as "x in 10", ten marks and a sentence whose counts add up to 10.
  const freq = row.getByText(/^Out of 10 matches like this: Arsenal win \d+, draw \d+, Chelsea win \d+\.$/)
  await expect(freq).toBeVisible()
  const [h, d, a] = (await freq.textContent()).match(/\d+/g).slice(1).map(Number)
  expect(h + d + a).toBe(10)
  await expect(row.locator('.freq-mark')).toHaveCount(10)
  // A match outside the fixture model's teams carries no provenance.
  const other = page.locator('.match', { hasText: 'Brighton' }).first()
  await other.getByRole('button', { name: /: show (all \d+ predictions|1 prediction)$/ }).click()
  await expect(other.getByText(/Dixon–Coles model fitted/)).toHaveCount(0)
  await page.goto('/sources')
  await expect(page.getByRole('heading', { name: 'Model data' })).toBeVisible()
  // S-2: each provider's record, from the same graded picks as Performance.
  await expect(page.getByRole('row', { name: /^SportsMole/ })).toContainText(/\d+ of \d+\s*Small sample/)
  await expect(page.getByRole('link', { name: /football-data\.co\.uk/ })).toHaveAttribute('href', 'https://www.football-data.co.uk')
})

test('E2E-03 builder: three legs, stake 100, odds and return as computed by hand; saved and listed', async ({ page }) => {
  await adult(page)
  await page.goto('/builder')
  await pick(page, 'Arsenal', 'Chelsea', 'Match Result', 'Arsenal to win')
  await pick(page, 'Brighton', 'Everton', 'Match Result', 'Brighton to win')
  await pick(page, 'Fulham', 'Burnley', 'Match Result', 'Fulham to win')
  const stake = page.getByLabel('Stake')
  await stake.fill('100')
  await stake.press('Enter')
  const odds = HOME_ODDS[0] * HOME_ODDS[1] * HOME_ODDS[2] // 1.5 × 1.6 × 1.7 = 4.08
  const figures = page.locator('dl', { has: page.getByText('Combined odds') })
  await expect(figures.locator('div', { hasText: 'Combined odds' }).locator('dd')).toHaveText(round2(odds).toFixed(2))
  await expect(figures.locator('div', { hasText: 'Potential return' }).locator('dd')).toContainText(round2(100 * odds).toFixed(2))
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const saved = page.getByRole('table', { name: /Saved accumulators/ })
  await expect(saved.getByRole('row')).toHaveCount(2) // header + the new one
  await expect(saved).toContainText('3-selection accumulator')
  await expect(saved).toContainText(`100.00 → ${round2(100 * odds).toFixed(2)}`)
})

test('E2E-04 register, import the local slip, sign out and back in: the accumulator is kept', async ({ page }) => {
  await adult(page)
  await page.goto('/builder')
  await pick(page, 'Leeds', 'Wolves', 'Match Result', 'Leeds to win')
  await page.getByRole('button', { name: 'Save', exact: true }).click() // saved in this browser
  const acct = newAccount()
  await register(page, acct)
  const offer = page.getByRole('region', { name: 'Import from this browser' })
  await expect(offer).toContainText('This browser has 1 saved accumulator')
  await offer.getByRole('button', { name: 'Import' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Imported 1 accumulator' })).toBeVisible()
  await signOut(page, acct.email)
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k !== 'bp.age18') localStorage.removeItem(k) }) // a "new device"
  await page.reload()
  await signIn(page, acct)
  // Kept in the account: the same one-leg accumulator at Leeds's price (1.80), on a browser with no local copy.
  const saved = page.getByRole('table', { name: /Saved accumulators/ })
  await expect(saved).toContainText('1-selection accumulator')
  await expect(saved).toContainText(HOME_ODDS[3].toFixed(2))
})

test('E2E-05 assistant: "build a 3-leg accumulator" shows a card; Open builder has the same legs', async ({ page }) => {
  await adult(page)
  await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: 'Ask the assistant' }).click()
  const input = page.getByRole('textbox', { name: 'Ask the assistant' })
  await input.fill('Please build a 3-leg accumulator')
  await input.press('Enter')
  const card = page.getByRole('region', { name: 'Accumulator from the assistant' })
  await expect(card).toContainText('3-selection accumulator')
  // Each leg names its match "Home v Away"; the builder must hold the same three matches.
  const legs = (await card.locator('.chat-slip-legs li').allInnerTexts()).map((t) => /([A-Z][\w ]*? v [A-Z][\w]*)/.exec(t)?.[1])
  expect(legs).toHaveLength(3)
  expect(legs.every(Boolean)).toBe(true)
  await card.getByRole('button', { name: 'Open builder' }).click()
  await expect(page).toHaveURL(/\/builder$/)
  await expect(page.getByRole('link', { name: 'Accumulator builder, 3 selections' })).toBeVisible()
  const slip = page.locator('.slip')
  for (const m of legs) await expect(slip).toContainText(m)
})

test('E2E-06 admin: toggles a source and sees fetch runs; a normal user is refused', async ({ page, request }) => {
  await adult(page)
  await page.goto('/admin')
  await expect(page.getByText('Administrators only')).toBeVisible()
  await signIn(page, ADMIN)
  const sources = page.getByRole('region', { name: 'Sources' })
  await sources.getByRole('button', { name: 'Turn off SportsMole' }).click()
  await expect(sources.getByRole('button', { name: 'Turn on SportsMole' })).toHaveAttribute('aria-pressed', 'false')
  await sources.getByRole('button', { name: 'Turn on SportsMole' }).click() // leave it as found
  await expect(sources.getByRole('button', { name: 'Turn off SportsMole' })).toHaveAttribute('aria-pressed', 'true')
  const runs = page.getByRole('region', { name: 'Fetch runs' })
  await expect(runs.getByRole('cell', { name: 'fetch', exact: true })).toBeVisible() // the server's seeded run
  await expect(runs).toContainText('ok')
  // M-34: the pipeline objectives in Data quality, and the same in /api/health. The e2e slate was
  // built just now (met); the seeded run is a fetch, not a settle (unknown); no model file in
  // the e2e server (off).
  const quality = page.getByRole('region', { name: 'Data quality' })
  await expect(quality.getByLabel(/^Pipeline objectives: /)).toBeVisible()
  await expect(quality.getByText(/^Met · \d+ min$/)).toBeVisible()
  const health = await (await request.get('/api/health')).json()
  expect(health.slo.objectives.slate.status).toBe('ok')
  // A normal user: the page says so and the API answers 403.
  await signOut(page, ADMIN.email)
  const user = newAccount()
  await register(page, user)
  await expect(page.getByText('Administrators only')).toBeVisible()
  const cookies = await page.context().cookies()
  const res = await request.get('/api/admin/users', { headers: { Cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') } })
  expect(res.status()).toBe(403)
})

test('E2E-07 two-step sign-in: set up, sign in with a code and with a recovery code, turn off', async ({ page }) => {
  // Five sign-in flows in one journey (the recovery codes carry over), about 10 s alone; under a
  // loaded machine it reached its last step at 29.9 s of the default 30 s. No assertion is relaxed.
  test.setTimeout(60_000)
  await adult(page)
  await page.goto('/')
  const user = newAccount()
  await register(page, user)
  const openSettings = async () => {
    await page.getByRole('button', { name: `Account: ${user.email}` }).click()
    await page.getByRole('button', { name: 'Account settings' }).click()
    return page.getByRole('dialog', { name: 'Account settings' }).getByRole('region', { name: 'Two-step sign-in' })
  }
  let s = await openSettings()
  await s.getByLabel('Password to set up').fill(user.password)
  await s.getByRole('button', { name: 'Set up two-step sign-in' }).click()
  const secret = (await s.locator('.mfa-secret').textContent()).replace(/\s/g, '')
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: 'SHA1' })
  await s.getByLabel('Code from the app').fill(totp.generate())
  await s.getByRole('button', { name: 'Turn on' }).click()
  // allTextContents does not wait: read the codes once all eight are shown (flaked on CI 2026-12-13).
  const items = s.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem')
  await expect(items).toHaveCount(8)
  const codes = await items.allTextContents()
  expect(codes).toHaveLength(8)
  await s.getByRole('button', { name: 'I have saved these codes' }).click()
  await expect(s.getByText('On', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await signOut(page, user.email)

  // Sign in: password, then a code. The setup used the current 30 s step, and each step works
  // once, so use the next step's code (one step of drift is accepted).
  let dlg = await openSignIn(page)
  await dlg.getByLabel('Email').fill(user.email)
  await dlg.getByLabel('Password').fill(user.password)
  await dlg.getByRole('button', { name: 'Sign in', exact: true }).first().click()
  await expect(dlg.getByLabel('Authentication code')).toBeFocused() // B-43: after a mouse submit too
  await dlg.getByLabel('Authentication code').fill(totp.generate({ timestamp: Date.now() + 30_000 }))
  await dlg.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('button', { name: `Account: ${user.email}` })).toBeVisible()
  await signOut(page, user.email)

  // Sign in with a recovery code; a spent one is refused afterwards.
  dlg = await openSignIn(page)
  await dlg.getByLabel('Email').fill(user.email)
  await dlg.getByLabel('Password').fill(user.password)
  await dlg.getByRole('button', { name: 'Sign in', exact: true }).first().click()
  await dlg.getByLabel('Authentication code').fill(codes[0])
  await dlg.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('button', { name: `Account: ${user.email}` })).toBeVisible()

  // Turn it off with the password and another recovery code; sign-in is one step again.
  s = await openSettings()
  await s.getByLabel('Password to turn off').fill(user.password)
  await s.getByLabel('Code or recovery code').fill(codes[0])
  await s.getByRole('button', { name: 'Turn off two-step sign-in' }).click()
  await expect(s.getByRole('alert')).toContainText('not valid') // spent
  await s.getByLabel('Code or recovery code').fill(codes[1])
  await s.getByRole('button', { name: 'Turn off two-step sign-in' }).click()
  await expect(s.getByText('Off', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await signOut(page, user.email)
  await signIn(page, user)
})

test('account: change the email address, then sign in with the new one', async ({ page }) => {
  const user = newAccount()
  const email = `new-${user.email}`
  await adult(page)
  await page.goto('/')
  await register(page, user)
  await page.getByRole('button', { name: `Account: ${user.email}` }).click()
  await page.getByRole('button', { name: 'Account settings' }).click()
  const form = page.getByRole('form', { name: 'Change email address' })
  await form.getByLabel('New email address').fill(email)
  await form.getByLabel('Password to change email').fill(user.password)
  await form.getByRole('button', { name: 'Change email address' }).click()
  await expect(form.getByRole('status')).toContainText(`sign in with ${email}`)
  expect(await axeViolations(page)).toEqual([])
  await page.keyboard.press('Escape')
  await signOut(page, email)
  await signIn(page, { ...user, email })
})

// UX review O-3 (2026-12-22): the Overview opened with six counters and no pick.
test('account: "Download my data" saves a JSON file about this account, without its secrets', async ({ page }) => {
  const user = newAccount()
  await adult(page)
  await page.goto('/')
  await register(page, user)
  await page.getByRole('button', { name: `Account: ${user.email}` }).click()
  await page.getByRole('button', { name: 'Account settings' }).click()
  const form = page.getByRole('form', { name: 'Download my data' })
  await form.getByLabel('Password to download').fill(user.password)
  const [file] = await Promise.all([page.waitForEvent('download'), form.getByRole('button', { name: 'Download my data' }).click()])
  expect(file.suggestedFilename()).toMatch(/^betpredict-my-data-.*\.json$/)
  const text = await readFile(await file.path(), 'utf8')
  expect(JSON.parse(text)).toMatchObject({ account: { email: user.email }, accumulators: [], conversations: [] })
  expect(text).not.toContain('scrypt')
  await expect(form.getByRole('status')).toHaveText('Your data has been downloaded.')
})

test("Overview: today's top picks come first, and each opens its match on Predictions", async ({ page }) => {
  await adult(page)
  // Every game starts in two hours, so the test does not depend on the time of day it runs.
  await page.route(/\/api\/slate\?/, async (route) => {
    const res = await route.fetch()
    const slate = await res.json()
    const kickoffUtc = new Date(Date.now() + 2 * 3_600_000).toISOString()
    for (const s of slate.sports) for (const m of s.matches) if (!m.result) m.kickoffUtc = kickoffUtc
    await route.fulfill({ response: res, json: slate })
  })
  await page.goto('/')
  const panel = page.getByRole('region', { name: "Today's top picks" })
  const rows = panel.getByRole('listitem')
  await expect(rows.first()).toBeVisible()
  expect(await rows.count()).toBeLessThanOrEqual(5)
  const tiles = page.locator('dl.figures')
  await expect(tiles).toBeHidden()
  await page.getByText('show all figures').click()
  await expect(tiles).toBeVisible()
  const link = rows.first().getByRole('link')
  const name = (await link.textContent()) ?? ''
  await link.click()
  await expect(page).toHaveURL(/\/predictions\?/)
  await expect(page.getByRole('main').getByText(name.split(' v ')[0]).first()).toBeVisible()
})
