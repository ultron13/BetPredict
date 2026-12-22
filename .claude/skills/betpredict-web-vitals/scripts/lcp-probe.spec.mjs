// Temporary probe (betpredict-web-vitals skill): copy to e2e/zz-lcp.spec.mjs and add |zz-lcp to
// the vitals project's testMatch for one run. Prints every LCP candidate with its element.
import { test, expect } from './test.mjs'
import { E2E_NOW } from './now.mjs'
import { adult } from './helpers.mjs'

const PATHS = ['/builder']
const RUNS = 3
test.describe.configure({ timeout: 180_000 })

for (const path of PATHS) test(`lcp ${path}`, async ({ browser }) => {
  for (let run = 0; run < RUNS; run++) {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true, baseURL: test.info().project.use.baseURL })
    const page = await context.newPage()
    await page.clock.setFixedTime(E2E_NOW)
    await adult(page)
    await page.addInitScript(() => {
      const w = /** @type {Window & { __l?: Array<{ t: number, el: string, size: number }> }} */ (window)
      w.__l = []
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) {
          const x = /** @type {PerformanceEntry & { element?: Element | null, size: number }} */ (e)
          const el = x.element
          w.__l?.push({ t: Math.round(e.startTime), size: x.size, el: el ? `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent || '').trim().slice(0, 40)}"` : '?' })
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true })
    })
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 })
    await page.goto(path)
    await expect(page.locator('main')).toBeVisible()
    await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0, { timeout: 20_000 })
    await page.waitForTimeout(750)
    const lcp = await page.evaluate(() => /** @type {Window & { __l?: unknown[] }} */ (window).__l)
    console.log(`=== ${path} run ${run}: ${JSON.stringify(lcp)}`)
    await context.close()
  }
})
