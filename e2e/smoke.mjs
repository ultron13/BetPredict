// The production smoke checks (S-02), shared by `e2e/prod-smoke.spec.mjs` (run against
// production with `npm run smoke:prod`) and `e2e/smoke-faults.spec.mjs` (proves, in the normal
// e2e run, that each check fails on the fault it is for). Read-only: page loads and GETs only.

/** Every public page (App.jsx routes without `requires`; /admin only shows its sign-in notice). */
export const PUBLIC_PAGES = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/calls', '/how-we-grade', '/numbers', '/sources', '/source-record?source=sa', '/health']
export const SMOKE_WIDTHS = [1280, 375]
/**
 * The wait before each page. The pages one after another made more API requests than the live
 * site allows one visitor (120 a minute), so on 2026-12-24 the check met its own 429s once
 * answers stopped coming from the CDN. `e2e/smoke-faults.spec.mjs` checks the pace is enough.
 */
export const PAGE_PAUSE_MS = 5_000

/**
 * Loads `path` in `page` and returns what is wrong with it, as short strings (empty: fine):
 * a console error or uncaught exception, a same-origin request that failed or answered
 * 4xx/5xx, a request to another site (iteration 133: BetPredict loads nothing from anyone
 * else, so it needs no consent banner), a non-2xx document, and (at phone widths) content wider than the viewport.
 * An aborted request (`net::ERR_ABORTED`) is not a failure: navigation and unmounts cancel them.
 */
export async function pageProblems(page, baseURL, path, { width = 1280, overflowBelow = 600 } = {}) {
  const origin = new URL(baseURL).origin
  const problems = []
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console error: ${m.text().slice(0, 160)}`) })
  page.on('pageerror', (e) => problems.push(`uncaught: ${e.message.slice(0, 160)}`))
  page.on('request', (q) => {
    const u = new URL(q.url())
    if (/^(?:https?|wss?):$/.test(u.protocol) && u.origin !== origin) problems.push(`request to another site: ${u.origin}${u.pathname.slice(0, 80)}`)
  })
  page.on('requestfailed', (q) => {
    const err = q.failure()?.errorText ?? ''
    if (new URL(q.url()).origin === origin && !err.includes('ERR_ABORTED')) problems.push(`request failed: ${q.method()} ${new URL(q.url()).pathname} ${err}`)
  })
  page.on('response', (r) => {
    if (new URL(r.url()).origin === origin && r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.request().method()} ${new URL(r.url()).pathname}`)
  })
  await page.setViewportSize({ width, height: 800 })
  const res = await page.goto(new URL(path, baseURL).href, { waitUntil: 'networkidle', timeout: 45_000 })
  if (!res || !res.ok()) problems.push(`document ${res?.status() ?? 'no response'}: ${path}`)
  if (width < overflowBelow) {
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (extra > 0) problems.push(`wider than the ${width} px viewport by ${extra} px`)
  }
  return problems
}

/** What is wrong with a `/api/health` answer: not 200, not ok, or an objective missed. */
export function healthProblems(status, body) {
  const problems = []
  if (status !== 200) problems.push(`/api/health answered ${status}`)
  if (body?.status !== 'ok') problems.push(`/api/health status is ${JSON.stringify(body?.status)}`)
  if (body?.slo?.status === 'breach') {
    const missed = Object.entries(body.slo.objectives ?? {}).filter(([, o]) => o?.status === 'breach').map(([k]) => k)
    problems.push(`service-level objective missed: ${missed.join(', ') || 'unknown'}`)
  }
  return problems
}

/** Before any page script: confirm the 18+ notice, as a returning visitor would have. */
export async function confirmAge(context) {
  await context.addInitScript(() => { try { localStorage.setItem('bp.age18', new Date().toISOString()) } catch { /* private mode */ } })
}
