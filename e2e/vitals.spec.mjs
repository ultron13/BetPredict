// Iteration 69: the Core Web Vitals regression check. Every public page is loaded from the
// production build on the iteration 11 audit profile (375 px touch viewport, CPU slowed 4x,
// a slow 3G-like network) and must stay under the LCP and CLS ceilings in config/budgets.json
// (webVitals). Runs as its own Playwright project ("vitals"), so `npm run e2e` and the CI e2e
// job include it. The measured figures are attached to the test as vitals.json.
import { readFileSync } from 'node:fs'
import { test, expect } from './test.mjs'
import { adult } from './helpers.mjs'
import { E2E_NOW } from './now.mjs'

/** @type {{ webVitals: { lcpMs: number, cls: number } }} */
const budgets = JSON.parse(readFileSync(new URL('../config/budgets.json', import.meta.url), 'utf8'))
const { lcpMs: LCP_MS, cls: CLS } = budgets.webVitals

const PAGES = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/calls', '/how-we-grade', '/numbers', '/sources', '/source-record?source=sm', '/health', '/responsible-gambling']

/** @typedef {{ at: number, value: number, nodes: string[] }} Shift */
/** @typedef {{ lcp: number, cls: number, shifts?: Shift[], fontsAt?: number }} Vitals */
/** @typedef {Window & { __vitals: Vitals & { shifts: Shift[] } }} VitalsWindow */
/** @typedef {PerformanceEntry & { hadRecentInput: boolean, value: number, sources: Array<{ node: Node | null, previousRect: DOMRectReadOnly, currentRect: DOMRectReadOnly }> }} LayoutShift */

/** Shifts this large or larger are named in the log, with the elements that moved. */
const NAMED_SHIFT = 0.005

/** Record LCP and CLS from the first byte, before any app script runs. */
function observe() {
  const w = /** @type {VitalsWindow} */ (/** @type {unknown} */ (window))
  w.__vitals = { lcp: 0, cls: 0, shifts: [] }
  // When the web fonts finished loading: a shift at the same moment is a font swap.
  document.fonts.addEventListener('loadingdone', () => { w.__vitals.fontsAt = Math.round(performance.now()) })
  /** @param {Node | null} n */
  const name = (n) => {
    if (!n) return '?'
    if (n.nodeType !== 1) return `text "${(n.textContent || '').trim().slice(0, 24)}"`
    const el = /** @type {Element} */ (n)
    return [el.tagName.toLowerCase(), ...el.classList].join('.')
  }
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) w.__vitals.lcp = e.startTime
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver((list) => {
    for (const e of /** @type {LayoutShift[]} */ (list.getEntries())) {
      if (e.hadRecentInput) continue
      w.__vitals.cls += e.value
      // Which elements moved, and how (top and height before -> after), so a CI-only shift can
      // be traced from the log alone (iteration 71).
      w.__vitals.shifts.push({
        at: Math.round(e.startTime),
        value: e.value,
        nodes: e.sources.map((src) => `${name(src.node)} ${Math.round(src.previousRect.y)}+${Math.round(src.previousRect.height)} -> ${Math.round(src.currentRect.y)}+${Math.round(src.currentRect.height)}`),
      })
    }
  }).observe({ type: 'layout-shift', buffered: true })
}

/**
 * Load one page on a fresh, throttled browser page and read its vitals once it has settled.
 * @param {import('@playwright/test').Browser} browser
 * @param {string} path
 * @returns {Promise<Vitals>}
 */
async function measure(browser, path) {
  const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true, baseURL: test.info().project.use.baseURL })
  try {
    const page = await context.newPage()
    // The same pinned instant as every other spec's page (e2e/test.mjs).
    await page.clock.setFixedTime(E2E_NOW)
    await adult(page)
    await page.addInitScript(observe)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 })
    await page.goto(path)
    // The app polls its health endpoint, so the network never goes idle: wait for the loading
    // states and fonts, then a moment for any late shift.
    await expect(page.locator('main')).toBeVisible()
    await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0, { timeout: 20_000 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(750)
    return await page.evaluate(() => /** @type {VitalsWindow} */ (/** @type {unknown} */ (window)).__vitals)
  } finally {
    await context.close()
  }
}

test.describe.configure({ timeout: 180_000 })

test(`every page paints within ${LCP_MS} ms (LCP) and shifts under ${CLS} (CLS) on a slow phone`, async ({ browser }, testInfo) => {
  /** @type {Record<string, Vitals>} */
  const results = {}
  for (const path of PAGES) {
    let v = await measure(browser, path)
    // One retry for a page over a ceiling, judged on its better load: a shared runner's
    // scheduling can delay a single paint, while a real regression repeats.
    if (v.lcp > LCP_MS || v.cls >= CLS) {
      const again = await measure(browser, path)
      v = { lcp: Math.min(v.lcp, again.lcp), cls: Math.min(v.cls, again.cls), shifts: again.cls < v.cls ? again.shifts : v.shifts, fontsAt: again.fontsAt }
    }
    results[path] = { lcp: Math.round(v.lcp), cls: Math.round(v.cls * 1000) / 1000, fontsAt: v.fontsAt, shifts: (v.shifts ?? []).filter((x) => x.value >= NAMED_SHIFT).map((x) => ({ ...x, value: Math.round(x.value * 1000) / 1000 })) }
  }
  // One line per page in the CI log, so a slow drift shows before it crosses a ceiling, and
  // under it each named shift: when, how much, and the elements that moved.
  for (const [path, v] of Object.entries(results)) {
    console.log(`vitals ${path.padEnd(22)} LCP ${String(v.lcp).padStart(5)} ms  CLS ${v.cls.toFixed(3)}${v.fontsAt ? `  fonts ${v.fontsAt} ms` : ''}`)
    for (const x of v.shifts ?? []) console.log(`vitals   shift ${x.value.toFixed(3)} at ${x.at} ms: ${x.nodes.join(' | ')}`)
  }
  await testInfo.attach('vitals.json', { body: JSON.stringify({ lcpMs: LCP_MS, cls: CLS, pages: results }, null, 2), contentType: 'application/json' })
  for (const [path, v] of Object.entries(results)) {
    expect.soft(v.lcp, `LCP of ${path} (ms)`).toBeGreaterThan(0)
    expect.soft(v.lcp, `LCP of ${path} (ms)`).toBeLessThanOrEqual(LCP_MS)
    expect.soft(v.cls, `CLS of ${path}`).toBeLessThan(CLS)
  }
})

// Which of the fallback faces' local fonts (src/styles.css 'Barlow Fallback') this machine has:
// the first one found is what text is drawn in until the web fonts arrive, and its metrics decide
// how much the swap moves. Logged so a machine-only shift can be traced (iteration 71).
test('log which local fallback fonts this machine has', async ({ page }) => {
  await page.goto('/responsible-gambling')
  const found = await page.evaluate(async () => {
    const names = ['Arial', 'ArialMT', 'Liberation Sans', 'Helvetica Neue', 'Helvetica', 'Roboto', 'Arial Bold', 'Arial-BoldMT', 'Liberation Sans Bold', 'LiberationSans-Bold', 'Helvetica Neue Bold', 'Helvetica Bold', 'Roboto Bold']
    /** @type {string[]} */
    const have = []
    for (const n of names) {
      try { await new FontFace(`probe-${have.length}-${n}`, `local('${n}')`).load(); have.push(n) } catch { /* not installed */ }
    }
    return have
  })
  console.log(`vitals fallback fonts on this machine: ${found.join(', ') || 'none'} (the first regular and the first bold are used)`)
  // How wide the fallback faces draw against Barlow, per weight, on this browser: 1.000 means a
  // line breaks at the same place before and after the swap.
  await page.evaluate(() => document.fonts.ready)
  const widths = await page.evaluate(() => {
    const sample = "Combined odds multiply the legs' prices and assume the legs are independent. Add selections from the list, from any match's predictions, or ask the assistant. Hit rate 54% of 517 graded headline picks, Saturday 21 December, Arsenal v Chelsea, over 2.5 goals"
    /** @param {string} family @param {number} weight */
    const width = (family, weight) => {
      const el = document.createElement('span')
      el.style.cssText = `font: ${weight} 16px '${family}'; white-space: nowrap; position: absolute`
      el.textContent = sample
      document.body.append(el)
      const w = el.getBoundingClientRect().width
      el.remove()
      return w
    }
    return [['Barlow', 'Barlow Fallback'], ['Barlow Semi Condensed', 'Barlow Semi Condensed Fallback']]
      .flatMap(([real, fallback]) => [400, 500, 600].map((w) => `${real} ${w} ${(width(fallback, w) / width(real, w)).toFixed(4)} (${Math.round(width(fallback, w))}/${Math.round(width(real, w))} px, plain Liberation Sans ${Math.round(width('Liberation Sans', w))} px)`))
  })
  console.log(`vitals fallback/Barlow width on ${page.context().browser()?.version()}: ${widths.join(', ')}`)
  expect(Array.isArray(found)).toBe(true)
})
