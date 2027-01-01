// TEST.md §5, E2E-07 and UI-RESP-01: phone widths (375 px project; 320 px set here).
import { test, expect } from './test.mjs'
import { E2E_NOW } from './now.mjs'
import { adult, pick } from './helpers.mjs'
import { TODAY, YESTERDAY } from './server.mjs'
import { targetSizeFailures } from './target-size.mjs'
import { axeViolations } from './axe.mjs'
import { obscuredFocus } from './focus-obscured.mjs'

const PAGES = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/calls', '/how-we-grade', '/numbers', '/sources', '/source-record?source=sm', '/health', '/responsible-gambling']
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

test('at 375 px a control reached with Tab while the assistant sheet is open is never hidden behind the sheet (WCAG 2.4.11)', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  await settled(page)
  await page.getByRole('banner').getByRole('button', { name: 'Ask the assistant' }).click()
  await expect(page.getByRole('textbox', { name: 'Ask the assistant' })).toBeVisible()
  const hidden = []
  let outside = 0
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    const r = await page.evaluate(() => {
      const a = document.activeElement
      const sheet = document.querySelector('aside.assistant')
      if (!a || a === document.body || sheet.contains(a)) return null
      const e = a.getBoundingClientRect()
      const top = document.elementFromPoint(e.left + e.width / 2, e.top + e.height / 2)
      return { name: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40), hidden: !top || sheet.contains(top) }
    })
    if (!r) continue
    outside++
    if (r.hidden) hidden.push(r.name)
  }
  expect(outside).toBeGreaterThan(10)
  expect(hidden).toEqual([])
})

test('at 375 px Shift+Tab back up a page never leaves focus behind the sticky top bar (WCAG 2.4.11)', async ({ page }) => {
  await adult(page)
  for (const path of ['/predictions', '/builder']) {
    await page.goto(path)
    await settled(page)
    await page.locator('#main').focus()
    await obscuredFocus(page, { key: 'Tab', presses: 50, within: '#main' })
    expect(await obscuredFocus(page, { key: 'Shift+Tab', presses: 50, within: '#main' }), path).toEqual([])
  }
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
  const sizes = await page.locator('.topbar .icon-btn:visible').evaluateAll((els) => els.map((e) => /** @type {[string | null, number, number]} */ ([e.getAttribute('aria-label'), e.getBoundingClientRect().width, e.getBoundingClientRect().height])))
  for (const [name, w, h] of sizes) expect(Math.min(w, h), `${name} is ${w}×${h}`).toBeGreaterThanOrEqual(44)
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(page.getByRole('complementary', { name: 'Main navigation' }).getByRole('link', { name: 'Overview' })).toBeVisible()
})

test('E2E-12 at 375 px: accumulator sizes and tickets, Results and the stale notice fit the screen', async ({ page }) => {
  await adult(page)
  await page.goto('/accumulators')
  await expect(page.getByRole('group', { name: 'Accumulator size' }).getByRole('button', { name: /^6 selections/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('group', { name: 'Accumulators for 6 selections' }).getByRole('button', { name: 'Accumulator 2' }).click()
  await expect(page.getByRole('article', { name: '6-selection accumulator, number 2' })).toBeVisible()
  await noSideways(page)
  await page.getByRole('group', { name: 'Accumulator size' }).getByRole('button', { name: /^30 selections/ }).click()
  await expect(page.getByText('Not enough matches for 30 selections', { exact: true })).toBeVisible()
  await noSideways(page)
  await page.goto(`/results?date=${YESTERDAY}`)
  await expect(page.getByRole('row', { name: /Derby v Stoke/ })).toBeVisible()
  await noSideways(page)
  await page.clock.setFixedTime(new Date(E2E_NOW.getTime() + 2 * 86_400_000))
  await page.goto('/')
  await expect(page.getByText("Today's matches are not published yet.")).toBeVisible()
  await noSideways(page)
})

test('E2E-14 at 375 px: Performance keeps its rates and intervals inside the panels', async ({ page }) => {
  await adult(page)
  await page.goto('/analytics')
  await expect(page.getByRole('table', { name: 'Hit rate by source' })).toBeVisible()
  const over = await page.evaluate(() => [...document.querySelectorAll('.panel')].flatMap((panel) => {
    const right = panel.getBoundingClientRect().right
    return [...panel.querySelectorAll('*')]
      .filter((el) => !el.closest('.table-scroll, .table-wrap, .sr-only') && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > right + 1)
      .map((el) => `${panel.querySelector('h2')?.textContent}: ${el.className || el.tagName}`)
  }))
  expect(over).toEqual([])
  await noSideways(page)
})

// B-34 (WCAG 1.4.3): the day switch's labels and the sport-tab counts, measured as rendered.
// Before the fix: 1.71:1 (dark) and 3.48:1 (light) for the selected day's date; 4.30:1 for counts.
const contrastOf = (page, selector) => page.locator(selector).evaluateAll((els) => {
  const rgb = (c) => c.match(/[\d.]+/g).slice(0, 4).map(Number)
  const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0)
  const background = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = rgb(getComputedStyle(e).backgroundColor)
      if (c.length < 4 || c[3] > 0.9) return c
    }
    return [255, 255, 255]
  }
  return els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => {
    const a = lum(rgb(getComputedStyle(e).color))
    const b = lum(background(e))
    return { text: e.textContent.trim(), ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
  })
})

for (const theme of ['light', 'dark']) {
  test(`B-34 ${theme} theme: day-switch labels and sport-tab counts reach 4.5:1`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('betpredict.theme', t), theme)
    await adult(page)
    await page.goto('/accumulators')
    await settled(page)
    const group = page.getByRole('group', { name: 'Day' })
    await expect(group.getByRole('button', { name: /Tomorrow/ })).toBeEnabled() // the fixture's next-day slates are there
    const measured = [...await contrastOf(page, '.day-switch .muted'), ...await contrastOf(page, '.day-switch .sporttab-count, .sporttab-count')]
    expect(measured.length).toBeGreaterThan(2)
    for (const { text, ratio } of measured) expect(ratio, `"${text}" is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
  })
}

// B-42 (WCAG 4.1.2): the top bar's Sign in button hid its only text at <= 720 px, leaving a bare
// "button" for screen readers on every phone.
for (const width of [375, 320]) {
  test(`B-42 at ${width} px: the Sign in button keeps its accessible name`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await adult(page)
    await page.goto('/')
    await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  })
}

test('S-11 at 375 px: every control on every page is at least 24 × 24 px, or spaced or inline (WCAG 2.5.8)', async ({ page }) => {
  test.setTimeout(90_000) // every page, like UI-RESP-01
  await adult(page)
  const failures = []
  for (const path of PAGES) {
    await page.goto(path)
    await settled(page)
    failures.push(...(await targetSizeFailures(page)))
  }
  expect(failures).toEqual([])
})

test('S-11 the target-size check catches crowded small targets and spares spaced and inline ones', async ({ page }) => {
  await page.setContent(`
    <div style="display:flex;gap:2px"><button style="width:20px;height:20px">a</button><button style="width:20px;height:20px">b</button></div>
    <p>Read <a href="#x">this link</a> in a sentence.</p>
    <div style="margin-top:60px"><button style="width:20px;height:16px">lone</button></div>
    <div style="margin-top:60px;display:flex"><a href="#1" style="display:block;height:18px;width:80px">wide enough apart</a><a href="#2" style="display:block;height:40px;width:20px">narrow</a></div>
    <div style="margin-top:60px"><button style="width:30px;height:30px">big</button></div>`)
  const failures = await targetSizeFailures(page)
  expect(failures.map((f) => f.replace(/^\S+ /, ''))).toEqual(['button "a" 20×20', 'button "b" 20×20', 'a "narrow" 20×40'])
})

test('at 375 px with the menu drawer open there are no accessibility violations (axe)', async ({ page }) => {
  await adult(page)
  await page.goto('/predictions')
  await settled(page)
  expect(await axeViolations(page), 'predictions').toEqual([])
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(page.getByRole('complementary', { name: 'Main navigation' })).toBeVisible()
  expect(await axeViolations(page), 'menu open').toEqual([])
})

// Live 2026-12-14 on a throttled phone: CLS 0.16-0.19 on every page, almost all of it the
// footer, visible under the short loading skeleton, pushed off the screen by the content.
test('at 375 px the page does not jump when its data arrives (CLS under 0.1)', async ({ page }) => {
  await adult(page)
  await page.addInitScript(() => {
    /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls = 0
    new PerformanceObserver((l) => { for (const e of /** @type {Array<PerformanceEntry & { hadRecentInput: boolean, value: number }>} */ (l.getEntries())) if (!e.hadRecentInput) /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls += e.value }).observe({ type: 'layout-shift', buffered: true })
  })
  // Hold the slate back so the loading state is what paints first, as on a slow connection.
  await page.route(/\/api\/slate/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
  for (const path of ['/results', '/predictions']) {
    await page.goto(path)
    await settled(page)
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls), path).toBeLessThan(0.1)
  }
})

// Live 2026-12-14, after the slate was preloaded: CLS 0.155 on /predictions. The next days'
// counts arrived after the page and wrapped "Tomorrow Tue 15 Dec 37" to two lines.
test('at 375 px the days strip does not grow when the next days\' counts arrive (CLS under 0.1)', async ({ page }) => {
  await adult(page)
  await page.addInitScript(() => {
    /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls = 0
    new PerformanceObserver((l) => { for (const e of /** @type {Array<PerformanceEntry & { hadRecentInput: boolean, value: number }>} */ (l.getEntries())) if (!e.hadRecentInput) /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls += e.value }).observe({ type: 'layout-shift', buffered: true })
  })
  await page.route(/tickets=count/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
  await page.goto('/predictions')
  await expect(page.locator('.match').first()).toBeVisible()
  const sw = page.getByRole('navigation', { name: 'Days', exact: true })
  const before = await sw.boundingBox()
  await expect(sw.getByRole('button', { name: /^Tomorrow, .* match(es)?$/ })).toBeVisible()
  // P-1: one date picker, with the chosen day in the middle of what shows, and days either side.
  await expect(page.getByRole('group', { name: 'Day' })).toHaveCount(0)
  await expect(sw.getByRole('button', { name: /^Today/ })).toBeInViewport({ ratio: 1 })
  await page.waitForTimeout(300)
  expect((await sw.boundingBox()).height).toBe(before.height)
  expect(await page.evaluate(() => /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls)).toBeLessThan(0.1)
})

// Live 2026-12-14: CLS 0.09 on the Overview at 375 px. The hit-rate tile's note grew a line
// when the statistics arrived (and read "No settled sample yet" while they loaded).
test('at 375 px the Overview\'s figures keep their size while the statistics load (CLS under 0.1)', async ({ page }) => {
  await adult(page)
  await page.addInitScript(() => {
    /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls = 0
    new PerformanceObserver((l) => { for (const e of /** @type {Array<PerformanceEntry & { hadRecentInput: boolean, value: number }>} */ (l.getEntries())) if (!e.hadRecentInput) /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls += e.value }).observe({ type: 'layout-shift', buffered: true })
  })
  await page.route(/\/api\/stats/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
  await page.goto('/')
  const figures = page.locator('dl.figures')
  await page.getByText('show all figures').click() // the tiles are folded into one line (O-3)
  const hit = figures.locator('.figure').filter({ hasText: 'Hit rate' })
  await expect(hit.getByText('Loading the record')).toBeAttached()
  await expect(hit).not.toContainText('No settled sample yet')
  const before = await figures.boundingBox()
  await expect(hit).toContainText('graded headline picks')
  await page.waitForTimeout(300)
  expect((await figures.boundingBox()).height).toBe(before.height)
  expect(await page.evaluate(() => /** @type {{ __cls: number }} */ (/** @type {unknown} */ (window)).__cls)).toBeLessThan(0.1)
})

// Iteration 70: CLS 0.095 on /builder on the CI runner (e2e/vitals.spec.mjs). The "Build with the
// assistant" button appeared once /api/assistant answered, wrapped to its own row and pushed the
// builder down 56 px.
test('at 375 px the builder does not move when the assistant button arrives', async ({ page }) => {
  await adult(page)
  await page.route(/\/api\/assistant$/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
  await page.goto('/builder')
  const grid = page.locator('.builder-grid')
  await expect(grid).toBeVisible()
  const before = await grid.boundingBox()
  await expect(page.getByRole('button', { name: 'Build with the assistant' })).toBeVisible()
  await page.waitForTimeout(300)
  expect((await grid.boundingBox()).y).toBe(before.y)
})

// Live 2026-12-15: a flex row with long text squeezed its icon (Data sources' link icon drawn 6 of
// 14 px wide; System health's ticks 13 of 18 px beside two-line details).
test('at 320 and 375 px no icon is squeezed narrower than its size on any page', async ({ page }) => {
  test.setTimeout(120_000) // every page at two widths
  await adult(page)
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 })
    for (const path of PAGES) {
      await page.goto(path)
      await settled(page)
      const squeezed = await page.evaluate(() => [...document.querySelectorAll('svg.lucide[width]')]
        .filter((s) => { const w = s.getBoundingClientRect().width; return w > 0 && w < Number(s.getAttribute('width')) - 0.5 })
        .map((s) => `${s.parentElement.className}: ${s.getBoundingClientRect().width.toFixed(1)} of ${s.getAttribute('width')} px`))
      expect(squeezed, `${path} at ${width} px`).toEqual([])
    }
  }
})

// UX review X-6 (2026-12-22): at 375 px the titles read "Accumula…" and "Perfor…".
test('every page title is whole at every width', async ({ page }) => {
  test.setTimeout(60_000)
  await adult(page)
  const paths = ['/', '/predictions', '/insights', '/accumulators', '/builder', '/results', '/analytics', '/responsible-gambling']
  /** @type {string[]} */
  const cut = []
  for (const path of paths) {
    await page.setViewportSize({ width: 375, height: 800 })
    await page.goto(path)
    await expect(page.locator('.topbar .origin')).toBeVisible()
    for (const width of [320, 375, 430, 521, 600, 700, 701, 768, 861, 1000, 1101, 1241]) {
      await page.setViewportSize({ width, height: 800 })
      const [text, has, needs] = await page.locator('.topbar h1').evaluate((h) => /** @type {[string | null, number, number]} */ ([h.textContent, h.clientWidth, h.scrollWidth]))
      if (needs > has) cut.push(`${text} at ${width}: ${has} of ${needs} px`)
    }
  }
  expect(cut).toEqual([])
})

// UX review T-2 (2026-12-22): at 375 px "2 legs · ticket 1" wrapped to four lines and Fair odds was cut off.
test('at 320 and 375 px each accumulator in the history is a card that fits the screen', async ({ page }) => {
  await adult(page)
  const rows = Array.from({ length: 60 }, (_, i) => ({
    date: '2026-12-20', size: 10, ticket: i + 1, status: ['lost', 'won', 'pending', 'void'][i % 4], fairOdds: 1234.56, combinedProb: 0.0008, won: 7, lost: 1, void: 1, pending: 1,
    legs: [{ home: 'Borussia Mönchengladbach', away: 'Wolverhampton Wanderers', market: 'Match Result', pick: 'Borussia Mönchengladbach to win', prob: 0.6, result: 'won' }],
  }))
  await page.route('**/api/accumulators/history', (r) => r.fulfill({ json: rows }))
  await page.route('**/api/accumulators/history?kind=mixed', (r) => r.fulfill({ json: rows.map(({ legs: _legs, ...a }) => ({ ...a, batch: 2 })) }))
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/tracker')
    const table = page.getByLabel('BetPredict accumulator history').locator('table')
    await expect(table.locator('tbody tr')).toHaveCount(50)
    await table.getByRole('button', { name: /Show selections of number 1 of/ }).click()
    const wide = await table.evaluate((t) => {
      const wrap = t.parentElement
      const right = wrap.getBoundingClientRect().right + 0.5
      return { scrolls: wrap.scrollWidth - wrap.clientWidth, cut: [...t.querySelectorAll('tbody td')].filter((d) => d.getBoundingClientRect().right > right).length }
    })
    expect(wide, `${width} px`).toEqual({ scrolls: 0, cut: 0 })
    const size = table.getByText('10 selections · no. 2', { exact: true })
    expect((await size.boundingBox()).height, `${width} px: one line`).toBeLessThan(32)
    await page.getByRole('button', { name: 'Mixed', exact: true }).click()
    await expect(table.getByText('10 selections · batch 2 · no. 2', { exact: true })).toBeVisible()
    expect(await table.evaluate((t) => t.parentElement.scrollWidth - t.parentElement.clientWidth), `${width} px: mixed`).toBe(0)
  }
})

// UX review X-2 and X-3 (2026-12-22): "Snapshot" was an amber dot on phones, and the menu was one flat list.
test('at 320 and 375 px a snapshot says so in words, and nothing overlaps in the top bar', async ({ page }) => {
  await adult(page)
  await page.route('**/api/**', (r) => r.abort())
  // The static copy a deployment ships: this server has none, so serve one.
  const slate = { slateDate: '2026-12-20', generatedAt: '2026-12-20T06:00:00.000Z', sources: {}, sports: [] }
  await page.route('**/data/predictions*.json', (r) => r.fulfill({ json: slate }))
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('/')
    const label = page.getByRole('banner').getByText('Snapshot', { exact: true })
    await expect(label).toBeVisible()
    expect((await label.boundingBox()).width, `${width} px`).toBeGreaterThan(30)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  }
})

test('on a short phone the menu scrolls and Responsible gambling stays in view', async ({ page }) => {
  await adult(page)
  await page.setViewportSize({ width: 667, height: 375 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open menu' }).click()
  const menu = page.getByRole('navigation').first()
  await expect(menu.getByRole('link', { name: 'Responsible gambling' })).toBeInViewport({ ratio: 1 })
  const last = menu.getByRole('link', { name: 'Data sources' })
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(menu.getByRole('link', { name: 'Responsible gambling' })).toBeInViewport({ ratio: 1 })
})

// UX review A-2 (2026-12-22): each size shows its chance; the longest must fit its button.
test('at 320 and 375 px every accumulator size and its chance fit, down to 1 in millions', async ({ page }) => {
  await adult(page)
  await page.route(/\/api\/slate\?/, async (route) => {
    const res = await route.fetch()
    const slate = await res.json()
    for (const a of slate.accumulators ?? []) if (a.size !== 6) Object.assign(a, { status: 'built', combinedProb: 0.52 ** a.size })
    await route.fulfill({ response: res, json: slate })
  })
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 740 })
    await page.goto('/accumulators')
    const sizes = page.getByRole('group', { name: 'Accumulator size' })
    await expect(sizes.getByRole('button', { name: '30 selections, 1 in 330m' })).toBeVisible()
    const cut = await sizes.getByRole('button').evaluateAll((bs) => bs.filter((b) => {
      const t = b.querySelector('small')
      return t && t.getBoundingClientRect().width > b.getBoundingClientRect().width
    }).map((b) => b.textContent))
    expect(cut, `${width} px`).toEqual([])
    await noSideways(page)
  }
})

// UX review O-4 (2026-12-22): "bettingexpe/rt", "Sportskeed/a" beside a status on the same line.
test('no source name on the Overview breaks mid-word, whatever its status', async ({ page }) => {
  await adult(page)
  await page.route(/\/api\/slate\?/, async (route) => {
    const res = await route.fetch()
    const slate = await res.json()
    const at = slate.generatedAt
    Object.assign(slate.ingest?.providers ?? {}, { sk: { status: 'degraded', count: 0, at }, bettingexpert: { status: 'kept', count: 116, at } })
    await route.fulfill({ response: res, json: slate })
  })
  for (const width of [320, 375, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const list = page.locator('.sync-list')
    await expect(list.getByText('No items: page may have changed')).toBeVisible()
    // A word on two lines has two boxes.
    const broken = await list.locator('.sync-name').evaluateAll((els) => els.flatMap((el) => {
      const text = el.firstChild
      return text ? [...(text.textContent ?? '').matchAll(/\S+/g)].filter((m) => {
        const range = document.createRange()
        range.setStart(text, m.index)
        range.setEnd(text, m.index + m[0].length)
        return range.getClientRects().length > 1
      }).map((m) => m[0]) : []
    }))
    expect(broken, `${width} px`).toEqual([])
    await noSideways(page)
  }
})

// AC-1 (2026-12-24): the "Show" button beside the box pushed the form to the dialog's edge.
test('at 320 px the sign-in form stays inside its dialog, with the password shown or hidden', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await adult(page)
  await page.goto('/')
  await page.locator('.account-signin').click()
  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await dialog.getByLabel('Password').fill('correct horse battery')
  for (const button of ['Show password', 'Hide password']) {
    // The dialog's content box: its width less its padding.
    const over = await dialog.evaluate((d) => {
      const style = getComputedStyle(d)
      const right = d.getBoundingClientRect().left + d.clientLeft + d.clientWidth - parseFloat(style.paddingRight)
      return [...d.querySelectorAll('input, button')].filter((e) => e.getBoundingClientRect().right > right + 1).map((e) => e.textContent || e.getAttribute('type'))
    })
    expect(over).toEqual([])
    await dialog.getByRole('button', { name: button }).click()
  }
})

// UX review A-3 (2026-12-22): the ticket began about 600 px down, below three pickers and a note.
test('on a phone the accumulator ticket starts in the upper part of the screen, and every picker fits', async ({ page }) => {
  await adult(page)
  // At 320 px the kinds (Daily, Mixed, Combos) take a row of their own, so the ticket is one row lower.
  for (const [width, most] of [[375, 440], [360, 440], [320, 500]]) {
    await page.setViewportSize({ width, height: 740 })
    await page.goto('/accumulators')
    const title = page.getByRole('heading', { level: 2, name: /^6-selection accumulator/ })
    await expect(title).toBeVisible()
    await expect(page.getByRole('group', { name: 'Day' }).getByRole('button', { name: /^Tomorrow/ })).toBeEnabled()
    const y = await title.evaluate((e) => e.getBoundingClientRect().top)
    expect(y, `${width} px`).toBeLessThan(most)
    const cut = await page.locator('.day-switch button, .acca-tickets button').evaluateAll((bs) => bs.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent))
    expect(cut, `${width} px`).toEqual([])
    await noSideways(page)
  }
})

// UX review X-8 (2026-12-22): sign-in and the assistant arrived late and pushed the rest of the bar 86 px left.
test('on a phone the top bar\'s buttons do not move while the page loads', async ({ page }) => {
  await adult(page)
  await page.setViewportSize({ width: 375, height: 740 })
  for (const url of [/\/api\/assistant/, /\/api\/auth/]) await page.route(url, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
  await page.goto('/predictions')
  const at = () => page.locator('.palette-trigger, .slip-link').evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().x)))
  await expect(page.locator('.slip-link')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0) // still loading
  const before = await at()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ask the assistant' })).toBeVisible()
  expect(await at()).toEqual(before)
})

test('an opened match with bookmaker prices does not scroll the page sideways, and shows its first and latest price (iteration 188)', async ({ page }) => {
  await adult(page)
  await page.route('**/api/slate*', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    const game = body.sports?.flatMap((s) => s.matches).find((m) => m.home === 'Celtics')
    if (!game) return route.fulfill({ response: res, json: body }) // another day
    const at = (hours) => new Date(E2E_NOW.getTime() - hours * 3_600_000).toISOString()
    const commenceAt = at(-48)
    game.market = { snapshotAt: at(1), commenceAt, intervalBooks: 3, intervals: { home: [0.6, 0.64], away: [0.36, 0.4] }, best: { home: { price: 1.62, book: 'Sample Book A' }, away: { price: 2.6, book: 'Sample Book B' } } }
    game.forecasts = { market: { probs: [0.58, 0.42], snapshotAt: at(9), commenceAt } }
    game.closing = { probs: { home: 0.62, away: 0.38 }, snapshotAt: at(1), commenceAt }
    await route.fulfill({ response: res, json: body })
  })
  await page.goto('/predictions')
  await page.getByRole('button', { name: /^Celtics v Knicks:/ }).click()
  const table = page.getByRole('table', { name: 'First and latest market chance for Celtics vs Knicks' })
  await expect(table.getByRole('row', { name: /^Celtics/ })).toContainText(/58\.0%.*62\.0%/)
  await expect(page.getByRole('table', { name: 'Best price value for Celtics vs Knicks' })).toBeVisible()
  await noSideways(page)
})

test('an opened match\'s price tables fit their column, with long names, at phone and desktop widths (iteration 189)', async ({ page }) => {
  await adult(page)
  await page.route('**/api/slate*', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    const game = body.sports?.flatMap((s) => s.matches).find((m) => m.home === 'Celtics')
    if (!game) return route.fulfill({ response: res, json: body }) // another day
    const at = (hours) => new Date(E2E_NOW.getTime() - hours * 3_600_000).toISOString()
    const commenceAt = at(-48)
    Object.assign(game, { home: 'Borussia Mönchengladbach Reserves', away: 'Wolverhampton Wanderers', probsSource: 'market', probs: { home: 0.62, away: 0.38 } })
    game.market = { snapshotAt: at(1), commenceAt, intervalBooks: 3, intervals: { home: [0.6, 0.64] }, best: { home: { price: 1.62, book: 'William Hill Sportsbook' }, away: { price: 12.5, book: 'Betfair' } } }
    game.forecasts = { market: { probs: [0.58, 0.42], snapshotAt: at(9), commenceAt } }
    game.closing = { probs: { home: 0.62, away: 0.38 }, snapshotAt: at(1), commenceAt }
    await route.fulfill({ response: res, json: body })
  })
  await page.goto('/predictions')
  await page.getByRole('button', { name: /^Borussia Mönchengladbach Reserves v / }).click()
  const best = page.getByRole('table', { name: /^Best price value for Borussia/ })
  const move = page.getByRole('table', { name: /^First and latest market chance for Borussia/ })
  for (const width of [375, 320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const table of [best, move]) {
      const extra = () => table.evaluate((t) => { const box = t.closest('.market-value'); return box.scrollWidth - box.clientWidth })
      await expect.poll(extra, { message: `${width} px` }).toBeLessThanOrEqual(0)
    }
    await noSideways(page)
  }
})

test('goal trends of an opened match fit a phone, with long names (iteration 191)', async ({ page }) => {
  await adult(page)
  const counts = (games, over25, btts, cleanSheets) => ({ games, over25, btts, cleanSheets })
  await page.route('**/api/slate*', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    const game = body.sports?.find((s) => s.key === 'football')?.matches[0]
    if (!game) return route.fulfill({ response: res, json: body }) // another day
    const side = (team, rest) => ({ team, table: null, form: null, trends: { all: counts(38, 21, 19, 11), venue: counts(19, 12, 10, 10), rest } })
    Object.assign(game, { home: 'Trendhome', stats: { provider: 'football-data.org', retrievedAt: E2E_NOW.toISOString(), competition: { code: 'PL', name: 'Premier League' }, home: side('Borussia Mönchengladbach Reserves', 6), away: side('Wolverhampton Wanderers FC', 14), h2h: null } })
    await route.fulfill({ response: res, json: body })
  })
  await page.goto('/predictions')
  await page.getByRole('button', { name: /^Trendhome v / }).click()
  const table = page.getByRole('table', { name: 'Goals in Premier League games this season' })
  await expect(table.getByRole('row', { name: /^Over 2\.5 goals/ })).toContainText(/21 of 38\s*home 12 of 19/)
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 740 })
    await expect.poll(() => table.evaluate((t) => t.parentElement.scrollWidth - t.parentElement.clientWidth), { message: `${width} px` }).toBeLessThanOrEqual(0)
    await noSideways(page)
  }
  expect(await axeViolations(page)).toEqual([])
})

test('expected and actual fits a phone with large sums and many bets (iteration 192)', async ({ page }) => {
  await adult(page)
  await page.goto('/tracker')
  await page.evaluate(() => {
    // Forty settled bets with stored results: one in four won, at 2.50.
    const key = (i) => `2026-12-01|football|m${i}|Match Result|Arsenal to win`
    const bets = Array.from({ length: 40 }, (_, i) => ({
      id: `b${i}`, name: `Bet ${i}`, stake: 12500, currency: 'R', savedAt: '2026-12-01T08:00:00Z', placedAt: `2026-12-01T08:${10 + i}:00Z`, results: { [key(i)]: i % 4 ? 'lost' : 'won' },
      legs: [{ key: key(i), date: '2026-12-01', sport: 'football', matchId: `m${i}`, home: 'Arsenal', away: 'Leeds', market: 'Match Result', pick: 'Arsenal to win', odds: 2.5, oddsKind: 'bookmaker' }],
    }))
    window.localStorage.setItem('betpredict.saved.v1', JSON.stringify(bets))
  })
  await page.reload()
  const box = page.getByRole('region', { name: 'Expected and actual' })
  await expect(box).toContainText(/Wins the prices implied\s*16\.0\s*of 40 bets/)
  await expect(box).toContainText(/Actual wins\s*10\s*of 40 bets/)
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 740 })
    const cut = await box.evaluate((el) => [...el.querySelectorAll('dt, dd, small, span')].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline').map((x) => x.textContent))
    expect(cut, `${width} px`).toEqual([])
    await noSideways(page)
  }
  expect(await axeViolations(page)).toEqual([])
})

test('open bets that share a match fit a phone with long names and large sums (iteration 196)', async ({ page }) => {
  await adult(page)
  await page.goto('/tracker')
  await page.evaluate((date) => {
    const leg = (i) => ({ key: `${date}|football|m${i}|Match Result|Wolverhampton Wanderers ${i} to win`, date, sport: 'football', matchId: `m${i}`, home: `Wolverhampton Wanderers ${i}`, away: 'Brighton & Hove Albion', market: 'Match Result', pick: `Wolverhampton Wanderers ${i} to win`, odds: 2.5, oddsKind: 'bookmaker' })
    window.localStorage.setItem('betpredict.saved.v1', JSON.stringify(Array.from({ length: 6 }, (_, b) => ({
      id: `b${b}`, name: `Saturday long shot number ${b} with a long name`, stake: 12500, currency: b % 2 ? 'R' : '£', savedAt: `${date}T08:00:00Z`, placedAt: `${date}T08:0${b}:00Z`, legs: [0, 1, 2, 3, 4].map(leg),
    }))))
  }, TODAY)
  await page.reload()
  const box = page.getByRole('region', { name: 'Open bets that share a match' })
  await expect(box).toContainText('In 6 of your 6 open bets.')
  await box.getByRole('button', { name: 'Show all 5 matches' }).click()
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 740 })
    await noSideways(page)
  }
  expect(await axeViolations(page)).toEqual([])
})
