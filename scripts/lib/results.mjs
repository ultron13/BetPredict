// Final-score collection for settlement.
//   1) the-odds-api /scores  → basketball & cricket (needs THE_ODDS_API_KEY)
//   2) manual overrides       → public/data/results-override.json { "Home|Away": "2-1" }
//   3) football-data.org      → football, the 12 free-plan competitions (needs FOOTBALL_DATA_API_KEY;
//                               one documented request per ≤10-day window: GET /v4/matches)
//   4) TheSportsDB            → football, finished events only (strStatus "FT"; I-24) (free test key "123" unless THESPORTSDB_KEY is set;
//                               the old public key "3" was permanently disabled upstream; the free
//                               key returns only a few events a day, so it settles little)
//   5) OpenLigaDB             → football: Champions, Europa and Conference League, finished
//                               matchday games only (open API, ODbL 1.0; scripts/lib/openligadb.mjs, I-24)
//   6) SoccerVital match pages → football with a SoccerVital tip, read by settle.mjs per slate
//                               (scripts/lib/soccervital-results.mjs, I-15)
//
// Besides the exact-name map, every score is kept in `list` with its local date (SLATE_TZ),
// so settlement can match short names ("Nottm Forest") to full ones ("Nottingham Forest FC")
// among the results of the fixture's own day only.
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { normName, withoutStatedChances } from '../../shared/predictions.mjs'
import { listActiveSports, getScores, apiKey } from './odds-api.mjs'
import { getJson } from './http.mjs'
import { openLigaResults } from './openligadb.mjs'
import { createStatsClient, memoryCache, ninetyMinuteScore } from './match-stats.mjs'
import { localDate, slateZone, addDays } from '../../shared/dates.mjs'
import { computeStats, summariseSlates } from './stats.mjs'
import { PREVIEW_DAYS } from '../../shared/identity.mjs'
import { finalScoreProblems, LIMITS } from './feed-validation.mjs'
import { logger } from '../../shared/logger.mjs'

/**
 * @typedef {{ hg: number, ag: number, source?: string, date?: string | null, sport?: string }} ResultScore one match's final score, by `resultKey`;
 *   `date` is the game's local date when the source gave one (iteration 85: a lookup checks it)
 * @typedef {{ home: string, away: string, hg: number, ag: number, date: string | null, source?: string, sport?: string }} ResultRow
 * @typedef {{ rejected: number, conflicts: number, reasons: string[] }} ResultsCheck
 * @typedef {(home: unknown, away: unknown, hg: unknown, ag: unknown, date?: string | null, source?: string | null, sport?: string) => void} PutResult
 * @typedef {{ home?: string, away?: string, utcDate: string, competition: string | null, status?: string }} ResultFixture
 *   a listed match, finished or not, so settlement can tell "not played yet" from "not listed"
 * @typedef {(level: 'debug' | 'info' | 'warn' | 'error', msg: string, fields?: Record<string, unknown>) => void} Log
 */

/** The source name of a score typed in by the owner (public/data/results-override.json). */
export const MANUAL = 'Manual override'

/**
 * What results validation did in a run: scores refused, sources that disagreed, and the
 * first few reasons (ENTERPRISE_PROGRESS.md Phase 2, scripts/lib/feed-validation.mjs).
 * @returns {ResultsCheck}
 */
export const resultsCheck = () => ({ rejected: 0, conflicts: 0, reasons: [] })

/** Whether two YYYY-MM-DD dates are at most a day apart. @param {string} a @param {string} b */
export const nearDates = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) <= 86_400_000

/**
 * The map key of a pairing. Clubs of one name play several sports (Olympiacos v Panathinaikos), so
 * a sport other than football has its own keys (iteration 170, code review G2). A score with no
 * sport, the owner's override, is kept under the plain key and fits any sport.
 * @param {unknown} home @param {unknown} away @param {string} [sport]
 */
export const resultKey = (home, away, sport) => `${sport && sport !== 'football' ? `${sport}#` : ''}${normName(home)}|${normName(away)}`

/**
 * Adds a final score to `map` and `list`; `date` is the match's local date, or null when the
 * source has none; `source` names where the score came from (stored on the result, I-24).
 *
 * Every score is validated first (whole numbers the sport allows, real team names, a real date): a bad
 * one is refused, counted in `check` and logged, and never grades a tip. When two sources
 * disagree on a match, the first one stands (sources are collected in order of trust: the
 * APIs, then the scraped pages), except that the owner's manual override replaces anything;
 * the disagreement is counted and logged either way, never resolved silently.
 * A score not given yet (null or empty) is skipped without comment: the match is not over.
 * @param {Map<string, ResultScore>} map
 * @param {ResultRow[]} list
 * @param {unknown} home @param {unknown} away @param {unknown} hg @param {unknown} ag
 * @param {string | null} [date] @param {string | null} [source] @param {ResultsCheck | null} [check]
 * @param {Log} [log] @param {string} [sport] the sport's key; only the manual override has none
 */
export function addResult(map, list, home, away, hg, ag, date = null, source = null, check = null, log = logger, sport = undefined) {
  if (hg == null || ag == null || hg === '' || ag === '') return
  const problems = finalScoreProblems({ home, away, hg, ag, date, sport })
  if (problems.length) {
    if (check) {
      check.rejected++
      if (check.reasons.length < LIMITS.reasonsKept) check.reasons.push(`${source ?? 'unknown'}: ${String(home).slice(0, 40)} v ${String(away).slice(0, 40)}: ${problems.join('; ')}`)
    }
    log('warn', 'result_rejected', { source, home: String(home).slice(0, 80), away: String(away).slice(0, 80), problems })
    return
  }
  // Validated above: both names are usable text and both scores whole numbers.
  const h = /** @type {string} */ (home)
  const a = /** @type {string} */ (away)
  const key = resultKey(h, a, sport)
  const tag = { ...(source ? { source } : {}), ...(sport ? { sport } : {}) }
  const score = { hg: Number(hg), ag: Number(ag) }
  const existing = map.get(key)
  if (!existing) {
    list.push({ home: h, away: a, ...score, date, ...tag })
    map.set(key, { ...score, ...tag, date })
    return
  }
  // Iteration 85 (code review F1): the same pairing on dates more than a day apart is another
  // game (a league and a cup tie, a playoff series), not a disagreement. Its row joins the dated
  // list, which lookups search by date; the map keeps the first.
  // Two dates from one source are two games as well, on consecutive days too (iteration 170, G4).
  if (existing.date && date && existing.date !== date && (!nearDates(existing.date, date) || (source && existing.source === source))) {
    list.push({ home: h, away: a, ...score, date, ...tag })
    return
  }
  if (existing.hg === score.hg && existing.ag === score.ag) return // agreement: the first source keeps the credit
  const overrides = source === MANUAL && existing.source !== MANUAL
  if (check) {
    check.conflicts++
    if (check.reasons.length < LIMITS.reasonsKept) check.reasons.push(`${key}: ${existing.source ?? 'unknown'} ${existing.hg}-${existing.ag} vs ${source ?? 'unknown'} ${score.hg}-${score.ag}`)
  }
  log('warn', 'result_conflict', { match: key, kept: overrides ? source : existing.source ?? null, kept_score: overrides ? `${score.hg}-${score.ag}` : `${existing.hg}-${existing.ag}`, other: overrides ? existing.source ?? null : source, other_score: overrides ? `${existing.hg}-${existing.ag}` : `${score.hg}-${score.ag}` })
  if (!overrides) return
  map.set(key, { ...score, ...tag, date: date ?? existing.date ?? null })
  const entry = list.find((r) => resultKey(r.home, r.away, r.sport) === key)
  if (entry) Object.assign(entry, score, tag)
}

/** @param {{ log?: Log }} [opts] */
export function createResultsMap({ log = logger } = {}) {
  /** @type {Map<string, ResultScore>} */
  const map = new Map()
  /** @type {ResultRow[]} */
  const list = []
  const check = resultsCheck()
  /** @type {PutResult} */
  const put = (home, away, hg, ag, date = null, source = null, sport = undefined) => addResult(map, list, home, away, hg, ag, date, source, check, log, sport)
  return { map, list, put, check }
}

/**
 * Windows of at most `size` days covering [from, to] (football-data.org's free limit is 10).
 * @param {string} from @param {string} to
 */
export function dateWindows(from, to, size = 10) {
  /** @type {Array<[string, string]>} */
  const out = []
  for (let a = from; a <= to; a = addDays(a, size)) {
    const b = addDays(a, size - 1)
    out.push([a, b < to ? b : to])
  }
  return out
}

/**
 * Football matches from football-data.org for the retained dates and the PREVIEW_DAYS after
 * the newest (late kick-offs, previews published ahead), any status. Finished ones give
 * scores (returns how many); every one is pushed to `fixtures`, so settlement can tell a
 * match not played yet from one this source does not list at all (I-03).
 * @param {string[]} dates
 * @param {PutResult} put
 * @param {{ apiKey?: string, fetchImpl?: import('./match-stats.mjs').StatsFetch, sleep?: (ms: number) => Promise<unknown>,
 *   tz?: string, fixtures?: ResultFixture[], report?: { fdTo?: string, [k: string]: unknown } }} [opts]
 */
export async function footballDataResults(dates, put, { apiKey = undefined, fetchImpl = undefined, sleep = undefined, tz = slateZone(), fixtures = [], report = {} } = {}) {
  if (!apiKey || !dates.length) return 0
  const sorted = [...dates].sort()
  const client = createStatsClient({ apiKey, cache: memoryCache(), maxRequests: 6, ...(fetchImpl ? { fetchImpl } : {}), ...(sleep ? { sleep } : {}) })
  let added = 0
  const fdTo = addDays(sorted[sorted.length - 1], PREVIEW_DAYS)
  report.fdTo = fdTo
  for (const [a, b] of dateWindows(sorted[0], fdTo)) {
    // dateTo is exclusive (checked 2026-12-07: 9–9 Dec returns no match, 9–10 Dec returns 9 Dec's).
    const body = await client.get(`/matches?dateFrom=${a}&dateTo=${addDays(b, 1)}`, 3600)
    for (const m of body?.matches || []) {
      fixtures.push({ home: m.homeTeam?.name, away: m.awayTeam?.name, utcDate: m.utcDate, competition: m.competition?.name ?? null, status: m.status })
      // Never the score after extra time or penalties (iteration 88), as with the other sources.
      const score = ninetyMinuteScore(m)
      if (m.status !== 'FINISHED' || !score) continue
      put(m.homeTeam?.name, m.awayTeam?.name, score.home, score.away, localDate(m.utcDate, tz), 'football-data.org', 'football')
      added++
    }
  }
  return added
}

/** TheSportsDB days fetched at once (iteration 83). */
export const TSDB_CONCURRENCY = 4

/**
 * Final scores from every source, in order of trust (see addResult), with a report per source.
 * @param {string[]} dates
 * @param {{ dataDir?: string | null, log?: { log(...args: unknown[]): void, warn(...args: unknown[]): void },
 *   env?: Record<string, string | undefined>, fetchImpl?: import('./match-stats.mjs').StatsFetch,
 *   sleep?: (ms: number) => Promise<unknown>, now?: Date, expired?: () => boolean }} [opts]
 *   `expired`: the settle run's deadline (iteration 83); once it says true, the sources not yet
 *   asked are skipped and `report.skipped` names them.
 */
export async function collectResults(dates, { dataDir = undefined, log = console, env = process.env, fetchImpl = undefined, sleep = undefined, now = new Date(), expired = () => false } = {}) {
  const { map, list, put, check } = createResultsMap()
  /** @type {{ validation: ResultsCheck, oddsapi: number, overrides: number, footballdata: number, thesportsdb: number,
   *   openligadb: number, errors: string[], fdChecked: boolean, oddsApiChecked: boolean, olChecked: boolean, fdTo?: string,
   *   [k: string]: unknown }} */
  const report = { validation: check, oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, openligadb: 0, errors: [], fdChecked: false, oddsApiChecked: false, olChecked: false }
  /** @type {string[]} the sources skipped because the run's deadline had passed */
  const skipped = []
  report.skipped = skipped
  /** @type {ResultFixture[]} */
  const fixtures = []

  if (apiKey()) {
    report.oddsApiChecked = true
    for (const sk of await listActiveSports(['Basketball', 'Cricket'])) {
      for (const ev of (await getScores(sk, 3)) || []) {
        if (!ev.completed || !Array.isArray(ev.scores)) continue
        const byName = Object.fromEntries(ev.scores.map((/** @type {{ name: string, score: unknown }} */ s) => [s.name, s.score]))
        const before = map.size
        put(ev.home_team, ev.away_team, byName[ev.home_team], byName[ev.away_team], ev.commence_time ? localDate(ev.commence_time, slateZone(env)) : null, 'The Odds API', sk.split('_')[0])
        report.oddsapi += map.size - before
      }
    }
  }

  const ovPath = dataDir && join(dataDir, 'results-override.json')
  if (ovPath && existsSync(ovPath)) {
    try {
      const ov = JSON.parse(await readFile(ovPath, 'utf8'))
      for (const [k, v] of Object.entries(ov)) {
        const mm = String(v).match(/(\d+)\D+(\d+)/)
        const [h, a] = k.split('|')
        if (mm && h && a) { put(h, a, +mm[1], +mm[2], null, MANUAL); report.overrides++ }
      }
      log.log(`[settle] applied ${report.overrides} manual override(s)`)
    } catch (e) {
      log.warn(`[settle] override parse failed: ${/** @type {Error} */ (e).message}`)
      report.errors.push(`overrides: ${/** @type {Error} */ (e).message}`)
    }
  }

  if (env.FOOTBALL_DATA_API_KEY && expired()) skipped.push('football-data.org')
  else if (env.FOOTBALL_DATA_API_KEY) {
    try {
      report.footballdata = await footballDataResults(dates, put, { apiKey: env.FOOTBALL_DATA_API_KEY, fetchImpl, sleep, tz: slateZone(env), fixtures, report })
      report.fdChecked = true
    } catch (e) {
      report.errors.push(`football-data.org: ${/** @type {Error} */ (e).message}`)
    }
  }

  // TheSportsDB, one request per retained day: TSDB_CONCURRENCY at a time (iteration 83; one at
  // a time, a slow feed took about 30 s a day, 31 days past the 300 s function limit), the
  // answers then read in date order so the results map fills as before. No new batch starts
  // once the deadline has passed.
  const key = encodeURIComponent(env.THESPORTSDB_KEY || '123')
  /** @type {Array<{ d: string, json?: { events?: Array<Record<string, string>> | null } | null, error?: unknown }>} */
  const days = []
  for (let i = 0; i < dates.length; i += TSDB_CONCURRENCY) {
    if (expired()) { skipped.push(`TheSportsDB (${dates.length - i} of ${dates.length} days)`); break }
    days.push(...await Promise.all(dates.slice(i, i + TSDB_CONCURRENCY).map(async (d) => {
      try {
        return { d, json: await getJson(`https://www.thesportsdb.com/api/v1/json/${key}/eventsday.php?d=${d}&s=Soccer`, { retries: 1, timeoutMs: 15000 }) }
      } catch (error) { return { d, error } }
    })))
  }
  for (const { d, json, error } of days) {
    try {
      if (error) throw error
      for (const ev of json?.events || []) {
        // I-24: only a finished match. The free feed keeps in-play events ("1H", "2H", "HT")
        // and can leave a match "2H" for good; those scores were taken as final. "AET" and
        // "PEN" are not the 90-minute score the markets are graded on.
        if (ev.strStatus !== 'FT') continue
        const before = map.size
        put(ev.strHomeTeam, ev.strAwayTeam, ev.intHomeScore, ev.intAwayScore, ev.dateEvent || d, 'TheSportsDB', 'football')
        report.thesportsdb += map.size - before
      }
    } catch (e) {
      report.errors.push(`thesportsdb ${d}: ${/** @type {Error} */ (e).message}`)
    }
  }
  // I-24: OpenLigaDB, one request per league (Champions, Europa and Conference League).
  const olLate = expired()
  if (olLate) skipped.push('OpenLigaDB')
  const ol = olLate ? { finals: [], fixtures: [] } : await openLigaResults({ now, tz: slateZone(env), report })
  for (const f of ol.finals) {
    const before = map.size
    put(f.home, f.away, f.hg, f.ag, f.date, 'OpenLigaDB', 'football')
    report.openligadb += map.size - before
  }
  return { results: map, list, report, fixtures, olFixtures: ol.fixtures }
}

/**
 * Write the static snapshots the frontend falls back to:
 * predictions.json (latest), history/<date>.json, dates.json, stats.json.
 * Files outside the retention window are pruned.
 * @param {import('./stats.mjs').StatsSlate[]} slates
 * @param {string[]} dates
 * @param {string} dataDir
 */
export async function materialise(slates, dates, dataDir) {
  const history = join(dataDir, 'history')
  await mkdir(history, { recursive: true })
  const today = dates[0]
  // Each fixture counted on one date only (I-01).
  const index = summariseSlates(slates)
  // The web server serves these files as they are.
  for (const slate of slates.map(withoutStatedChances)) {
    await writeFile(join(history, `${slate.slateDate}.json`), JSON.stringify(slate))
    if (slate.slateDate === today) await writeFile(join(dataDir, 'predictions.json'), JSON.stringify(slate, null, 2))
  }
  index.sort((a, b) => b.date.localeCompare(a.date))
  await writeFile(join(dataDir, 'dates.json'), JSON.stringify(index))
  await writeFile(join(dataDir, 'stats.json'), JSON.stringify(computeStats(slates), null, 2))

  const keep = new Set(dates.map((d) => `${d}.json`))
  for (const f of await readdir(history)) {
    if (!keep.has(f)) await rm(join(history, f)).catch(() => {})
  }
  return index
}
