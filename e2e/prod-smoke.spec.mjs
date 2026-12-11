// S-02: read-only smoke test of production (`npm run smoke:prod`; SMOKE_URL to point it
// elsewhere). Not part of `npm run e2e`: playwright.config.mjs ignores this file and
// playwright.smoke.config.mjs runs only it. Page loads and GETs only: no sign-in, no writes.
import { test, expect } from '@playwright/test'
import { PUBLIC_PAGES, SMOKE_WIDTHS, pageProblems, healthProblems, confirmAge } from './smoke.mjs'

test('/api/health is ok and no service-level objective is missed', async ({ request, baseURL }) => {
  const res = await request.get(new URL('/api/health', baseURL).href)
  expect(healthProblems(res.status(), await res.json().catch(() => null))).toEqual([])
})

test('the site sends its security headers, Permissions-Policy included (S-12)', async ({ request, baseURL }) => {
  const h = (await request.get(baseURL + '/')).headers()
  for (const name of ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'permissions-policy']) expect(h[name], name).toBeTruthy()
})

for (const width of SMOKE_WIDTHS) {
  for (const path of PUBLIC_PAGES) {
    test(`${path} at ${width} px: no console error, failed request or overflow`, async ({ page, context, baseURL }) => {
      await confirmAge(context)
      expect(await pageProblems(page, baseURL, path, { width })).toEqual([])
    })
  }
}
