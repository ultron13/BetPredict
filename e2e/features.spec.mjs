// I-07 (PROMPT_IMPROVE.md): journeys for the features added since B17: the accumulator size
// picker and ticket switcher, Results with settled matches, the stale-slate notice and the
// admin Refresh panel. Mobile (375 px) versions are in mobile.spec.mjs.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect } from './test.mjs'
import { axeViolations } from './axe.mjs'
import { AxeBuilder } from '@axe-core/playwright'
import { LEGAL_PATHS, LEGAL_PUBLISHED } from '../shared/pages.mjs'
import { E2E_NOW } from './now.mjs'
import { adult, newAccount, register, signIn } from './helpers.mjs'
import { ADMIN, SETTLED, YESTERDAY, TODAY } from './server.mjs'

const SIZES = [2, 4, 5, 6, 8, 10, 13, 16, 20, 25, 30]

test('E2E-08 accumulators: sizes 2 to 30 with 6 by default; tickets switch; a size without enough selections says so', async ({ page }) => {
  await adult(page)
  await page.goto('/accumulators')
  const sizes = page.getByRole('group', { name: 'Accumulator size' })
  await expect(sizes.getByRole('button')).toHaveText(SIZES.map((s) => new RegExp(`^${s} (1 in |—)`)))
  await expect(sizes.getByRole('button', { name: /^6 selections/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { level: 2, name: /^6-selection accumulator · No\. 1$/ })).toBeVisible()

  // Six tickets for 6 selections; ticket 3 is a different ticket of the same size.
  const tickets = page.getByRole('group', { name: 'Accumulators for 6 selections' })
  await expect(tickets.getByRole('button')).toHaveCount(6)
  const legsOf = async () => page.getByRole('table', { name: /Selections in the 6-selection accumulator/ }).getByRole('row').allTextContents()
  const first = await legsOf()
  await tickets.getByRole('button', { name: 'Accumulator 3' }).click()
  await expect(page).toHaveURL(/[?&]ticket=3/)
  await expect(tickets.getByRole('button', { name: 'Accumulator 3' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('article', { name: '6-selection accumulator, number 3' })).toBeVisible()
  expect(await legsOf()).not.toEqual(first)

  // Another size starts again at ticket 1.
  await sizes.getByRole('button', { name: /^4 selections/ }).click()
  await expect(page).toHaveURL(/[?&]size=4/)
  await expect(page).not.toHaveURL(/ticket=/)
  await expect(page.getByRole('article', { name: '4-selection accumulator, number 1' })).toBeVisible()
  await expect(page.getByRole('table', { name: /Selections in the 4-selection accumulator/ }).locator('tbody tr')).toHaveCount(4)

  // 30 selections: the slate has 7 matches, so no ticket, and the page says why.
  await sizes.getByRole('button', { name: /^30 selections/ }).click()
  await expect(page.getByText('Not enough matches for 30 selections', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: /Accumulators for 30 selections/ })).toHaveCount(0)

  // A shared link opens the same ticket.
  await page.goto('/accumulators?size=5&ticket=2')
  await expect(page.getByRole('article', { name: '5-selection accumulator, number 2' })).toBeVisible()
})

test('E2E-09 Results: yesterday\'s settled matches with score, graded pick and result; the day\'s record counts them', async ({ page }) => {
  await adult(page)
  await page.goto('/results')
  // Today has nothing settled yet, so the page opens on yesterday (R-1).
  const rows = page.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Graded pick' }) }).locator('tbody tr')
  await expect(rows).toHaveCount(SETTLED.length) // the pending match is not listed
  for (const r of SETTLED) {
    const row = page.getByRole('row', { name: new RegExp(`${r.home} v ${r.away}`) })
    await expect(row).toContainText(r.pick)
    await expect(row).toContainText(r.score)
    await expect(row).toContainText(new RegExp(r.status, 'i'))
  }
  const figures = page.locator('.figures--inline')
  await expect(figures).toContainText(/Won\s*1/)
  await expect(figures).toContainText(/Lost\s*1/)
  await expect(figures).toContainText(/Void\s*1/)
  await expect(figures).toContainText(/Pending\s*1/)
  // Today is one step on, and says so.
  await page.getByRole('navigation', { name: 'Past days' }).getByRole('button', { name: 'Next day' }).click()
  await expect(page.getByText('No settled matches for this day', { exact: true })).toBeVisible()
})

test('E2E-10 stale slate: with the browser clock two days ahead, the notice says the newest slate is old', async ({ page }) => {
  await adult(page)
  await page.goto('/')
  await expect(page.getByText("Today's matches are not published yet.")).toHaveCount(0)
  await page.clock.setFixedTime(new Date(E2E_NOW.getTime() + 2 * 86_400_000))
  await page.goto('/')
  const notice = page.getByRole('status').filter({ hasText: "Today's matches are not published yet." })
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('2 days ago')
  await expect(notice.getByRole('button', { name: 'Check again' })).toBeVisible()
  // A day picked from the history is old on purpose: no notice.
  await page.goto(`/predictions?date=${YESTERDAY}`)
  await expect(page.getByText("Today's matches are not published yet.")).toHaveCount(0)
})

test('E2E-11 admin Refresh: a run starts, the button waits, and the panel reports it finished', async ({ page }) => {
  await adult(page)
  await page.goto('/admin')
  await signIn(page, ADMIN)
  const panel = page.getByRole('region', { name: 'Refresh' })
  await expect(panel).toContainText(/No manual refresh since the server started|Last manual run finished/)
  const button = panel.getByRole('button', { name: 'Refresh now' })
  await button.click()
  await expect(panel).toContainText('Refresh started.')
  await expect(panel).toContainText(/Running since|Last manual run finished/)
  // The panel checks every 5 s while a run is going; the stand-in run takes about 1 s.
  await expect(panel).toContainText('Last manual run finished at', { timeout: 15_000 })
  await expect(button).toBeEnabled()
})

/** Elements inside a panel that reach past its right edge (scroll boxes excepted). */
export const panelOverflow = (page) => page.evaluate(() => [...document.querySelectorAll('.panel')].flatMap((panel) => {
  const right = panel.getBoundingClientRect().right
  return [...panel.querySelectorAll('*')]
    .filter((el) => !el.closest('.table-scroll, .table-wrap, .sr-only') && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > right + 1)
    .map((el) => `${panel.querySelector('h2')?.textContent}: ${el.className || el.tagName} +${Math.round(el.getBoundingClientRect().right - right)}px`)
}))

test('E2E-13 Performance: hit rates with their intervals stay inside their panels', async ({ page }) => {
  await adult(page)
  await page.goto('/analytics')
  const byProvider = page.getByRole('table', { name: 'Hit rate by source' })
  await expect(byProvider).toBeVisible()
  await expect(byProvider).toContainText(/n = \d+/)
  await expect(byProvider).toContainText(/\d+–\d+%/) // the 95% interval next to the rate
  expect(await panelOverflow(page)).toEqual([])
})

test('S-12 pages and the API send Permissions-Policy', async ({ page, request }) => {
  const doc = await page.goto('/')
  expect(doc.headers()['permissions-policy']).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  expect((await request.get('/api/health')).headers()['permissions-policy']).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  // The browser applies it: geolocation is refused without a prompt.
  expect(await page.evaluate(() => /** @type {Document & { featurePolicy?: { allowsFeature?: (f: string) => boolean } }} */ (document).featurePolicy?.allowsFeature?.('geolocation') ?? 'unsupported')).toBe(false)
})

test('S-14 the next days load without their tickets; the day switch still has their counts', async ({ page }) => {
  await adult(page)
  const slateCalls = []
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname === '/api/slate') slateCalls.push(u.search) })
  await page.goto('/accumulators')
  const tomorrow = page.getByRole('group', { name: 'Day' }).getByRole('button', { name: /^Tomorrow/ })
  await expect(tomorrow).toHaveAttribute('title', /^\d+ matches, \d+ provisional accumulators$/)
  const ahead = slateCalls.filter((q) => q.includes('date='))
  expect(ahead.length).toBeGreaterThanOrEqual(1)
  for (const q of ahead) expect(q).toMatch(/&tickets=count$/)
  expect(slateCalls).toContain('?legs=packed&mixed=apart') // today's slate is whole: this page shows its tickets
})

// Iteration 128: finished games leave today's list; once all are over the page links to that day's results.
test('when every match of today is finished, Predictions links to today\'s results', async ({ page }) => {
  await adult(page)
  await page.route(/\/api\/slate\?legs=packed&mixed=apart/, async (route) => {
    const slate = await (await route.fetch()).json()
    for (const s of slate.sports) for (const m of s.matches) m.result = { status: 'void', score: '1-0' }
    await route.fulfill({ json: slate })
  })
  await page.goto('/predictions')
  await expect(page.getByRole('heading', { name: 'Today\'s matches are all finished' })).toBeVisible()
  await page.getByRole('button', { name: 'See today\'s results' }).click()
  await expect(page).toHaveURL(/\/results\?date=\d{4}-\d{2}-\d{2}$/)
})

// 2026-12-14: /api/slate started only once the app's script had run (1.5 s on a throttled
// phone). public/preload-slate.js starts it with the HTML, for undated URLs only.
test('today\'s slate is requested once, early, and reused by the app; a dated link preloads nothing', async ({ page }) => {
  await adult(page)
  const warnings = []
  page.on('console', (m) => { if (/preload/i.test(m.text())) warnings.push(m.text()) })
  const undated = []
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/slate' && !new URL(r.url()).searchParams.has('date')) undated.push(r) })
  await page.goto('/predictions')
  await expect(page.locator('.match').first()).toBeVisible()
  await page.waitForTimeout(3500) // Chrome warns about an unused preload a few seconds after load
  expect(undated).toHaveLength(1) // the preload, reused by the app's fetch
  expect(await page.evaluate(() => /** @type {HTMLLinkElement | null} */ (document.querySelector('link[rel="preload"][href="/api/slate?legs=packed&mixed=apart"]'))?.as)).toBe('fetch')

  undated.length = 0
  await page.goto(`/results?date=${YESTERDAY}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(3500)
  expect(undated).toHaveLength(0)
  expect(await page.locator('link[rel="preload"][href="/api/slate?legs=packed&mixed=apart"]').count()).toBe(0)
  expect(warnings).toEqual([])
})

// Iteration 184: the theme is set before anything is drawn, so a light device sees no dark flash. The other
// scripts are held back here, as on a slow phone.
test('a light device gets the light theme before the other scripts arrive', async ({ browser }) => {
  const page = await (await browser.newContext({ colorScheme: 'light' })).newPage()
  /** @type {() => void} */
  let release = () => {}
  const held = new Promise((r) => { release = () => r(undefined) })
  await page.route(/\/preload-slate\.js|\/assets\/.*\.js/, async (r) => { await held; await r.continue() })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('#root')).toBeEmpty()
  release()
  await expect(page.locator('#root')).not.toBeEmpty()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.context().close()
})

// Iteration 149: on a return visit the app's script comes from the browser's cache and runs before
// preload-slate.js, which is asked for again; the day's matches were then downloaded twice.
test('the day is requested once when the app starts before the preload script', async ({ page }) => {
  await adult(page)
  /** @type {string[]} */
  const asked = []
  page.on('request', (r) => { if (/\/api\/(?:slate\?legs|dates)/.test(r.url())) asked.push(new URL(r.url()).pathname) })
  for (const [path, first] of [['/predictions', '/api/slate'], ['/results', '/api/dates']]) {
    asked.length = 0
    let ran = false
    await page.route('**/preload-slate.js', async (r) => {
      await expect.poll(() => asked).toContain(first)
      await r.continue()
      ran = true
    })
    await page.goto(path)
    await expect.poll(() => ran).toBe(true)
    await page.waitForTimeout(1000)
    expect(asked.filter((p) => p === first), path).toHaveLength(1)
    await page.unroute('**/preload-slate.js')
  }
})

// Iteration 149: the matches showed until the account check answered, a break or not.
test('during a break no match is shown while the account check is slow', async ({ page }) => {
  await adult(page)
  await page.addInitScript((until) => {
    window.localStorage.setItem('betpredict.break', until)
    new MutationObserver(() => { if (document.querySelector('.match')) document.documentElement.dataset.sawMatch = 'yes' }).observe(document, { subtree: true, childList: true })
  }, new Date(Date.now() + 7 * 86_400_000).toISOString())
  await page.route('**/api/auth/session', async (r) => { await new Promise((done) => { setTimeout(done, 1500) }); await r.abort() })
  const slate = page.waitForResponse(/\/api\/slate\?legs/)
  await page.goto('/predictions')
  await slate
  await expect(page.getByRole('main')).toContainText(/break/i)
  await page.waitForTimeout(2000)
  await expect(page.locator('html')).not.toHaveAttribute('data-saw-match', 'yes')
})

// Iteration 190 (U3): search listed matches from the saved copy, fetched because the refusal was taken for an outage.
test('a tab open when a break begins elsewhere closes at its next refresh, and search lists no match', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  await expect(page.getByRole('button', { name: /^Celtics v Knicks:/ })).toBeVisible()
  const until = new Date(Date.now() + 7 * 86_400_000).toISOString()
  await page.route('**/api/auth/session', (r) => r.fulfill({ json: { user: null, breakUntil: until } }))
  await page.route(/\/api\/(slate|dates|stats)/, (r) => r.fulfill({ status: 403, json: { error: 'self_excluded', until } }))
  const saved = []
  page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/data/')) saved.push(r.url()) })
  await page.getByRole('button', { name: 'Refresh data' }).click()
  await expect(page.getByRole('heading', { name: 'You are taking a break' })).toBeVisible()
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Command palette' })
  await expect(dialog.getByText(/^You are taking a break until/)).toBeVisible()
  await expect(dialog.getByRole('option')).toHaveCount(2) // the support page and the theme
  await dialog.getByRole('combobox').fill('celt')
  await expect(dialog.getByRole('option')).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(saved).toEqual([])
})

// Live 2026-12-14: unknown paths were the app with status 200 (a soft 404).
test('an unknown address is a real 404 that still shows the app\'s Not found page', async ({ page }) => {
  await adult(page)
  const res = await page.goto('/no-such-page')
  expect(res.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1, name: 'Not found' })).toBeVisible()
  await expect(page).toHaveTitle(/Not found/)
  expect((await page.goto('/results')).status()).toBe(200)
})

// Live 2026-12-14: at 21:30 on 13 Dec in Honolulu (09:30 on the 14th in Johannesburg) the day
// switch said "Today Sun 13 Dec" over 14 Dec's slate, and offered the 14th again as "Tomorrow".
test.describe('a viewer far behind Johannesburg', () => {
  // UTC-10 and UTC-11: whatever the hour, one of them is on another date than Johannesburg.
  for (const timezoneId of ['Pacific/Honolulu', 'Pacific/Pago_Pago']) {
    test(`${timezoneId}: "Today" is the slates' day, and "Tomorrow" the day after`, async ({ browser }) => {
      const ctx = await browser.newContext({ timezoneId })
      const page = await ctx.newPage()
      await page.clock.setFixedTime(E2E_NOW) // a context of its own is not pinned by ./test.mjs
      await adult(page)
      await page.goto('/predictions')
      const sw = page.getByRole('navigation', { name: 'Days', exact: true })
      const [y, m, d] = TODAY.split('-').map(Number)
      const day = (n) => new Date(Date.UTC(y, m - 1, d + n, 12)).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
      await expect(sw.getByRole('button', { name: /^Today/ })).toHaveAccessibleName(new RegExp(day(0)))
      await expect(sw.getByRole('button', { name: /^Tomorrow/ })).toHaveAccessibleName(new RegExp(day(1)))
      await ctx.close()
    })
  }
})

test('in Tokyo the Builder lists a 19:45 UTC kick-off at 04:45 the next day, not at the UTC clock', async ({ browser }) => {
  // Live 2026-12-14: the picker showed Juventus v Monza at "19:45" (UTC) in every zone.
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' })
  const page = await ctx.newPage()
  // Midday on the test day: run after 19:45 UTC the game had kicked off, and the picker
  // rightly no longer lists started games (failed in CI at 19:46 UTC, PR #221).
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00.000Z`))
  let teams = null
  await page.route(/\/api\/slate(\?|$)/, async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    const m = body.sports?.find((s) => s.key === 'football')?.matches?.find((x) => !x.result)
    if (m && (!body.slateDate || body.slateDate === TODAY)) {
      Object.assign(m, { kickoff: '19:45', kickoffUtc: `${TODAY}T19:45:00.000Z` })
      teams = `${m.home} v ${m.away}`
    }
    await route.fulfill({ response: res, json: body })
  })
  await adult(page)
  await page.goto('/builder')
  await expect.poll(() => teams).not.toBeNull()
  const [y, mo, d] = TODAY.split('-').map(Number)
  const next = new Date(Date.UTC(y, mo - 1, d + 1, 12)).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
  await page.getByRole('searchbox').first().fill(String(teams).split(' v ')[0])
  await expect(page.locator('.pick-teams').filter({ hasText: teams }).first()).toHaveText(new RegExp(`${teams} ${next} 04:45$`))
  await ctx.close()
})

test('a link to a date the app does not hold says so, not that the service is down', async ({ page }) => {
  // Live 2026-12-14: /predictions?date=2026-11-01 read "Neither the live API nor the static
  // snapshot responded (4 attempts)".
  await adult(page)
  await page.goto('/predictions?date=2025-01-01')
  await expect(page.getByRole('heading', { name: 'No predictions for Wednesday, 1 January 2025' })).toBeVisible()
  await expect(page.getByText(/keeps each day's predictions for 31 days/)).toBeVisible()
  await expect(page.getByText(/static snapshot responded/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Go to today' }).click()
  await expect(page).toHaveURL(/\/predictions$/)
  await expect(page.getByRole('heading', { name: /No predictions for/ })).toHaveCount(0)
  await page.goto('/predictions?date=2026-13-45')
  await expect(page.getByRole('heading', { name: 'That address has no valid date' })).toBeVisible()
})

// UX review B-3 (2026-12-22): with four legs the combined odds, stake and Save were below the
// fold of the slip's own scroll area, so adding a leg showed no change.
test('Builder: with six legs the totals and Save stay in view, and no focused field hides under them', async ({ page }) => {
  await adult(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/builder')
  const matches = page.locator('.pick-match')
  await expect(matches.nth(5)).toBeVisible()
  for (let i = 0; i < 6; i++) await matches.nth(i).getByRole('button', { name: /^Add / }).first().click()
  const slip = page.getByRole('region', { name: 'Your accumulator' })
  await expect(slip.getByText('6 of', { exact: false }).first()).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(slip.getByText('Combined odds', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(slip.getByRole('button', { name: 'Save', exact: true })).toBeInViewport({ ratio: 1 })
  const foot = slip.locator('.slip-foot')
  for (const field of await slip.getByLabel('Your price').all()) {
    await field.focus()
    const [f, b] = [await field.boundingBox(), await foot.boundingBox()]
    expect((f?.y ?? 0) + (f?.height ?? 0)).toBeLessThanOrEqual((b?.y ?? 0) + 1)
  }
})

// UX review X-5 (2026-12-22): the current item's green edge replaced the ring in the dark theme.
for (const theme of ['light', 'dark']) {
  test(`the current menu item shows the keyboard focus ring (${theme})`, async ({ page }) => {
    await adult(page)
    await page.goto('/')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const item = page.getByRole('navigation').getByRole('link', { name: 'Overview' })
    await page.keyboard.press('Tab')
    for (let i = 0; i < 6 && !(await item.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(item).toBeFocused()
    // The ring is the 4 px spread; the green edge is inset.
    await expect(item).toHaveCSS('box-shadow', /0px 0px 0px 4px/)
  })
}

// UX review H-1 (2026-12-22): Redis pings and a missing backup were shown to every visitor.
test('Service status: from the footer, plain checks for visitors and the technical ones for an administrator', async ({ page }) => {
  await adult(page)
  await page.goto('/')
  await expect(page.getByRole('navigation').getByRole('link', { name: /health|status/i })).toHaveCount(0)
  await page.getByRole('contentinfo').getByRole('link', { name: 'Service status' }).click()
  const main = page.getByRole('main')
  await expect(main.getByRole('listitem')).toHaveCount(3)
  await expect(main.getByText('Working', { exact: true })).toBeVisible()
  await expect(main.getByText(/Redis|backup/i)).toHaveCount(0)
  await signIn(page, ADMIN)
  await expect(main.getByRole('heading', { name: 'Service checks' })).toBeVisible()
  await expect(main.getByText('Redis store')).toBeVisible()
})

// UX review AN-3 (2026-12-22): "Yield (95" was cut off and the closing line was out of view.
test('on a laptop the backtest tables show every column without scrolling sideways', async ({ page }) => {
  await adult(page)
  await page.route(/\/api\/backtest/, async (route) => {
    const res = await route.fetch()
    const report = await res.json()
    const long = { n: 1840, staked: 1210, profit: -112.45, yield: -0.103, yieldCi: [-0.184, 0.022], clvN: 1120, clv: -0.041, beatClose: 0.462, hitRate: 0.541, ci: [0.518, 0.564] }
    for (const k of ['bySource', 'byMarket', 'byLeague', 'bySport']) report[k] = report[k].map((/** @type {object} */ row) => ({ ...row, ...long }))
    await route.fulfill({ response: res, json: report })
  })
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/analytics')
    await expect(page.getByRole('table', { name: 'By source', exact: true })).toBeVisible()
    const cut = await page.locator('.bt-table').evaluateAll((ts) => ts
      .filter((t) => t.parentElement && t.parentElement.scrollWidth > t.parentElement.clientWidth + 1)
      .map((t) => t.querySelector('caption')?.textContent))
    expect(cut, `${width} px`).toEqual([])
  }
})

test('P-6: a wide screen shows three filters and keeps the rest behind "More filters"', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  const boxes = page.locator('.filterpanel').getByRole('combobox')
  const shown = () => boxes.evaluateAll((es) => es.filter((e) => /** @type {HTMLElement} */ (e).offsetParent !== null).length)
  await expect(page.getByRole('combobox', { name: 'Market' })).toBeVisible()
  expect(await shown()).toBe(3)
  await page.getByRole('button', { name: 'More filters' }).click()
  expect(await shown()).toBe(8)
  await page.getByRole('combobox', { name: 'Odds availability' }).selectOption('with')
  await page.getByRole('button', { name: /^Fewer filters/ }).click()
  expect(await shown()).toBe(3)
  await expect(page.getByRole('button', { name: /^More filters\s*1 active$/ })).toBeVisible()
  await page.getByRole('button', { name: 'Reset filters' }).last().click()
  await expect(page.getByRole('button', { name: 'More filters', exact: true })).toBeVisible()
})

test('O-7: the Overview grid has no empty cell at two and at three columns', async ({ page }) => {
  await adult(page)
  for (const width of [1280, 1720]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Recently settled' })).toBeVisible()
    // Every row of cells reaches the grid's right edge.
    const short = await page.locator('.overview-grid').evaluate((grid) => {
      /** @type {Map<number, number>} */
      const rows = new Map()
      for (const c of grid.children) { const r = c.getBoundingClientRect(); const y = Math.round(r.top); rows.set(y, Math.max(rows.get(y) ?? 0, r.right)) }
      return [...rows.values()].filter((right) => right < grid.getBoundingClientRect().right - 1).length
    })
    expect(short, `${width} px`).toBe(0)
  }
})

test('AS-1: with the assistant open, the page title and every top bar button stay in view', async ({ page }) => {
  await adult(page)
  for (const width of [1010, 1024, 1100, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/builder')
    const bar = page.locator('.topbar')
    await bar.getByRole('button', { name: 'Ask the assistant' }).click()
    await expect(page.getByRole('heading', { name: 'AI assistant', exact: true })).toBeVisible()
    await expect(bar.getByRole('heading', { name: 'Accumulator builder' })).toBeVisible()
    const over = await bar.evaluate((b) => [...b.querySelectorAll('h1, button, a')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > b.getBoundingClientRect().right).map((e) => e.getAttribute('aria-label') ?? e.textContent))
    expect(over, `${width} px`).toEqual([])
  }
})

test('the odds format chosen in the menu changes the prices and is kept', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  await page.locator('.match button[aria-expanded]').first().click()
  const prices = page.locator('.odds .num')
  await expect(prices.first()).toHaveText(/^\d+\.\d\d$/)
  await page.getByLabel('Odds format').selectOption('american')
  await expect(prices.first()).toHaveText(/^[+−][\d,]+$/)
  await page.reload()
  await expect(page.getByLabel('Odds format')).toHaveValue('american')
})

test('a followed team is listed under Following and on Overview, and is kept', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  const row = page.getByRole('article').first()
  const home = String(await row.getAttribute('aria-label')).split(' vs ')[0]
  await row.locator('button[aria-expanded]').click()
  await page.getByRole('button', { name: `Follow ${home}`, exact: true }).click()
  await page.getByRole('button', { name: /^Following/ }).click()
  await expect(page).toHaveURL(/teams=followed/)
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Following' })).toContainText(home)
})

test('a followed competition is listed however a source writes it, by keyboard too (iteration 145)', async ({ page }) => {
  await adult(page)
  // The same slate, with two of its football matches in one competition under two names.
  await page.route('**/api/slate*', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    const football = body.sports?.find((/** @type {{ key: string }} */ s) => s.key === 'football')
    football?.matches.slice(0, 2).forEach((/** @type {{ league: string }} */ m, /** @type {number} */ i) => { m.league = ['Premier League', 'ENGLAND - PREMIER LEAGUE'][i] })
    await route.fulfill({ response: res, json: body })
  })
  await page.goto('/predictions?sport=football')
  await page.getByRole('article').filter({ hasText: 'Premier League' }).first().locator('button[aria-expanded]').click()
  const follow = page.getByRole('button', { name: 'Follow Premier League', exact: true })
  await follow.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Unfollow Premier League' })).toBeFocused()
  await page.getByRole('button', { name: /^Following/ }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  expect(await axeViolations(page)).toEqual([])
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Following' }).getByRole('listitem')).toHaveCount(2)
})

test('notices: asked for on Overview and Accumulators, shown on the next visit, closed for good (iteration 146)', async ({ page }) => {
  await adult(page)
  // A followed match half an hour away, by the run's clock.
  const at = new Date(E2E_NOW.getTime() + 30 * 60_000).toISOString()
  await page.route('**/api/slate*', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    const m = body.sports?.find((/** @type {{ key: string }} */ s) => s.key === 'football')?.matches[0]
    if (m && body.slateDate === TODAY) Object.assign(m, { home: 'Sampleton', kickoffUtc: at })
    await route.fulfill({ response: res, json: body })
  })
  await page.addInitScript(() => { if (!localStorage.getItem('betpredict.teams')) localStorage.setItem('betpredict.teams', JSON.stringify([{ sport: 'football', name: 'Sampleton' }])) })
  await page.goto('/')
  const soon = page.getByRole('status').filter({ hasText: 'A match you follow starts within the hour: Sampleton v' })
  await expect(page.getByRole('region', { name: 'Following' })).toContainText('Sampleton')
  await expect(soon).toHaveCount(0)
  await page.getByRole('checkbox', { name: /in the hour before a match I follow starts/ }).check()
  await expect(soon).toBeVisible()
  await page.goto('/accumulators')
  await page.getByRole('checkbox', { name: /when the day's accumulators are posted/ }).check()
  await expect(page.getByRole('status').filter({ hasText: 'accumulators are posted' })).toHaveCount(0) // today's are on screen
  // As if last seen yesterday.
  await page.evaluate((d) => { const v = JSON.parse(localStorage.getItem('betpredict.notices') ?? '{}'); localStorage.setItem('betpredict.notices', JSON.stringify({ ...v, ticketsSeen: d })) }, YESTERDAY)
  await page.goto('/')
  const posted = page.getByRole('status').filter({ hasText: "Today's accumulators are posted" })
  await expect(posted).toBeVisible()
  await expect(soon).toBeVisible()
  expect(await axeViolations(page)).toEqual([])
  await soon.getByRole('button', { name: 'Dismiss' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused() // iteration 163
  await posted.getByRole('button', { name: 'See accumulators' }).click()
  await expect(page).toHaveURL(/\/accumulators/)
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Following' })).toContainText('Sampleton')
  await expect(soon).toHaveCount(0)
  await expect(posted).toHaveCount(0)
})

test('Data sources opens a source’s record, and a graded pick opens its match (iteration 131)', async ({ page }) => {
  await adult(page)
  await page.goto('/sources')
  await page.getByRole('link', { name: 'Full record of SportsMole' }).click()
  await expect(page).toHaveURL(/\/source-record\?.*source=sm/)
  await expect(page.getByRole('heading', { name: 'SportsMole' })).toBeVisible()
  const table = page.getByRole('table', { name: 'Latest graded picks' })
  await expect(table).toBeVisible()
  // On a phone the result is in view without scrolling the table sideways.
  await page.setViewportSize({ width: 375, height: 800 })
  expect(await table.evaluate((t) => t.scrollWidth <= (t.parentElement?.clientWidth ?? 0))).toBe(true)
  await table.getByRole('link').first().click()
  await expect(page).toHaveURL(/\/predictions\?.*match=/)
  await page.goBack()
  await expect(table).toBeVisible()
})

// Iteration 134: the legal pages are drafts until the owner and their lawyer complete them.
test('the draft legal pages: a 404 for visitors; for an administrator readable, accessible and never too wide', async ({ page }) => {
  test.skip(LEGAL_PUBLISHED, 'published: no longer drafts')
  await adult(page)
  for (const path of LEGAL_PATHS) expect((await page.goto(path))?.status(), path).toBe(404)
  await expect(page.getByText("This page doesn't exist")).toBeVisible()
  await signIn(page, ADMIN)
  await page.goto('/admin')
  const panel = page.getByRole('region', { name: 'Legal pages' })
  await expect(panel.getByText('You still need to supply')).toBeVisible()
  await panel.getByRole('link', { name: 'Terms of use' }).click()
  await expect(page.getByText('Draft, not legal advice.')).toBeVisible()
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const path of LEGAL_PATHS) {
      await page.goto(path)
      await expect(page.getByText('Draft, not legal advice.')).toBeVisible()
      const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.table-scroll')].filter((e) => e.scrollWidth > e.clientWidth + 1).length)
      expect(wide, `${path} at ${width} px`).toBe(0)
      const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`), `${path} at ${width} px`).toEqual([])
    }
  }
})

test('a share link opens its own ticket, and Back does not return to the empty page (iteration 156)', async ({ page }) => {
  await adult(page)
  await page.goto('/accumulators?size=5&ticket=2')
  await expect(page.getByRole('heading', { name: '5-selection accumulator · No. 2' })).toBeVisible()
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (/** @type {string} */ t) => { document.title = t } } }) })
  await page.getByRole('button', { name: 'Share link' }).click()
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible()
  const url = await page.title()
  expect(url).toMatch(/\/share\?date=\d{4}-\d\d-\d\d&size=5&ticket=2$/)
  await page.goto('/how-we-grade')
  await page.goto(url)
  await expect(page).toHaveURL(/\/accumulators\?date=.*&size=5&ticket=2$/)
  await expect(page.getByRole('heading', { name: '5-selection accumulator · No. 2' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/how-we-grade/)
})

test('combos: three selections per match, no sideways scroll, no accessibility faults (iteration 157)', async ({ page }) => {
  await adult(page)
  await page.goto('/accumulators')
  await page.getByRole('button', { name: 'Combos' }).click()
  await expect(page).toHaveURL(/view=combos/)
  const card = page.getByRole('article', { name: '2-match combo · No. 1' })
  await expect(card.getByRole('listitem')).toHaveCount(6)
  await expect(page.getByRole('article', { name: /-match combo · No\./ })).toHaveCount(2) // four matches, each in one ticket
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    expect(await axeViolations(page)).toEqual([])
  }
})

test('a combo is tracked as one bet with one price, and its share link opens on it (iteration 158)', async ({ page }) => {
  await adult(page)
  await page.goto('/accumulators?view=combos')
  const card = page.getByRole('article', { name: '2-match combo · No. 1' })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (/** @type {string} */ t) => { document.body.dataset.copied = t } }, configurable: true }))
  await card.getByRole('button', { name: 'Share link' }).click()
  await card.getByRole('button', { name: 'Track as placed' }).click()
  const url = String(await page.evaluate(() => document.body.dataset.copied))
  await card.getByRole('button', { name: 'View in Bet tracker' }).click()
  const mine = page.getByRole('region', { name: 'My bets' })
  await mine.getByRole('button', { name: /^Add odds/ }).click()
  expect(await axeViolations(page)).toEqual([])
  await mine.getByLabel('Total odds (decimal)').fill('6.5')
  await mine.getByRole('button', { name: 'Save odds' }).click()
  await expect(mine.getByRole('button', { name: /^6\.50/ })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto(url)
  await expect(page).toHaveURL(/accumulators\?.*view=combos/)
  await expect(card.getByRole('heading', { name: '2-match combo · No. 1' })).toBeInViewport()
})

test('the keyboard keeps its place when a pressed button gives way (iteration 162)', async ({ page }) => {
  await adult(page)
  const press = async (/** @type {import('@playwright/test').Locator} */ button) => { await button.focus(); await page.keyboard.press('Enter') }
  const view = page.getByRole('button', { name: 'View in Bet tracker' })
  await page.goto('/accumulators?view=combos')
  await press(page.getByRole('button', { name: 'Track as placed' }).first())
  await expect(view).toBeFocused()
  await expect(view).toHaveAccessibleDescription(/^Tracked\. Add your bookmaker/)
  await page.goto('/accumulators')
  await press(page.getByRole('button', { name: 'Track as placed' }).first())
  await expect(view).toBeFocused()
  await page.goto('/builder')
  await page.getByRole('button', { name: /^Add .* v / }).first().click()
  await press(page.getByRole('button', { name: 'Save & track as placed' }))
  await expect(view).toBeFocused()

  await page.goto('/tracker')
  const mine = page.getByRole('region', { name: 'My bets' })
  const row = mine.getByRole('row', { name: /match combo/ })
  // Saved, or cancelled: back on the button that opened the form.
  await press(row.getByRole('button', { name: /^Add odds/ }))
  await mine.getByLabel('Total odds (decimal)').fill('4')
  await page.keyboard.press('Enter')
  await expect(row.getByRole('button', { name: /^4\.00/ })).toBeFocused()
  await press(row.getByRole('button', { name: /^Add stake/ }))
  await press(mine.getByRole('button', { name: 'Cancel' }))
  await expect(row.getByRole('button', { name: /^Add stake/ })).toBeFocused()
  // That button is gone once there is a stake: the bet's own row keeps the focus.
  await page.keyboard.press('Enter')
  await mine.getByLabel('Stake', { exact: true }).fill('10')
  await page.keyboard.press('Enter')
  await expect(row.getByRole('button', { name: /^Show selections of/ })).toBeFocused()
  // The bet leaves the list being shown: the list's filter has it.
  const pending = mine.getByRole('button', { name: /^Pending/ })
  await pending.click()
  await press(row.getByRole('button', { name: /^Record a cash-out/ }))
  await mine.getByLabel(/^Amount received/).fill('12')
  await page.keyboard.press('Enter')
  await expect(row).toHaveCount(0)
  await expect(pending).toBeFocused()
})

test('the keyboard keeps its place when an item is removed (iteration 163)', async ({ page }) => {
  await adult(page)
  const press = async (/** @type {import('@playwright/test').Locator} */ button) => { await button.focus(); await page.keyboard.press('Enter') }
  await page.goto('/builder')
  const slip = page.getByRole('region', { name: 'Your accumulator' })
  const title = slip.getByRole('heading', { name: 'Your accumulator' })
  const legs = slip.getByRole('list', { name: 'Selections' }).locator(':scope > li')
  const add = async (/** @type {number} */ n) => {
    for (let i = 0; i < n; i++) await page.getByRole('button', { name: /^Add .* v / }).nth(i * 3).click()
    await expect(legs).toHaveCount(n)
  }
  const removeLeg = (/** @type {number} */ i) => press(legs.nth(i).getByRole('button', { name: /^Remove / }))
  await add(3)
  const third = await legs.nth(2).locator('.leg-teams').innerText()
  await removeLeg(1)
  await expect(legs).toHaveCount(2)
  await expect(legs.nth(1)).toBeFocused() // the next one has moved up
  expect(await legs.nth(1).locator('.leg-teams').innerText()).toBe(third)
  // Enter held down must not go on deleting.
  await page.keyboard.press('Enter')
  await expect(legs).toHaveCount(2)
  await removeLeg(1)
  await expect(legs.nth(0)).toBeFocused() // the last one gone: the one before
  await removeLeg(0)
  await expect(title).toBeFocused()

  // Clearing, and undoing until nothing is left to undo.
  await page.reload()
  await add(1)
  await press(slip.getByRole('button', { name: 'Clear accumulator' }))
  await expect(title).toBeFocused()
  const undo = slip.getByRole('button', { name: 'Undo last change' })
  await press(undo)
  await expect(undo).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(undo).toBeDisabled()
  await expect(title).toBeFocused()

  await add(1)
  await slip.getByRole('button', { name: 'Save', exact: true }).click()
  await slip.getByRole('button', { name: 'Save as new' }).click()
  const saved = page.getByRole('region', { name: 'Saved accumulators' })
  const rows = saved.getByRole('table', { name: 'Saved accumulators' }).locator('tbody tr')
  await expect(rows).toHaveCount(2)
  await press(rows.first().getByRole('button', { name: /^Delete / }))
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toBeFocused()
  await page.evaluate(() => scrollTo(0, 0)) // axe calls a button half behind the top bar too small
  expect(await axeViolations(page)).toEqual([])
  await press(rows.first().getByRole('button', { name: /^Delete / }))
  await expect(saved.getByRole('heading', { name: 'Saved accumulators' })).toBeFocused()
})

// Iteration 194: the mixed accumulators were over half of the day's download, on every page.
test('mixed accumulators are downloaded only when their view opens', async ({ page }) => {
  await adult(page)
  const asked = []
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname === '/api/slate') asked.push(u.search) })
  const day = page.waitForResponse((r) => r.url().endsWith('/api/slate?legs=packed&mixed=apart'))
  await page.goto('/accumulators')
  expect(await (await day).json()).not.toHaveProperty('mixed')
  await expect(page.getByRole('heading', { name: 'Track record' })).toBeVisible()
  expect(asked.filter((q) => q.includes('mixed=only'))).toEqual([])
  // This server's day has no batch: say one, with a real daily accumulator in it.
  await page.route(/mixed=(apart|only)/, async (route) => {
    const url = new URL(route.request().url())
    const only = url.searchParams.get('mixed') === 'only'
    const body = await (await route.fetch({ url: url.href.replace('mixed=only', 'mixed=apart') })).json()
    const batch = { id: `${body.slateDate}-1`, batch: 1, builtAt: body.generatedAt, days: [body.slateDate], matches: 8, newMatches: 8, tickets: body.accumulators }
    await route.fulfill({ json: only ? { slateDate: body.slateDate, mixed: { batches: [batch] }, legMatches: body.legMatches } : { ...body, mixedBatches: 1 } })
  })
  await page.goto('/accumulators?view=mixed')
  await expect(page.getByText(/Mixed accumulators over/)).toContainText('batch 1 of 1')
  expect(asked.filter((q) => q.includes('mixed=only'))).toEqual(['?legs=packed&mixed=only'])
})

test('using less data downloads no web fonts and saves nothing for offline use, without moving the page', async ({ page, browser }) => {
  await adult(page)
  const watch = (p) => { const urls = []; p.on('request', (r) => { if (r.resourceType() === 'font') urls.push(r.url()) }); return urls }
  const size = (p) => p.locator('.match').first().evaluate((m) => m.getBoundingClientRect().height)
  const usual = watch(page)
  await page.goto('/predictions')
  await expect(page.locator('.match').first()).toBeVisible()
  expect(usual.length).toBeGreaterThan(0)
  const height = await size(page)
  await page.getByLabel('Data use').selectOption('less')
  await expect(page.getByText(/^Using less data/)).toBeVisible()
  // Another browser with that choice: this one re-reads the fonts it has from its own memory.
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: page.viewportSize() })
  const fresh = await context.newPage()
  await adult(fresh)
  const fonts = watch(fresh)
  await fresh.goto('/predictions')
  await expect(fresh.locator('.match').first()).toBeVisible()
  await expect(fresh.getByLabel('Data use')).toHaveValue('less')
  await fresh.waitForTimeout(6000) // the offline worker starts 5 s after the page
  expect(fonts).toEqual([])
  expect(await fresh.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
  expect(Math.abs(await size(fresh) - height)).toBeLessThanOrEqual(1)
  await fresh.getByLabel('Data use').selectOption('normal')
  await expect.poll(() => fonts.length).toBeGreaterThan(0)
  await context.close()
})

// Iteration 195: the file a visitor downloads has the fingerprint shown, and the page recognises it later.
test('a downloaded record of posted accumulators matches its fingerprint; a changed one does not', async ({ page }) => {
  await adult(page)
  await page.goto('/how-we-grade')
  const first = page.getByRole('list', { name: 'Fingerprints, newest first' }).getByRole('listitem').first()
  const shown = await first.locator('code').innerText()
  const wait = page.waitForEvent('download')
  await first.getByRole('link', { name: /^Download the file/ }).click()
  const download = await wait
  expect(download.suggestedFilename()).toMatch(/^betpredict-\d{4}-\d\d-\d\d-\w+\.json$/)
  const bytes = await readFile(await download.path())
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(shown)
  const input = page.getByLabel('Check a file you kept')
  await input.setInputFiles({ name: 'kept.json', mimeType: 'application/json', buffer: bytes })
  await expect(page.getByText(/^It matches: /)).toBeVisible()
  await input.setInputFiles({ name: 'kept.json', mimeType: 'application/json', buffer: Buffer.from(bytes.toString('utf8').replace('"number": 1', '"number": 2')) })
  await expect(page.getByText(/^No fingerprint of ours matches/)).toBeVisible()
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('kick-offs are saved as a calendar file from Overview, an opened match and a combo (iteration 197)', async ({ page }) => {
  await adult(page)
  const at = new Date(E2E_NOW.getTime() + 2 * 3_600_000).toISOString()
  await page.route('**/api/slate*', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    const m = body.sports?.find((/** @type {{ key: string }} */ s) => s.key === 'football')?.matches[0]
    if (m && body.slateDate === TODAY) Object.assign(m, { home: 'Sampleton', kickoffUtc: at })
    await route.fulfill({ response: res, json: body })
  })
  await page.addInitScript(() => localStorage.setItem('betpredict.teams', JSON.stringify([{ sport: 'football', name: 'Sampleton' }])))
  const saved = async (/** @type {import('@playwright/test').Locator} */ within) => {
    const wait = page.waitForEvent('download')
    await within.getByRole('button', { name: 'Add to calendar' }).first().click()
    const download = await wait
    expect(download.suggestedFilename()).toMatch(/^kick-offs-.*\.ics$/)
    await expect(within.getByText(/^Saved \d+ kick-offs?: open the file/)).toBeVisible()
    return readFile(await download.path(), 'utf8')
  }
  await page.goto('/')
  const file = await saved(page.getByRole('region', { name: 'Following' }))
  expect(file).toContain('SUMMARY:Sampleton v ')
  expect(file).toContain(`DTSTART:${at.replace(/[-:]|\.\d+/g, '')}`)
  await page.goto('/predictions?teams=followed')
  const row = page.getByRole('article').first()
  await row.locator('button[aria-expanded]').click()
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await saved(row)).toContain('SUMMARY:Sampleton v ')
  await page.goto('/accumulators?view=combos')
  const combo = page.getByRole('article', { name: /match combo/ }).first()
  expect((await saved(combo)).match(/BEGIN:VEVENT/g)?.length).toBeGreaterThanOrEqual(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('while the database is down, a signed-in person is told so, and their bets come back after it', async ({ page }) => {
  await adult(page)
  await page.goto('/')
  await register(page, newAccount())
  await page.evaluate(() => fetch('/api/accumulators', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict' },
    body: JSON.stringify({ name: 'Kept in my account', placedAt: new Date().toISOString(), stake: 5, legs: [{ date: '2026-12-04', sport: 'football', matchId: 'q', home: 'Aa', away: 'Bb', market: 'Match Result', pick: 'Aa to win', odds: 2 }] }),
  }))
  const down = (/** @type {import('@playwright/test').Route} */ r) => r.fulfill({ status: 503, contentType: 'application/problem+json', body: '{"type":"urn:betpredict:problem:service_unavailable"}' })
  await page.route('**/api/auth/session', down)
  await page.goto('/tracker')
  await expect(page.getByText(/Accounts could not be reached\. If you have one, what is saved in it is not shown/)).toBeVisible()
  await expect(page.getByText(/Sign in to keep them/)).toHaveCount(0)
  await page.unroute('**/api/auth/session', down)
  await page.getByRole('banner').getByRole('button', { name: /Reconnect/ }).click()
  await expect(page.getByText('Saved to your account.')).toBeVisible()
  await expect(page.getByText('Kept in my account').first()).toBeVisible()
})

/** Open the first match, still to be played, and give it 50 and 30%. @param {import('@playwright/test').Page} page */
async function giveCall(page) {
  await page.route('**/api/slate*', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    for (const s of body.sports ?? []) for (const m of s.matches) if (!m.result) m.kickoffUtc = new Date(Date.now() + 3 * 3_600_000).toISOString()
    await route.fulfill({ response: res, json: body })
  })
  await page.goto('/predictions?sport=football')
  await page.getByRole('article').first().locator('button[aria-expanded]').click()
  await page.getByRole('button', { name: 'Give your own chances' }).click()
  await page.keyboard.type('50')
  await page.keyboard.press('Tab')
  await page.keyboard.type('30')
  await page.keyboard.press('Enter')
}

test('your own chances for a match are kept, and the page shows them (iteration 207)', async ({ page }) => {
  await adult(page)
  await giveCall(page)
  const call = page.getByRole('region', { name: 'Your call' })
  await expect(call).toContainText('50% · Draw 30% · ')
  expect(await axeViolations(page)).toEqual([])
  await call.getByRole('link', { name: 'See how your calls do' }).click()
  await expect(page).toHaveURL(/\/calls/)
  await expect(page.getByRole('table', { name: 'Your calls' })).toContainText('Not played yet')
  await page.reload()
  await expect(page.getByRole('table', { name: 'Your calls' })).toContainText('50% · Draw 30% · ')
  expect(await axeViolations(page)).toEqual([])
})

test('calls made while signed out move to the account when asked, and come back in another browser (iteration 210)', async ({ page, browser }) => {
  await adult(page)
  await giveCall(page)
  const call = page.getByRole('region', { name: 'Your call' })
  await expect(call).toContainText('50% · Draw 30% · ')
  const account = newAccount()
  await page.goto('/')
  await register(page, account)
  await page.goto('/calls')
  await expect(page.getByText('No calls yet')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await axeViolations(page)).toEqual([])
  await page.getByRole('button', { name: 'Move to my account' }).click()
  const table = page.getByRole('table', { name: 'Your calls' })
  await expect(table).toContainText('50% · Draw 30% · ')
  await expect(page.getByText('Moved to your account.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  const other = await browser.newContext()
  const there = await other.newPage()
  await adult(there)
  await there.goto('/')
  await signIn(there, account)
  await there.goto('/calls')
  await expect(there.getByRole('table', { name: 'Your calls' })).toContainText('50% · Draw 30% · ')
  await there.getByRole('button', { name: 'Delete all calls' }).click()
  await there.getByRole('button', { name: 'Delete all', exact: true }).click()
  await expect(there.getByText('No calls yet')).toBeVisible()
  await other.close()
  await page.reload()
  await expect(page.getByText('No calls yet')).toBeVisible()
})

test('a placed bet pasted into the builder is checked, opened and tracked (iteration 218)', async ({ page }, info) => {
  await adult(page)
  await page.goto('/builder')
  await page.getByRole('button', { name: 'Paste a placed bet' }).click()
  const panel = page.getByRole('region', { name: 'Paste a placed bet' })
  await panel.getByLabel('Text of the bet').fill('Arsenal v Chelsea\nMatch Result\nArsenal\n1.85\nCeltic v Rangers\nTotal Goals\nOver 2.5\n2.00\nLeeds v Wolves\nAnytime Goalscorer\nSmith\nStake: R50.00')
  await panel.getByRole('button', { name: 'Find the matches' }).click()
  await expect(panel.getByRole('heading', { name: '2 of 3 matches ready' })).toBeFocused()
  expect(await axeViolations(page), 'pasted bet').toEqual([])
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(wide).toBeLessThanOrEqual(0)
  await page.screenshot({ path: info.outputPath('paste.png'), fullPage: true })
  await panel.getByLabel('Your pick for Leeds v Wolves').selectOption({ label: 'Match Result: Leeds to win' })
  await panel.getByRole('button', { name: 'Open in the builder' }).click()
  await expect(page.getByLabel('Stake')).toHaveValue('50')
  await page.getByRole('button', { name: 'Save & track as placed' }).click()
  await page.getByRole('button', { name: 'View in Bet tracker' }).click()
  await expect(page.getByRole('table', { name: /bets/i }).first()).toContainText('3-selection accumulator')
})
