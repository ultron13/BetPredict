#!/usr/bin/env node
// Download football-data.co.uk seasons for the Dixon–Coles fit and backtest (backlog A6).
//
//   npm run history:load -- [--div E0,SP1] [--seasons 2022-2025 | 2024,2025] [--dir PATH]
//                           [--pause-ms 3000] [--dry-run]
//
// Run by the owner (decision 2026-12-11), never by Claude: it is the app fetching under its own
// name, BetPredict/1.0. robots.txt is read once per run and obeyed; each file is downloaded at most
// once a day and never again once its season is over (see scripts/lib/data/football-data-uk.mjs);
// the run pauses after every download. Files land in data/football-data-uk/ (git-ignored, mode
// 600). --dry-run prints the URLs it would read and fetches nothing.
import { pathToFileURL } from 'node:url'
import { FDUK_DIR, csvUrl, loadSeason } from './lib/data/football-data-uk.mjs'

/**
 * The main leagues (Premier League, Championship, Scottish Premiership, La Liga, Bundesliga,
 * Serie A, Ligue 1, Eredivisie, Primeira Liga) plus the lower divisions the slates list most
 * (M-10: National League, League One, League Two, Serie B, Segunda División).
 */
export const DEFAULT_DIVS = ['E0', 'E1', 'E2', 'E3', 'EC', 'SC0', 'SP1', 'SP2', 'D1', 'I1', 'I2', 'F1', 'N1', 'P1']
export const DEFAULT_PAUSE_MS = 3000
export const MIN_PAUSE_MS = 1000

/** The start year of the season under way: seasons start in August. */
export const currentSeason = (/** @type {Date} */ now) => (now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1)

const label = (/** @type {number} */ season) => `${season}/${String((season + 1) % 100).padStart(2, '0')}`

/** @param {string} text @param {Date} now */
function parseSeasons(text, now) {
  let list
  const range = /^(\d{4})-(\d{4})$/.exec(text)
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])]
    if (a > b) throw new RangeError(`--seasons range ${text} runs backwards`)
    list = Array.from({ length: b - a + 1 }, (_, i) => a + i)
  } else if (/^\d{4}(,\d{4})*$/.test(text)) {
    list = [...new Set(text.split(',').map(Number))].sort((x, y) => x - y)
  } else {
    throw new RangeError(`--seasons wants a start year, a range (2022-2025) or a list (2023,2025), not "${text}"`)
  }
  const last = currentSeason(now)
  for (const s of list) if (s > last) throw new RangeError(`season ${s} has not started (the current season starts in ${last})`)
  return list
}

/** @param {string[]} argv @param {Date} [now] */
export function parseArgs(argv, now = new Date()) {
  const last = currentSeason(now)
  const out = { divs: DEFAULT_DIVS, seasons: [last - 3, last - 2, last - 1, last], dir: FDUK_DIR, pauseMs: DEFAULT_PAUSE_MS, dryRun: false }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--dry-run') { out.dryRun = true; continue }
    if (!['--div', '--seasons', '--dir', '--pause-ms'].includes(flag)) throw new RangeError(`unknown option ${flag}`)
    const val = argv[++i]
    if (val === undefined) throw new RangeError(`${flag} needs a value`)
    if (flag === '--div') {
      out.divs = val.split(',').map((d) => d.trim().toUpperCase()).filter(Boolean)
      for (const d of out.divs) csvUrl(last, d) // throws on a bad division code
    } else if (flag === '--seasons') out.seasons = parseSeasons(val, now)
    else if (flag === '--dir') out.dir = val
    else {
      const ms = Number(val)
      if (!Number.isInteger(ms) || ms < MIN_PAUSE_MS) throw new RangeError(`--pause-ms must be a whole number of at least ${MIN_PAUSE_MS}`)
      out.pauseMs = ms
    }
  }
  return out
}

/**
 * Load every division × season in turn. Returns { files, downloaded, cached, matches, withClosing,
 * errors, stopped, dryRun }. A failed file is reported and skipped; a robots.txt refusal stops the
 * run, since every later file would be refused too.
 * @param {{ argv?: string[], load?: typeof loadSeason, sleep?: (ms: number) => Promise<unknown>, now?: Date,
 *   log?: Pick<Console, 'log' | 'warn' | 'error'> }} [opts]
 */
export async function run({ argv = process.argv.slice(2), load = loadSeason, sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms)), now = new Date(), log = console } = {}) {
  const sum = { files: 0, downloaded: 0, cached: 0, matches: 0, withClosing: 0, errors: /** @type {string[]} */ ([]), stopped: /** @type {string | null} */ (null), dryRun: false }
  let args
  try {
    args = parseArgs(argv, now)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log.error(`[history] ${msg}`)
    sum.errors.push(msg)
    return sum
  }
  sum.dryRun = args.dryRun
  const robots = {}
  for (const div of args.divs) {
    for (const season of args.seasons) {
      if (args.dryRun) {
        log.log(`[history] would read ${csvUrl(season, div)}`)
        sum.files++
        continue
      }
      try {
        const r = await load({ season, div, dir: args.dir, now, robots })
        const closing = r.rows.filter((x) => x.closing).length
        sum.files++
        sum.matches += r.rows.length
        sum.withClosing += closing
        if (r.fromCache) sum.cached++
        else sum.downloaded++
        log.log(`[history] ${div} ${label(season)}: ${r.rows.length} matches, ${closing} with Pinnacle closing odds (${r.fromCache ? 'from cache' : 'downloaded'})`)
        if (!r.fromCache) await sleep(args.pauseMs)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        if (/robots\.txt disallows/.test(msg)) {
          log.error(`[history] stopped: ${msg}`)
          sum.stopped = msg
          return sum
        }
        log.warn(`[history] ${div} ${label(season)}: ${msg}`)
        sum.errors.push(`${div} ${label(season)}: ${msg}`)
      }
    }
  }
  if (sum.dryRun) {
    log.log(`[history] dry run: ${sum.files} file(s) would be read; nothing was fetched`)
    return sum
  }
  log.log(`[history] ${sum.files} file(s): ${sum.downloaded} downloaded, ${sum.cached} from cache; ${sum.matches} matches, ${sum.withClosing} with Pinnacle closing odds${sum.errors.length ? `; ${sum.errors.length} failed` : ''}`)
  return sum
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((s) => { if (s.errors.length || s.stopped) process.exitCode = 1 })
}
/* v8 ignore stop */
