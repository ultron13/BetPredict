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
import { normName } from '../../shared/predictions.mjs'
import { listActiveSports, getScores, apiKey } from './odds-api.mjs'
import { getJson } from './http.mjs'
import { openLigaResults } from './openligadb.mjs'
import { createStatsClient, memoryCache } from './match-stats.mjs'
import { localDate, slateZone, addDays } from '../../shared/dates.mjs'
import { computeStats, summariseSlates } from './stats.mjs'
import { PREVIEW_DAYS } from '../../shared/identity.mjs'
import { finalScoreProblems, LIMITS } from './feed-validation.mjs'
import { logger } from '../../shared/logger.mjs'

/** The source name of a score typed in by the owner (public/data/results-override.json). */
export const MANUAL = 'Manual override'

/**
 * What results validation did in a run: scores refused, sources that disagreed, and the
 * first few reasons (ENTERPRISE_PROGRESS.md Phase 2, scripts/lib/feed-validation.mjs).
 * @returns {{ rejected: number, conflicts: number, reasons: string[] }}
 */
export const resultsCheck = () => ({ rejected: 0, conflicts: 0, reasons: [] })

/**
 * Adds a final score to `map` and `list`; `date` is the match's local date, or null when the
 * source has none; `source` names where the score came from (stored on the result, I-24).
 *
 * Every score is validated first (whole numbers 0–999, real team names, a real date): a bad
 * one is refused, counted in `check` and logged, and never grades a tip. When two sources
 * disagree on a match, the first one stands (sources are collected in order of trust: the
 * APIs, then the scraped pages), except that the owner's manual override replaces anything;
 * the disagreement is counted and logged either way, never resolved silently.
 * A score not given yet (null or empty) is skipped without comment: the match is not over.
 */
export function addResult(map, list, home, away, hg, ag, date = null, source = null, check = null, log = logger) {
  if (hg == null || ag == null || hg === '' || ag === '') return
  const problems = finalScoreProblems({ home, away, hg, ag, date })
  if (problems.length) {
    if (check) {
      check.rejected++
      if (check.reasons.length < LIMITS.reasonsKept) check.reasons.push(`${source ?? 'unknown'}: ${String(home).slice(0, 40)} v ${String(away).slice(0, 40)}: ${problems.join('; ')}`)
    }
    log('warn', 'result_rejected', { source, home: String(home).slice(0, 80), away: String(away).slice(0, 80), problems })
    return
  }
  const key = `${normName(home)}|${normName(away)}`
  const tag = source ? { source } : {}
  const score = { hg: +hg, ag: +ag }
  const existing = map.get(key)
  if (!existing) {
    list.push({ home, away, ...score, date, ...tag })
    map.set(key, { ...score, ...tag })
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
  map.set(key, { ...score, ...tag })
  const entry = list.find((r) => `${normName(r.home)}|${normName(r.away)}` === key)
  if (entry) Object.assign(entry, score, tag)
}

export function createResultsMap({ log = logger } = {}) {
  const map = new Map()
  const list = []
  const check = resultsCheck()
  const put = (home, away, hg, ag, date = null, source = null) => addResult(map, list, home, away, hg, ag, date, source, check, log)
  return { map, list, put, check }
}

/** Windows of at most `size` days covering [from, to] (football-data.org's free limit is 10). */
export function dateWindows(from, to, size = 10) {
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
 */
export async function footballDataResults(dates, put, { apiKey = undefined, fetchImpl = undefined, sleep = undefined, tz = slateZone(), fixtures = [], report = /** @type {Record<string, any>} */ ({}) } = {}) {
  if (!apiKey || !dates.length) return 0
  const sorted = [...dates].sort()
  const client = createStatsClient({ apiKey, cache: memoryCache(), maxRequests: 6, ...(fetchImpl ? { fetchImpl } : {}), ...(sleep ? { sleep } : {}) })
  let added = 0
  report.fdTo = addDays(sorted.at(-1), PREVIEW_DAYS)
  for (const [a, b] of dateWindows(sorted[0], report.fdTo)) {
    // dateTo is exclusive (checked 2026-12-07: 9–9 Dec returns no match, 9–10 Dec returns 9 Dec's).
    const body = await client.get(`/matches?dateFrom=${a}&dateTo=${addDays(b, 1)}`, 3600)
    for (const m of body?.matches || []) {
      fixtures.push({ home: m.homeTeam?.name, away: m.awayTeam?.name, utcDate: m.utcDate, competition: m.competition?.name ?? null, status: m.status })
      const ft = m.score?.fullTime
      if (m.status !== 'FINISHED' || !ft) continue
      put(m.homeTeam?.name, m.awayTeam?.name, ft.home, ft.away, localDate(m.utcDate, tz), 'football-data.org')
      added++
    }
  }
  return added
}

export async function collectResults(dates, { dataDir = undefined, log = console, env = process.env, fetchImpl = undefined, sleep = undefined, now = new Date() } = {}) {
  const { map, list, put, check } = createResultsMap()
  const report = { validation: check, oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, openligadb: 0, errors: [], fdChecked: false, oddsApiChecked: false, olChecked: false }
  const fixtures = []

  if (apiKey()) {
    report.oddsApiChecked = true
    for (const sk of await listActiveSports(['Basketball', 'Cricket'])) {
      for (const ev of (await getScores(sk, 3)) || []) {
        if (!ev.completed || !Array.isArray(ev.scores)) continue
        const byName = Object.fromEntries(ev.scores.map((s) => [s.name, s.score]))
        const before = map.size
        put(ev.home_team, ev.away_team, byName[ev.home_team], byName[ev.away_team], ev.commence_time ? localDate(ev.commence_time, slateZone(env)) : null, 'The Odds API')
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
      log.warn(`[settle] override parse failed: ${e.message}`)
      report.errors.push(`overrides: ${e.message}`)
    }
  }

  if (env.FOOTBALL_DATA_API_KEY) {
    try {
      report.footballdata = await footballDataResults(dates, put, { apiKey: env.FOOTBALL_DATA_API_KEY, fetchImpl, sleep, tz: slateZone(env), fixtures, report })
      report.fdChecked = true
    } catch (e) {
      report.errors.push(`football-data.org: ${e.message}`)
    }
  }

  for (const d of dates) {
    try {
      const key = encodeURIComponent(env.THESPORTSDB_KEY || '123')
      const json = await getJson(`https://www.thesportsdb.com/api/v1/json/${key}/eventsday.php?d=${d}&s=Soccer`, { retries: 1, timeoutMs: 15000 })
      for (const ev of json?.events || []) {
        // I-24: only a finished match. The free feed keeps in-play events ("1H", "2H", "HT")
        // and can leave a match "2H" for good; those scores were taken as final. "AET" and
        // "PEN" are not the 90-minute score the markets are graded on.
        if (ev.strStatus !== 'FT') continue
        const before = map.size
        put(ev.strHomeTeam, ev.strAwayTeam, ev.intHomeScore, ev.intAwayScore, ev.dateEvent || d, 'TheSportsDB')
        report.thesportsdb += map.size - before
      }
    } catch (e) {
      report.errors.push(`thesportsdb ${d}: ${e.message}`)
    }
  }
  // I-24: OpenLigaDB, one request per league (Champions, Europa and Conference League).
  const ol = await openLigaResults({ now, tz: slateZone(env), report })
  for (const f of ol.finals) {
    const before = map.size
    put(f.home, f.away, f.hg, f.ag, f.date, 'OpenLigaDB')
    report.openligadb += map.size - before
  }
  return { results: map, list, report, fixtures, olFixtures: ol.fixtures }
}

/**
 * Write the static snapshots the frontend falls back to:
 * predictions.json (latest), history/<date>.json, dates.json, stats.json.
 * Files outside the retention window are pruned.
 */
export async function materialise(slates, dates, dataDir) {
  const history = join(dataDir, 'history')
  await mkdir(history, { recursive: true })
  const today = dates[0]
  // Each fixture counted on one date only (I-01).
  const index = summariseSlates(slates)
  for (const slate of slates) {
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
