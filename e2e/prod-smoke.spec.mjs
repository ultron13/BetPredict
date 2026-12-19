// S-02: read-only smoke test of production (`npm run smoke:prod`; SMOKE_URL to point it
// elsewhere). Not part of `npm run e2e`: playwright.config.mjs ignores this file and
// playwright.smoke.config.mjs runs only it. Page loads and GETs only: no sign-in, no writes.
import { test, expect } from '@playwright/test'
import { gunzipSync } from 'node:zlib'
import http from 'node:http'
import https from 'node:https'
import { PUBLIC_PAGES, SMOKE_WIDTHS, pageProblems, healthProblems, confirmAge } from './smoke.mjs'
import { loadBudgets, slateProblems, slateMatchCount, latencyProblems } from '../scripts/check-budgets.mjs'

test('/api/health is ok and no service-level objective is missed', async ({ request, baseURL }) => {
  const res = await request.get(new URL('/api/health', baseURL).href)
  expect(healthProblems(res.status(), await res.json().catch(() => null))).toEqual([])
})

test('the site sends its security headers, Permissions-Policy included (S-12)', async ({ request, baseURL }) => {
  const h = (await request.get(baseURL + '/')).headers()
  for (const name of ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'permissions-policy']) expect(h[name], name).toBeTruthy()
})

test('/api/slate is within its size budget (S-13, config/budgets.json)', async ({ baseURL }) => {
  // fetch and Playwright both decompress, so read the bytes the network carries with node:http(s).
  const url = new URL('/api/slate?legs=packed', baseURL) // what the app downloads
  const { body, encoding } = await new Promise((resolve, reject) => {
    const get = url.protocol === 'https:' ? https.get : http.get
    get(url, { headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c)).on('end', () => resolve({ body: Buffer.concat(chunks), encoding: res.headers['content-encoding'] })).on('error', reject)
    }).on('error', reject)
  })
  const gzipped = encoding === 'gzip'
  const raw = gzipped ? gunzipSync(body) : body
  const matches = slateMatchCount(JSON.parse(raw.toString('utf8')))
  expect(slateProblems({ rawBytes: raw.length, gzipBytes: gzipped ? body.length : raw.length, matches }, await loadBudgets())).toEqual([])
})

test('the public API answers within its latency budget (B-39, config/budgets.json)', async ({ request, baseURL }) => {
  const budgets = await loadBudgets()
  /** @type {Record<string, number[]>} */
  const samples = {}
  // Sequential, a few GETs per route: a light read of production.
  for (const route of Object.keys(budgets.api.p95Ms)) {
    samples[route] = []
    for (let i = 0; i < budgets.api.samples; i++) {
      const t = performance.now()
      const res = await request.get(new URL(route, baseURL).href)
      if (res.ok()) samples[route].push(performance.now() - t)
    }
  }
  expect(latencyProblems(samples, budgets)).toEqual([])
})

for (const width of SMOKE_WIDTHS) {
  for (const path of PUBLIC_PAGES) {
    test(`${path} at ${width} px: no console error, failed request or overflow`, async ({ page, context, baseURL }) => {
      await confirmAge(context)
      expect(await pageProblems(page, baseURL, path, { width })).toEqual([])
    })
  }
}
