// S-13 (B-39): performance budgets. `npm run budget` checks the built bundle against
// config/budgets.json and exits 1 when the main JS chunk or the stylesheet is over budget,
// raw or gzipped (verify and CI run it after the build). The live slate is checked by the
// production smoke test with `slateProblems`. It never changes the budgets: raising one is a
// decision, recorded with its reason.
import { readdir, readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

export const BUDGETS_FILE = fileURLToPath(new URL('../config/budgets.json', import.meta.url))
const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US')
const over = (/** @type {string} */ what, /** @type {number} */ size, /** @type {number} */ budget, gz = false) => `${what} is ${fmt(size)} B${gz ? ' gzipped' : ''}, over its ${fmt(budget)} B budget`

/**
 * config/budgets.json.
 * @typedef {{ rawBytes: number, gzipBytes: number }} SizeBudget
 * @typedef {{ mainJs: SizeBudget, mainCss: SizeBudget, slate: SizeBudget & { rawBytesPerMatch?: number, gzipBytesPerMatch?: number },
 *   api?: { p95Ms?: Record<string, number>, samples?: number } }} Budgets
 */

/** @returns {Promise<Budgets>} */
export async function loadBudgets(file = BUDGETS_FILE) {
  return JSON.parse(await readFile(file, 'utf8'))
}

/** Sizes of a text: raw bytes and gzip at level 9 (what a CDN serves, near enough). */
export const sizes = (/** @type {Buffer | string} */ buf) => ({ rawBytes: buf.length, gzipBytes: gzipSync(buf, { level: 9 }).length })

/** What is over budget in a built `dist` directory (the entry chunk `assets/index-*.js` and its CSS). */
/** @param {string} distDir @param {Budgets} budgets */
export async function bundleProblems(distDir, budgets) {
  const files = await readdir(join(distDir, 'assets')).catch(() => /** @type {string[]} */ ([]))
  /** @type {string[]} */
  const problems = []
  /** @type {Array<['mainJs' | 'mainCss', string, string]>} */
  const kinds = [['mainJs', '.js', 'main JS'], ['mainCss', '.css', 'main CSS']]
  for (const [key, ext, label] of kinds) {
    const name = files.find((f) => f.startsWith('index-') && f.endsWith(ext))
    if (!name) { problems.push(`no ${label} ${ext === '.js' ? 'chunk' : 'file'} (assets/index-*${ext}): run the build first`); continue }
    const s = sizes(await readFile(join(distDir, 'assets', name)))
    if (s.rawBytes > budgets[key].rawBytes) problems.push(over(`${label} ${name}`, s.rawBytes, budgets[key].rawBytes))
    if (s.gzipBytes > budgets[key].gzipBytes) problems.push(over(`${label} ${name}`, s.gzipBytes, budgets[key].gzipBytes, true))
  }
  return problems
}

/** The p-th percentile (0-100) of `ms` by the nearest-rank method; null for no samples. @param {number[]} ms @param {number} p */
export function percentile(ms, p) {
  const v = [...ms].filter(Number.isFinite).sort((a, b) => a - b)
  if (!v.length) return null
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))]
}

/**
 * B-39: what is over the API latency budget. `samples` maps a route to its response times in
 * ms (one sequential GET each); a route with no budget is ignored, one with no samples fails.
 * @param {Record<string, number[]>} samples @param {Pick<Budgets, 'api'>} budgets
 */
export function latencyProblems(samples, budgets) {
  /** @type {string[]} */
  const problems = []
  for (const [route, budget] of Object.entries(budgets.api?.p95Ms ?? {})) {
    const p95 = percentile(samples[route] ?? [], 95)
    if (p95 == null) problems.push(`${route}: no successful response to time`)
    else if (p95 > budget) problems.push(`${route} p95 is ${Math.round(p95)} ms, over its ${budget} ms budget`)
  }
  return problems
}

/** How many matches a slate body lists, across its sports (0 when it lists none). */
export const slateMatchCount = (/** @type {{ sports?: unknown } | null | undefined} */ body) => (Array.isArray(body?.sports)
  ? body.sports.reduce((/** @type {number} */ n, /** @type {{ matches?: unknown } | null} */ s) => n + (Array.isArray(s?.matches) ? s.matches.length : 0), 0)
  : 0)

/**
 * What is over budget in a slate response of these sizes. A slate's size follows the day's
 * match count, so each cap is the larger of the fixed floor and `perMatch × matches`: a busy
 * day passes, while growth per match (a new per-match field, tickets doubled) still fails.
 * @param {{ rawBytes: number, gzipBytes: number, matches?: number }} size @param {Pick<Budgets, 'slate'>} budgets
 */
export function slateProblems({ rawBytes, gzipBytes, matches = 0 }, budgets) {
  const b = budgets.slate
  const cap = (/** @type {number} */ floor, /** @type {number | undefined} */ perMatch) => Math.max(floor, (perMatch ?? 0) * matches)
  const rawCap = cap(b.rawBytes, b.rawBytesPerMatch)
  const gzCap = cap(b.gzipBytes, b.gzipBytesPerMatch)
  const note = (/** @type {number} */ c, /** @type {number} */ floor) => (c > floor ? ` (${fmt(matches)} matches)` : '')
  return [
    ...(rawBytes > rawCap ? [over('/api/slate', rawBytes, rawCap) + note(rawCap, b.rawBytes)] : []),
    ...(gzipBytes > gzCap ? [over('/api/slate', gzipBytes, gzCap, true) + note(gzCap, b.gzipBytes)] : []),
  ]
}

export async function run({ distDir = 'dist', budgetsFile = BUDGETS_FILE, log = console.log } = {}) {
  const problems = await bundleProblems(distDir, await loadBudgets(budgetsFile))
  for (const p of problems) log(`budget: ${p}`)
  if (!problems.length) log('budget: the main JS and CSS are within their budgets (config/budgets.json)')
  return problems.length ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await run()
