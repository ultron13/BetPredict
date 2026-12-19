// S-02: proves the production smoke checks (e2e/smoke.mjs) catch each fault they are for, and
// pass a clean page. A throwaway local server serves one page per fault; nothing touches
// production. Runs in the normal `npm run e2e` (TEST.md S02-2).
import { test, expect } from './test.mjs'
import http from 'node:http'
import { pageProblems, healthProblems } from './smoke.mjs'

const html = (body) => `<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><h1>t</h1>${body}</body></html>`
const PAGES = {
  '/clean': [200, html('<p>fine</p><script>fetch("/data")</script>')],
  '/console': [200, html('<script>console.error("boom")</script>')],
  '/uncaught': [200, html('<script>throw new Error("kaboom")</script>')],
  '/http404': [200, html('<script>fetch("/missing")</script>')],
  '/dropped': [200, html('<script>fetch("/drop").catch(() => {})</script>')],
  '/wide': [200, html('<div style="width:900px">too wide</div>')],
  '/broken': [500, html('<p>server error</p>')],
  '/data': [200, '{}'],
  '/health-ok': [200, JSON.stringify({ status: 'ok', slo: { status: 'warn', objectives: { slate: { status: 'warn' } } } })],
  '/health-breach': [200, JSON.stringify({ status: 'ok', slo: { status: 'breach', objectives: { slate: { status: 'ok' }, settlement: { status: 'breach' } } } })],
  '/health-down': [503, JSON.stringify({ status: 'degraded', redis: false })],
}

let server
let base
test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/drop') return req.socket.destroy() // the connection dies: a failed request
    const [status, body] = PAGES[req.url] ?? [404, 'not found']
    res.writeHead(status, { 'content-type': body.startsWith('<') ? 'text/html' : 'application/json' })
    res.end(body)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
})
test.afterAll(() => new Promise((resolve) => server.close(resolve)))

test('S02-2 the smoke checks pass a clean page and catch each page fault', async ({ page }) => {
  expect(await pageProblems(page, base, '/clean', { width: 375 })).toEqual([])
  /** @type {Array<[string, number, RegExp]>} */
  const cases = [
    ['/console', 1280, /^console error: boom/],
    ['/uncaught', 1280, /^uncaught: kaboom/],
    ['/http404', 1280, /^HTTP 404: GET \/missing/],
    ['/dropped', 1280, /^request failed: GET \/drop /],
    ['/wide', 375, /^wider than the 375 px viewport by \d+ px/],
    ['/broken', 1280, /^document 500: \/broken/],
  ]
  for (const [path, width, want] of cases) {
    const p = await page.context().newPage()
    const problems = await pageProblems(p, base, path, { width })
    expect(problems, path).toContainEqual(expect.stringMatching(want))
    await p.close()
  }
  // The overflow check is for phone widths: the same wide page is fine at 1280.
  expect(await pageProblems(await page.context().newPage(), base, '/wide', { width: 1280 })).toEqual([])
})

test('S02-2 the health check passes ok and warn, and fails on a breach or a down store', async ({ request }) => {
  const check = async (path) => { const r = await request.get(base + path); return healthProblems(r.status(), await r.json()) }
  expect(await check('/health-ok')).toEqual([])
  expect(await check('/health-breach')).toEqual(['service-level objective missed: settlement'])
  expect(await check('/health-down')).toEqual(['/api/health answered 503', '/api/health status is "degraded"'])
})
