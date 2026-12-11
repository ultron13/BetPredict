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
const fmt = (n) => n.toLocaleString('en-US')
const over = (what, size, budget, gz = false) => `${what} is ${fmt(size)} B${gz ? ' gzipped' : ''}, over its ${fmt(budget)} B budget`

export async function loadBudgets(file = BUDGETS_FILE) {
  return JSON.parse(await readFile(file, 'utf8'))
}

/** Sizes of a text: raw bytes and gzip at level 9 (what a CDN serves, near enough). */
export const sizes = (buf) => ({ rawBytes: buf.length, gzipBytes: gzipSync(buf, { level: 9 }).length })

/** What is over budget in a built `dist` directory (the entry chunk `assets/index-*.js` and its CSS). */
export async function bundleProblems(distDir, budgets) {
  const files = await readdir(join(distDir, 'assets')).catch(() => [])
  const problems = []
  for (const [key, ext, label] of [['mainJs', '.js', 'main JS'], ['mainCss', '.css', 'main CSS']]) {
    const name = files.find((f) => f.startsWith('index-') && f.endsWith(ext))
    if (!name) { problems.push(`no ${label} ${ext === '.js' ? 'chunk' : 'file'} (assets/index-*${ext}): run the build first`); continue }
    const s = sizes(await readFile(join(distDir, 'assets', name)))
    if (s.rawBytes > budgets[key].rawBytes) problems.push(over(`${label} ${name}`, s.rawBytes, budgets[key].rawBytes))
    if (s.gzipBytes > budgets[key].gzipBytes) problems.push(over(`${label} ${name}`, s.gzipBytes, budgets[key].gzipBytes, true))
  }
  return problems
}

/** What is over budget in a slate response of these sizes. */
export function slateProblems({ rawBytes, gzipBytes }, budgets) {
  const b = budgets.slate
  return [
    ...(rawBytes > b.rawBytes ? [over('/api/slate', rawBytes, b.rawBytes)] : []),
    ...(gzipBytes > b.gzipBytes ? [over('/api/slate', gzipBytes, b.gzipBytes, true)] : []),
  ]
}

export async function run({ distDir = 'dist', budgetsFile = BUDGETS_FILE, log = console.log } = {}) {
  const problems = await bundleProblems(distDir, await loadBudgets(budgetsFile))
  for (const p of problems) log(`budget: ${p}`)
  if (!problems.length) log('budget: the main JS and CSS are within their budgets (config/budgets.json)')
  return problems.length ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await run()
