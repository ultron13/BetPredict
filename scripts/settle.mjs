#!/usr/bin/env node
/**
 * Settle predictions against real final scores, then materialise the static JSON
 * snapshots the frontend reads (today + per-date history + dates index + stats).
 *
 * The Redis slate is the settlement ledger: each match's `result` is written back to
 * it once (headline grade + per-tip grades). Already-settled headlines are never
 * re-graded; older results missing per-tip grades are backfilled from their score.
 *
 * Run:  node scripts/settle.mjs        (daily, after fetch-predictions.mjs)
 */
import { stampMixedResults } from '../shared/mixed.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { getClient, getSlate, listDates, saveSlate, saveLedgerDay, close as closeStore } from './lib/store.mjs'
import { trackRecordLedger, rowsByDate } from './lib/track-record.mjs'
import { settleSlate, settleFixtureTwins } from './lib/settlement.mjs'
import { collectResults, materialise, addResult, resultsCheck } from './lib/results.mjs'
import { soccerVitalFinals, SV_PAGES_PER_RUN } from './lib/soccervital-results.mjs'
import { statareaPages, statareaEnabled, markPostponed } from './lib/statarea-results.mjs'
import { markResultSources } from '../shared/coverage.mjs'
import { normalizeSlate } from '../shared/predictions.mjs'
import { getHtml } from './lib/http.mjs'
import { parseSportsMoleEvent } from './lib/providers.mjs'

/** Sports Mole articles read per run to name an unlisted match's competition (I-03). */
export const COMPETITION_LOOKUPS = 25

/**
 * Name the competition of unlisted matches whose only page is a Sports Mole preview, from
 * that page's event header (the page the tip came from). Returns how many were named.
 * @param {{ sports?: Array<{ matches?: Array<{ home?: string | null, away?: string | null, link?: string | null,
 *   league?: string | null, resultSource?: import('../shared/coverage.mjs').ResultSource }> }> }} slate
 * @param {(url: string) => Promise<string>} fetchHtml
 * @param {{ left: number }} budget
 * @param {{ warn(...args: unknown[]): void }} [log]
 */
export async function nameCompetitions(slate, fetchHtml, budget, log = console) {
  let named = 0
  for (const sp of slate.sports ?? []) {
    for (const m of sp.matches ?? []) {
      if (budget.left <= 0) return named
      const rs = m.resultSource
      if (!rs || rs.provider !== null || rs.competition || !/^https:\/\/www\.sportsmole\.co\.uk\//.test(m.link ?? '')) continue
      budget.left--
      try {
        const { league } = parseSportsMoleEvent(await fetchHtml(String(m.link)))
        if (!league) continue
        m.league ??= league
        rs.competition = league
        named++
      } catch (e) {
        log.warn(`[settle] could not read the competition of ${m.home} v ${m.away}: ${/** @type {Error} */ (e).message}`)
      }
    }
  }
  return named
}

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
export const DATA = join(ROOT, 'public', 'data')
const ENV_FILE = join(ROOT, '.env')

/**
 * The store calls `run` makes. Archiving the track record (`saveLedgerDay`) is optional: without
 * it the run settles the slates and skips the archive.
 * @typedef {{ getClient: typeof getClient, getSlate: typeof getSlate, listDates: typeof listDates,
 *   saveSlate: typeof saveSlate, saveLedgerDay?: typeof saveLedgerDay, closeStore: typeof closeStore }} SettleStore
 */

/** @param {{ dataDir?: string | null, store?: SettleStore, collect?: typeof collectResults, fetchHtml?: typeof getHtml, env?: NodeJS.ProcessEnv, now?: () => Date, log?: Pick<Console, 'log' | 'warn' | 'error'> }} [opts] */
export async function run({ dataDir = /** @type {string | null} */ (DATA), store = { getClient, getSlate, listDates, saveSlate, saveLedgerDay, closeStore }, collect = collectResults, fetchHtml = getHtml, env = process.env, now = () => new Date(), log = console } = {}) {
  await store.getClient()
  try {
    const dates = await store.listDates()
    if (!dates.length) {
      log.log('[settle] no slates in Redis yet — run fetch-predictions.mjs first')
      return { settled: 0, backfilled: 0, days: 0 }
    }
    log.log(`[settle] retained dates: ${dates.join(', ')}`)

    const { results, list = [], report, fixtures = [], olFixtures = [] } = await collect(dates, { dataDir })
    log.log(`[settle] collected ${results.size} final scores (odds-api ${report.oddsapi}, overrides ${report.overrides}, football-data.org ${report.footballdata ?? 0}, TheSportsDB ${report.thesportsdb}, OpenLigaDB ${report.openligadb ?? 0})`)
    if (!process.env.FOOTBALL_DATA_API_KEY && !process.env.THE_ODDS_API_KEY) {
      log.warn('[settle] no result API key is set (FOOTBALL_DATA_API_KEY, THE_ODDS_API_KEY): only TheSportsDB\'s free key is used, which returns a few events a day, so most matches stay pending')
    }
    if (report.errors.length) log.warn(`[settle] ${report.errors.length} result-source error(s): ${report.errors.slice(0, 3).join('; ')}`)
    // Results validation (scripts/lib/results.mjs addResult): refused scores and disagreements.
    const validation = report.validation ?? resultsCheck()

    const slates = []
    const budget = { left: COMPETITION_LOOKUPS }
    const svBudget = { left: SV_PAGES_PER_RUN }
    let svFinals = 0
    let settled = 0
    let backfilled = 0
    /** @type {Array<[string, import('./lib/slate.mjs').SlSlate]>} */
    const loaded = []
    for (const d of dates) {
      const slate = await store.getSlate(d)
      if (slate) loaded.push([d, slate])
    }
    // I-15: final scores from SoccerVital match pages for matches the APIs do not list.
    // I-24: oldest slate first. Its pages are the likeliest to be final, and the newest slate
    // (its evening matches just over) can no longer use up the run's page budget.
    const svMoved = new Set()
    for (const [, slate] of [...loaded].reverse()) {
      /** @type {import('./lib/soccervital-results.mjs').SrMatch[]} */
      const moved = []
      for (const f of await soccerVitalFinals(slate, { fetchHtml, now: now(), budget: svBudget, log: (msg) => log.warn(msg), moved })) {
        addResult(results, list, f.home, f.away, f.hg, f.ag, f.date, 'SoccerVital', validation)
        svFinals++
      }
      if (moved.length) {
        svMoved.add(slate)
        log.log(`[settle] ${slate.slateDate}: ${moved.length} match(es) moved to a later date per SoccerVital`)
      }
    }
    // I-24: Statarea date pages, one per slate day that is over (league matches only), only
    // with STATAREA_RESULTS=1: the page states no match status.
    let saFinals = 0
    const saPages = statareaEnabled(env) ? await statareaPages(loaded.map(([, s]) => s), { fetchHtml, now: now(), log: (msg) => log.warn(msg) }) : { finals: [], postponed: [] }
    for (const f of saPages.finals) {
      addResult(results, list, f.home, f.away, f.hg, f.ag, f.date, 'Statarea', validation)
      saFinals++
    }
    if (saFinals) log.log(`[settle] Statarea date pages gave ${saFinals} final score(s)`)
    for (const [d, slate] of loaded) {
      const n = settleSlate(slate, results, undefined, list)
      // I-03: which unsettled tipped matches a result source lists at all.
      const marked = markResultSources(slate, { fixtures, fdChecked: Boolean(report.fdChecked), fdTo: report.fdTo ?? null, oddsApi: Boolean(report.oddsApiChecked), statarea: statareaEnabled(env), openLiga: olFixtures })
      const named = await nameCompetitions(slate, fetchHtml, budget, log)
      // Matches the source says were postponed: shown as such, never graded.
      const postponed = markPostponed(slate, saPages.postponed, now().toISOString())
      if (postponed) log.log(`[settle] ${d}: ${postponed} match(es) postponed per Statarea`)
      if (n.settled || n.backfilled || marked || named || postponed || svMoved.has(slate)) await store.saveSlate(d, slate)
      settled += n.settled
      backfilled += n.backfilled
      slates.push(slate)
    }
    // A match listed on another day's slate takes the score of the same fixture settled there.
    const twins = settleFixtureTwins(slates)
    for (const s of twins) await store.saveSlate(s.slateDate, s)
    if (twins.length) log.log(`[settle] settled matches from the same fixture on another day's slate on ${twins.length} slate(s)`)
    // Mixed tickets (I-21): legs on later days' slates take those slates' grades.
    const byDate = new Map(slates.map((s) => [s.slateDate, s]))
    for (const s of slates) if (stampMixedResults(s, byDate)) await store.saveSlate(s.slateDate, s)
    if (svFinals) log.log(`[settle] SoccerVital match pages gave ${svFinals} final score(s)`)
    log.log(`[settle] newly settled ${settled} matches, backfilled per-tip grades on ${backfilled}`)
    if (validation.rejected || validation.conflicts) {
      log.warn(`[settle] results validation: ${validation.rejected} score(s) refused, ${validation.conflicts} disagreement(s) between sources (${validation.reasons.slice(0, 3).join('; ')})`)
    }

    // The graded-prediction archive (Phase 3): each retained day's ledger rows, counted as the
    // backtest counts them (normalised, each fixture once). A day keeps the rows it last had
    // here once it leaves the window. A failure is logged, never fatal: the slates are saved.
    const archived = await archiveLedger(store, slates, log)
    if (archived != null) log.log(`[settle] archived the graded predictions of ${archived} day(s)`)

    // `dataDir: null` (V-7, Vercel): no snapshot files on a read-only filesystem; the API
    // serves the same data from Redis.
    if (dataDir) {
      await materialise(slates, dates, dataDir)
      log.log(`[settle] materialised ${slates.length} day(s) → ${dataDir}/{history,dates,stats}.json`)
    }
    return { settled, backfilled, days: slates.length, validation }
  } finally {
    await store.closeStore()
  }
}

/**
 * Write each loaded slate's ledger rows to the archive; null when the store has no archive
 * (a test store) or the write failed (logged). Only dates whose slate was read are written: a
 * listed date whose slate already expired keeps its archived rows.
 * @param {{ saveLedgerDay?: (date: string, rows: import('./lib/track-record.mjs').LedgerRow[]) => Promise<unknown> }} store
 * @param {import('./lib/slate.mjs').SlSlate[]} slates
 * @param {{ warn: (msg: string) => void }} log
 */
export async function archiveLedger(store, slates, log) {
  if (typeof store.saveLedgerDay !== 'function') return null
  try {
    const byDate = rowsByDate(trackRecordLedger(slates.map(normalizeSlate)), slates.map((s) => s.slateDate))
    for (const [date, rows] of byDate) await store.saveLedgerDay(date, rows)
    return byDate.size
  } catch (e) {
    log.warn(`[settle] could not archive the graded predictions (${e instanceof Error ? e.message : String(e)}); the slates are saved`)
    return null
  }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  run().catch((e) => { console.error('[settle] fatal:', e); process.exit(1) })
}
/* v8 ignore stop */
