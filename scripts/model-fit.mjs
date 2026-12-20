#!/usr/bin/env node
// Fit the football model for the site (M-11; docs/research/MODEL_WIRING.md §1 and §5).
//
//   npm run model:fit -- [--div E0,SP1] [--xi 0.002 | --xi 0,0.002] [--sparse prior|abstain] [--dir PATH] [--out PATH]
//
// For each division with downloaded football-data.co.uk seasons (`npm run history:load`): the
// A8 backtest (ξ tuned on all seasons but the last, the last held out against the closing
// market), then a final fit on the last WINDOW_DAYS of results with the tuned ξ. Writes
// config/models/football-dc.json: fitted parameters, fit date and the verdict, derived
// statistics only. It reads files only and never fetches. The site uses a division only when
// its verdict is "model" and the fit is fresh (M-12); ship the file in a pull request.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { FDUK_DIR, parseFootballDataCsv } from './lib/data/football-data-uk.mjs'
import { XI_GRID, WINDOW_DAYS, toGames, benchmarkCounts, backtestDivision, verdict, verdictKind, marketForecaster, poolForecaster } from './lib/models/dc-walkforward.mjs'
import { SPARSE_RIDGE } from './lib/models/dc-walkforward.mjs'
import { compareDynamic, dynamicForecaster, dynamicFit, simulateScores, PARAMETRIC_METHOD } from './lib/models/dc-dynamic.mjs'
import { walkForwardBacktest } from './lib/backtest.mjs'
import { fitDC } from './lib/models/dixon-coles.mjs'
import { listFiles } from './backtest.mjs'
import { MODEL_FILE_VERSION, validateModelFile } from '../shared/models/dc-file.mjs'
import { bootstrapFits, BOOTSTRAP_DRAWS } from './lib/models/dc-bootstrap.mjs'

export const DEFAULT_OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'models', 'football-dc.json')

/** @param {string[]} argv */
export function parseArgs(argv) {
  const out = { divs: /** @type {string[] | null} */ (null), grid: XI_GRID, sparse: /** @type {'prior' | 'abstain'} */ ('prior'), dir: FDUK_DIR, out: DEFAULT_OUT }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (!['--div', '--xi', '--dir', '--out', '--sparse'].includes(flag)) throw new RangeError(`unknown option ${flag}`)
    const val = argv[++i]
    if (val === undefined) throw new RangeError(`${flag} needs a value`)
    if (flag === '--div') out.divs = val.split(',').map((d) => d.trim().toUpperCase()).filter(Boolean)
    else if (flag === '--dir') out.dir = val
    else if (flag === '--sparse') {
      if (val !== 'prior' && val !== 'abstain') throw new RangeError(`--sparse wants prior or abstain, not "${val}"`)
      out.sparse = val
    }
    else if (flag === '--out') out.out = val
    else {
      const grid = val.split(',').map(Number)
      if (grid.some((x) => !Number.isFinite(x) || x < 0 || x > 0.05)) throw new RangeError(`--xi wants decay rates per day between 0 and 0.05, not "${val}"`)
      out.grid = grid
    }
  }
  return out
}

/** Six decimals: plenty for a rate on the log scale, and small, readable diffs. */
const r6 = (/** @type {number | null | undefined} */ x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null)
const mapValues = (/** @type {Record<string, number>} */ o, /** @type {(v: number) => number | null} */ f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]))

/** The 50/50 model–market pool's verdict against the market (M-31), in the same terms. */
const poolVerdict = (/** @type {import('./lib/models/dc-walkforward.mjs').BacktestResult} */ p) => ({
  kind: verdictKind(p), text: verdict(p).replace(/^model beats/, 'the 50/50 model–market blend beats'), n: p.n,
  logLossPool: r6(p.model.logLoss), logLossMarket: r6(p.market.logLoss), skill: r6(p.skill.logLoss), dmStat: r6(p.dm?.stat), dmP: r6(p.dm?.p),
})

/**
 * One division's entry: the final fit on the last WINDOW_DAYS of `games` and the verdict. The
 * static fit uses the tuned ξ; the dynamic challenger (M-32) replaces it only when it beat the
 * tuned static model significantly on the test season, and then its own test against the
 * market gives the verdict. `draws` bootstrap refits of the same fit on resampled matches give
 * the model's 95 % probability ranges (scripts/lib/models/dc-bootstrap.mjs); 0 stores none.
 * @param {import('./lib/models/dc-walkforward.mjs').WfGame[]} games
 * @param {ReturnType<typeof backtestDivision>} bt
 * @param {{ dynamic?: boolean, compare?: typeof compareDynamic, sparse?: 'prior' | 'abstain', draws?: number }} [opts]
 */
export function divisionEntry(games, bt, { dynamic = true, compare = compareDynamic, sparse = 'prior', draws = BOOTSTRAP_DRAWS } = {}) {
  const last = games.reduce((m, g) => (g.kickoff > m ? g.kickoff : m), games[0].kickoff)
  const from = new Date(Date.parse(last) - WINDOW_DAYS * 86_400_000).toISOString()
  const recent = games.filter((g) => g.kickoff >= from)
  const cmp = dynamic ? compare(games, { xi: bt.xi }) : null
  let fit
  /** @type {(sample: typeof recent) => import('./lib/models/dc-bootstrap.mjs').Fit} */
  let refit
  let t = bt.test
  let pool = bt.pool
  /** @type {Parameters<typeof bootstrapFits<(typeof recent)[number]>>[3]} */
  let bootOpts = {}
  if (cmp?.adopt) {
    const kappa = cmp.kappa
    fit = dynamicFit(recent, kappa)
    refit = (sample) => dynamicFit(sample, kappa)
    // A filter reads matches one by one, so its refits use simulated seasons, not resampled ones.
    const globals = { intercept: fit.intercept, home: fit.home }
    bootOpts = { resample: (ms, rng) => simulateScores(ms, globals, kappa, rng), method: PARAMETRIC_METHOD }
    const dyn = dynamicForecaster({ kappa: cmp.kappa })
    t = walkForwardBacktest(games, { model: dyn, market: marketForecaster(), from: bt.testFrom })
    pool = walkForwardBacktest(games, { model: poolForecaster(dynamicForecaster({ kappa: cmp.kappa }), marketForecaster()), market: marketForecaster(), from: bt.testFrom })
  } else {
    // M-33: with sparse 'prior', a ridge toward the league average shrinks teams with few matches.
    const toFit = (/** @type {typeof recent} */ gs) => gs.map((g) => ({ date: g.kickoff, home: g.home, away: g.away, hg: g.hg, ag: g.ag }))
    const opts = { xi: bt.xi, ridge: sparse === 'prior' ? SPARSE_RIDGE : 0 }
    fit = fitDC(toFit(recent), opts)
    // Same fit date and team list for every refit: the time weights stay those of the point fit.
    const asOf = fit.asOf, teams = fit.teams
    refit = (sample) => fitDC(toFit(sample), { ...opts, asOf, teams })
  }
  const boot = draws > 0 ? bootstrapFits(recent, refit, fit, { ...bootOpts, draws }) : null
  return {
    fitDate: fit.asOf, xi: cmp?.adopt ? 0 : bt.xi, sparse, matches: recent.length, teams: fit.teams,
    intercept: r6(fit.intercept), home: r6(fit.home), rho: r6(fit.rho),
    attack: mapValues(fit.attack, r6), defence: mapValues(fit.defence, r6),
    ...(boot ? { bootstrap: boot } : {}),
    ...(cmp ? {
      dynamic: {
        adopted: cmp.adopt, kappa: cmp.kappa, n: cmp.test.n,
        logLossDynamic: r6(cmp.test.model.logLoss), logLossStatic: r6(cmp.test.market.logLoss), dmP: r6(cmp.test.dm?.p),
      },
    } : {}),
    verdict: {
      kind: verdictKind(t), text: verdict(t), testSeason: bt.testSeason, n: t.n,
      // Closing odds of the test period: Pinnacle's, or the market average where Pinnacle is gone.
      benchmark: benchmarkCounts(games, bt.testFrom),
      logLossModel: r6(t.model.logLoss), logLossMarket: r6(t.market.logLoss), skill: r6(t.skill.logLoss),
      dmStat: r6(t.dm?.stat), dmP: r6(t.dm?.p),
      ...(pool ? { pool: poolVerdict(pool) } : {}),
    },
  }
}

/**
 * The model file as written: indented JSON, except that each bootstrap refit sits on one line
 * (100 refits a division, one number a line, would make the file about three times larger).
 * @param {unknown} file
 */
export function formatModelFile(file) {
  const text = JSON.stringify(file, (k, v) => (k === 'params' && Array.isArray(v) ? v.map((p) => `@@${JSON.stringify(p)}@@`) : v), 2)
  return `${text.replace(/"@@((?:[^"\\]|\\.)*)@@"/g, (_, s) => JSON.parse(`"${s}"`))}\n`
}

/**
 * @param {{ argv?: string[], now?: Date, log?: Pick<Console, 'log' | 'warn' | 'error'>, draws?: number }} [opts]
 *   `draws`: bootstrap refits per division (tests use fewer; 0 stores none)
 */
export async function run({ argv = process.argv.slice(2), now = new Date(), log = console, draws = BOOTSTRAP_DRAWS } = {}) {
  let args
  try { args = parseArgs(argv) } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log.error(`[model:fit] ${msg}`)
    return { error: msg }
  }
  const files = await listFiles(args.dir)
  const divs = (args.divs ?? Object.keys(files)).filter((d) => files[d])
  if (!divs.length) {
    const error = `no football-data.co.uk files in ${args.dir}: run \`npm run history:load\` first`
    log.error(`[model:fit] ${error}`)
    return { error }
  }
  /** @type {Record<string, ReturnType<typeof divisionEntry>>} */
  const divisions = {}
  /** @type {Record<string, string>} */
  const skipped = {}
  for (const div of divs) {
    try {
      /** @type {import('./lib/data/football-data-uk.mjs').FdukRow[]} */
      const rows = []
      for (const [, name] of files[div]) rows.push(...parseFootballDataCsv(await readFile(join(args.dir, name), 'utf8')))
      const games = toGames(rows)
      const e = divisionEntry(games, backtestDivision(games, { grid: args.grid, sparse: args.sparse }), { sparse: args.sparse, draws })
      divisions[div] = e
      log.log(`[model:fit] ${div}: fitted ${e.teams.length} teams on ${e.matches} matches to ${e.fitDate}, ξ ${e.xi}; verdict ${e.verdict.kind} (${e.verdict.text}; against ${e.verdict.benchmark.pinnacle} Pinnacle and ${e.verdict.benchmark.average} market-average closing prices); 50/50 blend ${e.verdict.pool?.kind ?? '—'}; dynamic strengths ${e.dynamic ? (e.dynamic.adopted ? `adopted (κ ${e.dynamic.kappa})` : 'not adopted') : '—'}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      skipped[div] = msg
      log.warn(`[model:fit] ${div}: skipped: ${msg}`)
    }
  }
  if (!Object.keys(divisions).length) {
    const error = 'no division could be fitted; nothing written'
    log.error(`[model:fit] ${error}`)
    return { error, skipped }
  }
  const file = { version: MODEL_FILE_VERSION, model: 'dixon-coles', createdAt: now.toISOString(), source: 'Results and closing odds: football-data.co.uk', divisions }
  const check = validateModelFile(file)
  if (!check.ok) {
    const error = `the fitted file is invalid, nothing written: ${check.errors.join('; ')}`
    log.error(`[model:fit] ${error}`)
    return { error, skipped }
  }
  await mkdir(dirname(args.out), { recursive: true })
  await writeFile(args.out, formatModelFile(file))
  log.log(`[model:fit] wrote ${args.out}: ${Object.keys(divisions).length} division(s); ship it in a pull request`)
  return { file, skipped }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((r) => { if ('error' in r) process.exitCode = 1 })
}
/* v8 ignore stop */
