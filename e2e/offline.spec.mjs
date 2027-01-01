// Iteration 148: installed or not, BetPredict opens without a connection and says its matches are old.
import http from 'node:http'
import { test, expect } from './test.mjs'
import { adult, newAccount, register, signIn } from './helpers.mjs'
import { ADMIN } from './server.mjs'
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
  await page.getByRole('button', { name: /: show (all \d+ predictions|1 prediction)$/ }).first().click()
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

/** How many answers the offline worker holds. @param {import('@playwright/test').Page} page */
const savedMatches = (page) => page.evaluate(async () => (await caches.has('bp-matches') ? (await (await caches.open('bp-matches')).keys()).length : 0))

test('starting a break deletes the matches saved on the device (iteration 203)', async ({ page, context }) => {
  await ready(page)
  await expect.poll(() => savedMatches(page)).toBeGreaterThan(0)
  await register(page, newAccount())
  const status = await page.evaluate(async () => (await fetch('/api/auth/self-exclusion', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict' }, body: JSON.stringify({ period: '24h', confirm: true }),
  })).status)
  expect(status).toBe(200)
  await page.goto(line.url + '/predictions')
  await expect(page.getByRole('main')).toContainText(/break/i)
  await expect.poll(() => savedMatches(page)).toBe(0)
  line.cut()
  await context.setOffline(true)
  await page.goto(line.url + '/predictions')
  await expect(page.getByRole('main')).toContainText(/break/i)
  await expect(page.locator('.match')).toHaveCount(0)
  expect(await savedMatches(page)).toBe(0)
})

test('a break holds offline too', async ({ page, context }) => {
  await ready(page)
  line.cut()
  await context.setOffline(true)
  await page.addInitScript((until) => window.localStorage.setItem('betpredict.break', until), new Date(Date.now() + 7 * 86_400_000).toISOString())
  await page.goto(line.url + '/predictions')
  await expect(page.getByRole('main')).toContainText(/break/i)
  // Neither the saved matches nor any sign of them shows, in search either (iteration 190), and they are deleted (203).
  await expect.poll(() => savedMatches(page)).toBe(0)
  await page.waitForTimeout(500)
  await expect(page.getByRole('banner').getByText(/Offline|Updated/)).toHaveCount(0)
  await expect(page.getByText('You are offline.')).toHaveCount(0)
  await expect(page.locator('.match')).toHaveCount(0)
  await page.getByRole('button', { name: 'Search pages, actions and teams' }).click()
  const dialog = page.getByRole('dialog', { name: 'Command palette' })
  await dialog.getByRole('combobox').fill('celt')
  await expect(dialog.getByText(/^You are taking a break until/)).toBeVisible()
  await expect(dialog.getByRole('option')).toHaveCount(0)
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

test('a notice sent while the site is closed is asked for, kept with the account and shown (iteration 151)', async ({ page, context }) => {
  await context.grantPermissions(['notifications'], { origin: line.url })
  // No push service can be reached from a test: the browser's subscription is made up, the rest is real.
  await page.addInitScript(() => {
    const point = { x: 'BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU', auth: 'AAAAAAAAAAAAAAAAAAAAAA' }
    const endpoint = 'https://fcm.googleapis.com/fcm/send/e2e'
    PushManager.prototype.subscribe = async () => /** @type {PushSubscription} */ (/** @type {unknown} */ ({ endpoint, toJSON: () => ({ endpoint, keys: { p256dh: point.x, auth: point.auth } }) }))
  })
  await ready(page)
  await signIn(page, ADMIN)
  await page.goto(`${line.url}/accumulators`)
  const closed = page.getByRole('checkbox', { name: 'Also notify this device when BetPredict is closed' })
  await expect(closed).toHaveCount(0)
  await page.getByRole('checkbox', { name: /when the day's accumulators are posted/ }).check()
  await expect(closed).not.toBeChecked()
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/push/device'))
  await closed.click()
  expect((await saved).status()).toBe(204)
  await expect(closed).toBeChecked()
  expect(await axeViolations(page)).toEqual([])

  // Delivered to the real worker, as a push service would. What it asks the browser to show is read
  // there: CI's headless browser has no notifications to list.
  const worker = context.serviceWorkers()[0]
  if (!worker) throw new Error('the offline worker is not running')
  await worker.evaluate(() => {
    const at = /** @type {{ asked: unknown[], registration: ServiceWorkerRegistration }} */ (/** @type {unknown} */ (self))
    const show = at.registration.showNotification.bind(at.registration)
    at.asked = []
    at.registration.showNotification = (title, o) => { at.asked.push([title, o?.body, o?.data.url]); return show(title, o) }
  })
  const cdp = await context.newCDPSession(page)
  /** @type {string} */
  const registrationId = await new Promise((found) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => { if (registrations[0]) found(registrations[0].registrationId) })
    cdp.send('ServiceWorker.enable')
  })
  const message = { title: 'Arsenal v Chelsea', body: 'A match you follow starts at 13:00.', url: '/predictions', tag: 'matches' }
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: line.url, registrationId, data: JSON.stringify(message) })
  await expect.poll(() => worker.evaluate(() => /** @type {{ asked: unknown[] }} */ (/** @type {unknown} */ (self)).asked)).toEqual([[message.title, message.body, message.url]])
})
