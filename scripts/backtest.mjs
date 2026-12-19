#!/usr/bin/env node
// Walk-forward backtest of the fitted Dixon–Coles model against the closing market (backlog A8),
// on football-data.co.uk seasons already downloaded by `npm run history:load` (A6).
//
//   npm run backtest -- [--div E0,SP1] [--xi 0.002 | --xi 0,0.002,0.005] [--sparse prior|abstain] [--dir PATH]
//
// Per division: ξ is tuned on every season but the last (A7), then the model and Pinnacle's
// de-margined closing 1X2 are scored on the last season only: log loss, RPS, Brier, skill and a
// Diebold–Mariano test. The verdict says whether the model may move away from the market.
// It reads files only and never fetches. The report is written beside the files
// (backtest-YYYY-MM-DD.json, mode 600): derived statistics, credited to football-data.co.uk.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FDUK_DIR, parseFootballDataCsv } from './lib/data/football-data-uk.mjs'
import { XI_GRID, toGames, backtestDivision, verdict } from './lib/models/dc-walkforward.mjs'

/** @param {string[]} argv */
export function parseArgs(argv) {
  const out = { divs: /** @type {string[] | null} */ (null), grid: XI_GRID, sparse: /** @type {'prior' | 'abstain'} */ ('prior'), dir: FDUK_DIR }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (!['--div', '--xi', '--dir', '--sparse'].includes(flag)) throw new RangeError(`unknown option ${flag}`)
    const val = argv[++i]
    if (val === undefined) throw new RangeError(`${flag} needs a value`)
    if (flag === '--div') out.divs = val.split(',').map((d) => d.trim().toUpperCase()).filter(Boolean)
    else if (flag === '--dir') out.dir = val
    else if (flag === '--sparse') {
      if (val !== 'prior' && val !== 'abstain') throw new RangeError(`--sparse wants prior or abstain, not "${val}"`)
      out.sparse = val
    }
    else {
      const grid = val.split(',').map(Number)
      if (grid.some((x) => !Number.isFinite(x) || x < 0 || x > 0.05)) throw new RangeError(`--xi wants decay rates per day between 0 and 0.05, not "${val}"`)
      out.grid = grid
    }
  }
  return out
}

/**
 * The season CSVs in `dir`, by division: { E0: [[2023, 'E0-2324.csv'], …] }, oldest first.
 * @param {string} dir
 * @returns {Promise<Record<string, Array<[number, string]>>>}
 */
export async function listFiles(dir) {
  let names
  try { names = await readdir(dir) } catch { return {} }
  /** @type {Record<string, Array<[number, string]>>} */
  const out = {}
  for (const n of names.sort()) {
    const m = /^([A-Z]{1,3}\d?)-(\d{2})(\d{2})\.csv$/.exec(n)
    if (!m) continue
    const y = Number(m[2])
    const season = (y >= 93 ? 1900 : 2000) + y
    ;(out[m[1]] ??= []).push([season, n])
  }
  for (const d of Object.keys(out)) out[d].sort((a, b) => a[0] - b[0])
  return out
}

// '—' for a season or score the report does not have (none once a match is scored).
const label = (/** @type {number | undefined} */ s) => (s == null ? '—' : `${s}/${String((s + 1) % 100).padStart(2, '0')}`)
const f4 = (/** @type {number | null} */ x) => (x == null ? '—' : x.toFixed(4))

/** @param {{ argv?: string[], now?: Date, log?: Pick<Console, 'log' | 'warn' | 'error'> }} [opts] */
export async function run({ argv = process.argv.slice(2), now = new Date(), log = console } = {}) {
  let args
  try { args = parseArgs(argv) } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log.error(`[backtest] ${msg}`)
    return { error: msg }
  }
  const files = await listFiles(args.dir)
  const divs = args.divs ?? Object.keys(files)
  const missing = divs.filter((d) => !files[d])
  if (!divs.length || missing.length === divs.length) {
    const error = `no football-data.co.uk files${missing.length ? ` for ${missing.join(', ')}` : ''} in ${args.dir}: run \`npm run history:load\` first`
    log.error(`[backtest] ${error}`)
    return { error }
  }
  /** @type {Record<string, object>} */
  const divisions = {}
  for (const div of divs) {
    if (!files[div]) { log.warn(`[backtest] ${div}: no files, skipped`); continue }
    try {
      /** @type {import('./lib/data/football-data-uk.mjs').FdukRow[]} */
      const rows = []
      for (const [, name] of files[div]) rows.push(...parseFootballDataCsv(await readFile(join(args.dir, name), 'utf8')))
      const r = backtestDivision(toGames(rows), { grid: args.grid, sparse: args.sparse })
      const v = verdict(r.test)
      divisions[div] = { ...r, verdict: v, ...(r.pool ? { poolVerdict: verdict(r.pool) } : {}) }
      const t = r.test
      log.log(`[backtest] ${div}: ξ ${r.xi}, test season ${label(r.testSeason)}, ${t.n} matches scored (${t.skipped} skipped)`)
      if (t.n) log.log(`[backtest]   log loss model ${f4(t.model.logLoss)} vs market ${f4(t.market.logLoss)}; RPS ${f4(t.model.rps)} vs ${f4(t.market.rps)}; Brier ${f4(t.model.brier)} vs ${f4(t.market.brier)}`)
      log.log(`[backtest]   ${v}`)
      // M-31: the 50/50 model–market pool against the same market.
      if (r.pool?.n) log.log(`[backtest]   50/50 blend: log loss ${f4(r.pool.model.logLoss)} vs market ${f4(r.pool.market.logLoss)}; ${verdict(r.pool).replace(/^model beats/, 'the blend beats')}`)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      log.warn(`[backtest] ${div}: ${msg}`)
      divisions[div] = { error: msg }
    }
  }
  const report = { source: 'Results and closing odds: football-data.co.uk', createdAt: now.toISOString(), grid: args.grid, divisions }
  const file = join(args.dir, `backtest-${now.toISOString().slice(0, 10)}.json`)
  await writeFile(file, JSON.stringify(report, null, 2), { mode: 0o600 })
  log.log(`[backtest] report: ${file}`)
  return report
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((r) => { if ('error' in r) process.exitCode = 1 })
}
/* v8 ignore stop */
