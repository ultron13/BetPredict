// Iteration 148: installed or not, BetPredict opens without a connection and says its matches are old.
import http from 'node:http'
import { test, expect } from './test.mjs'
import { adult } from './helpers.mjs'
import { axeViolations } from './axe.mjs'

// Playwright's own offline switch does not reach the worker's requests, so the site is opened
// through a relay that can really be cut.
/** @param {string} baseURL */
async function openLine(baseURL) {
  const target = new URL(baseURL)
  let up = true
  const relay = http.createServer((req, res) => {
    if (!up) return void req.socket.destroy()
    const out = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
      // The browser may reuse an answer for 30 seconds, which would be neither offline nor saved.
      res.writeHead(r.statusCode ?? 502, { ...r.headers, ...(req.url?.startsWith('/api') ? { 'cache-control': 'no-store' } : {}) })
      r.pipe(res)
    })
    out.on('error', () => res.destroy())
    req.pipe(out)
  })
  await new Promise((done) => { relay.listen(0, 'localhost', () => done(null)) })
  return {
    url: `http://localhost:${/** @type {import('node:net').AddressInfo} */ (relay.address()).port}`,
    cut: () => { up = false; relay.closeAllConnections() },
    mend: () => { up = true },
    close: () => { relay.close(); relay.closeAllConnections() },
  }
}
/** @type {Awaited<ReturnType<typeof openLine>>} */
let line
test.beforeEach(async ({ baseURL }) => { line = await openLine(/** @type {string} */ (baseURL)) })
test.afterEach(() => line.close())
test.use({ serviceWorkers: 'allow', viewport: { width: 375, height: 740 } })
/** Opens the site and waits until the offline worker is in charge of the page. */
const ready = async (page) => {
  await adult(page)
  await page.goto(line.url)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20_000 })
}

test('opens offline with the saved matches, on any page, and goes back to live ones', async ({ page, context }) => {
  await ready(page)
  await expect(page.getByText('You are offline.')).toHaveCount(0)
  line.cut()
  await context.setOffline(true)
  await page.goto(line.url + '/predictions')
  await expect(page.getByRole('heading', { level: 1, name: 'Predictions' })).toBeVisible()
  await expect(page.getByText('You are offline.')).toBeVisible()
  await expect(page.getByRole('banner').getByText('Offline')).toBeVisible()
  await page.getByRole('button', { name: /^Show all \d+ predictions$/ }).first().click()
  await expect(page.getByRole('table', { name: /^All predictions/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  expect(await axeViolations(page)).toEqual([])
  // Support information needs no matches and no connection.
  await page.goto(line.url + '/responsible-gambling')
  await expect(page.getByRole('heading', { level: 1, name: 'Responsible gambling' })).toBeVisible()
  await page.goto(line.url + '/')
  await expect(page.getByText('You are offline.')).toBeVisible()
  line.mend()
  await context.setOffline(false)
  await expect(page.getByText('You are offline.')).toHaveCount(0)
})

test('a break holds offline too', async ({ page, context }) => {
  await ready(page)
  line.cut()
  await context.setOffline(true)
  await page.addInitScript((until) => window.localStorage.setItem('betpredict.break', until), new Date(Date.now() + 7 * 86_400_000).toISOString())
  await page.goto(line.url + '/predictions')
  await expect(page.getByRole('main')).toContainText(/break/i)
  // The saved matches are in by now (the top bar says so): neither they nor their notice show.
  await expect(page.getByRole('banner').getByText('Offline')).toBeVisible()
  await expect(page.getByText('You are offline.')).toHaveCount(0)
  await expect(page.locator('.match')).toHaveCount(0)
})

test('the browser finds an installable app, and it is offered in the menu, not over the page', async ({ page }) => {
  await adult(page)
  await page.goto('/')
  const cdp = await page.context().newCDPSession(page)
  const { errors, url } = await cdp.send('Page.getAppManifest')
  expect(url).toContain('/manifest.webmanifest')
  expect(errors).toEqual([])
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { document.title = 'asked' } })))
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: 'Install the app' }).click()
  await expect(page).toHaveTitle('asked')
})
