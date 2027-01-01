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
import { getDb } from './lib/db.mjs'
import { settleAccountCalls } from './lib/account-calls.mjs'
import { stepLog } from './lib/step-log.mjs'
import { trackRecordLedger, rowsByDate } from './lib/track-record.mjs'
import { settleSlate, spreadPostponed, settleFixtureTwins } from './lib/settlement.mjs'
import { collectResults, materialise, addResult, resultsCheck } from './lib/results.mjs'
import { soccerVitalFinals, SV_PAGES_PER_RUN } from './lib/soccervital-results.mjs'
import { sourceGate } from '../shared/sources.mjs'
import { statareaPages, statareaEnabled, markPostponed } from './lib/statarea-results.mjs'
import { markResultSources } from '../shared/coverage.mjs'
import { normalizeSlate } from '../shared/predictions.mjs'
import { getHtml } from './lib/http.mjs'
import { parseSportsMoleEvent } from './lib/providers.mjs'

/** Sports Mole articles read per run to name an unlisted match's competition (I-03). */
export const COMPETITION_LOOKUPS = 25
// Iteration 83 (code review F6): a run stops asking sources once this much time has passed, then
// grades with what it has, saves, archives and closes its job as partial. It leaves room under
// Vercel's 300 s function limit for one more source call (at most about 31 s) and the writes.
export const SETTLE_DEADLINE_MS = 240_000

/**
 * A page budget that reads as spent once the run's deadline has passed, so the page loops
 * (SoccerVital, SportsMole) stop between pages without knowing about the deadline.
 * @param {number} pages @param {() => boolean} expired
 */
export function deadlineBudget(pages, expired) {
  let left = pages
  let cutShort = false
  return {
    get left() { if (left > 0 && expired()) { cutShort = true; return 0 } return left },
    set left(v) { left = v },
    /** Whether a loop asked for a page the deadline then refused. */
    get cutShort() { return cutShort },
  }
}

/**
 * Name the competition of unlisted matches whose only page is a Sports Mole preview, from
 * that page's event header (the page the tip came from). Returns how many were named.
 * @param {{ sports?: Array<{ matches?: Array<{ home?: string | null, away?: string | null, link?: string | null,
 *   league?: string | null, resultSource?: import('../shared/coverage.mjs').ResultSource }> }> }} slate
 * @param {(url: string) => Promise<string>} fetchHtml
 * @param {{ left: number }} budget
 * @param {{ warn(text: string): void }} [log]
 */
export async function nameCompetitions(slate, fetchHtml, budget, log = stepLog('settle')) {
  let named = 0
  for (const sp of slate.sports ?? []) {
    for (const m of sp.matches ?? []) {
      const rs = m.resultSource
      if (!rs || rs.provider !== null || rs.competition || !/^https:\/\/www\.sportsmole\.co\.uk\//.test(m.link ?? '')) continue
      if (budget.left <= 0) return named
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

/** @type {SettleStore} */
const DEFAULT_STORE = { getClient, getSlate, listDates, saveSlate, saveLedgerDay, closeStore }

/**
 * Where a run writes its lines: text first, then the fields a log search needs.
 * @typedef {{ log(text: string, fields?: Record<string, unknown>): void, warn(text: string, fields?: Record<string, unknown>): void }} SettleLog
 */

/**
 * The job-record calls a run makes (scripts/lib/db.mjs).
 * @typedef {{ createJob(type: string, meta?: Record<string, unknown>): Promise<{ id: string }>,
 *   finishJob(id: string, outcome: { status: string, error: string | null, meta?: Record<string, unknown> }): Promise<unknown> }
 *   & Partial<import('./lib/account-calls.mjs').CallsDb>} SettleJobs
 */

/**
 * What a settle run records in its job (iteration 72), for the admin console: the counts, where
 * the final scores came from, and what results validation refused or found in conflict.
 * @typedef {{ settled: number, backfilled: number, days: number, finals: number,
 *   sources: Record<string, number>, validation: { rejected: number, conflicts: number, reasons: string[] },
 *   sourceErrors: number, archivedDays: number | null, deadlineHit?: boolean, skipped?: string[] }} SettleJobMeta
 */

/** The first few validation reasons a job keeps; the rest are in the log. */
export const JOB_REASONS = 5

/**
 * Open the job record, or null when the database is not there (logged): the run still settles.
 * @param {(() => Promise<SettleJobs>) | null} db
 * @param {{ warn(msg: string): void }} log
 */
async function openJob(db, log) {
  if (!db) return null
  try {
    const jobs = await db()
    return { jobs, id: (await jobs.createJob('settle', {})).id }
  } catch (e) {
    log.warn(`[settle] database unavailable (${e instanceof Error ? e.message : String(e)}): run not recorded`)
    return null
  }
}

/**
 * Close the job record; a failure is logged, never fatal.
 * @param {{ jobs: SettleJobs, id: string } | null} job
 * @param {{ status: string, error: string | null, meta?: SettleJobMeta }} outcome
 * @param {SettleLog} log
 */
async function closeJob(job, outcome, log) {
  if (!job) return
  try {
    await job.jobs.finishJob(job.id, outcome.meta ? { ...outcome, meta: outcome.meta } : { status: outcome.status, error: outcome.error })
    log.log(`[settle] job ${job.id}: ${outcome.status}`, { jobId: job.id, status: outcome.status })
  } catch (e) {
    log.warn(`[settle] could not record the job (${e instanceof Error ? e.message : String(e)})`)
  }
}

/**
 * @param {{ dataDir?: string | null, store?: SettleStore, collect?: typeof collectResults, fetchHtml?: typeof getHtml, env?: NodeJS.ProcessEnv, now?: () => Date,
 *   log?: SettleLog, db?: (() => Promise<SettleJobs>) | null, deadlineMs?: number }} [opts]
 *   `deadlineMs`: how long the run may keep asking sources (SETTLE_DEADLINE_MS), timed by `now`.
 *   `log`: structured lines by default (scripts/lib/step-log.mjs, iteration 74); a test passes its own.
 *   `db`: where the run's job is recorded; by default the database only with the default store,
 *   so a run on another store (a test's) opens no connection of its own.
 */
export async function run({ dataDir = /** @type {string | null} */ (DATA), store = DEFAULT_STORE, collect = collectResults, fetchHtml = getHtml, env = process.env, now = () => new Date(), log = stepLog('settle'), db = store === DEFAULT_STORE ? getDb : null, deadlineMs = SETTLE_DEADLINE_MS } = {}) {
  const startedMs = now().getTime()
  const expired = () => now().getTime() - startedMs >= deadlineMs
  /** @type {string[]} what the deadline cut short, for the job record */
  const cut = []
  await store.getClient()
  const job = await openJob(db, log)
  try {
    const dates = await store.listDates()
    if (!dates.length) {
      log.log('[settle] no slates in Redis yet — run fetch-predictions.mjs first')
      await closeJob(job, { status: 'ok', error: null, meta: { settled: 0, backfilled: 0, days: 0, finals: 0, sources: {}, validation: resultsCheck(), sourceErrors: 0, archivedDays: null } }, log)
      return { settled: 0, backfilled: 0, days: 0 }
    }
    log.log(`[settle] retained dates: ${dates.join(', ')}`)

    const { results, list = [], report, fixtures = [], olFixtures = [] } = await collect(dates, { dataDir, expired })
    if (Array.isArray(report.skipped)) cut.push(...report.skipped)
    log.log(`[settle] collected ${results.size} final scores (odds-api ${report.oddsapi}, overrides ${report.overrides}, football-data.org ${report.footballdata ?? 0}, TheSportsDB ${report.thesportsdb}, OpenLigaDB ${report.openligadb ?? 0})`, { finals: results.size, oddsapi: report.oddsapi, overrides: report.overrides, footballdata: report.footballdata ?? 0, thesportsdb: report.thesportsdb, openligadb: report.openligadb ?? 0 })
    if (!process.env.FOOTBALL_DATA_API_KEY && !process.env.THE_ODDS_API_KEY) {
      log.warn('[settle] no result API key is set (FOOTBALL_DATA_API_KEY, THE_ODDS_API_KEY): only TheSportsDB\'s free key is used, which returns a few events a day, so most matches stay pending')
    }
    if (report.errors.length) log.warn(`[settle] ${report.errors.length} result-source error(s): ${report.errors.slice(0, 3).join('; ')}`, { sourceErrors: report.errors.length })
    // Results validation (scripts/lib/results.mjs addResult): refused scores and disagreements.
    const validation = report.validation ?? resultsCheck()

    const slates = []
    const budget = deadlineBudget(COMPETITION_LOOKUPS, expired)
    // Sources whose terms restrict BetPredict's use are read only when the terms policy allows
    // it (shared/sources.mjs termsPolicy): SoccerVital's match pages and SportsMole's previews.
    const svBudget = deadlineBudget(sourceGate('sv', { env }) === 'enabled' ? SV_PAGES_PER_RUN : 0, expired)
    const smPages = sourceGate('sm', { env }) === 'enabled'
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
        addResult(results, list, f.home, f.away, f.hg, f.ag, f.date, 'SoccerVital', validation, undefined, 'football')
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
    const saLate = statareaEnabled(env) && expired()
    if (saLate) cut.push('Statarea date pages')
    const saPages = statareaEnabled(env) && !saLate ? await statareaPages(loaded.map(([, s]) => s), { fetchHtml, now: now(), log: (msg) => log.warn(msg) }) : { finals: [], postponed: [] }
    for (const f of saPages.finals) {
      addResult(results, list, f.home, f.away, f.hg, f.ag, f.date, 'Statarea', validation, undefined, 'football')
      saFinals++
    }
    if (saFinals) log.log(`[settle] Statarea date pages gave ${saFinals} final score(s)`)
    // Matches a source says were postponed: shown as such, never graded. Marked before grading
    // (iteration 200): the next day's score, when it was played then, would be taken otherwise.
    const marks = new Map(loaded.map(([, s]) => [s, markPostponed(s, saPages.postponed, now().toISOString())]))
    const copies = spreadPostponed(loaded.map(([, s]) => s))
    for (const [d, slate] of loaded) {
      const n = settleSlate(slate, results, now().toISOString(), list)
      // I-03: which unsettled tipped matches a result source lists at all.
      const marked = markResultSources(slate, { fixtures, fdChecked: Boolean(report.fdChecked), fdTo: report.fdTo ?? null, oddsApi: Boolean(report.oddsApiChecked), statarea: statareaEnabled(env), openLiga: olFixtures })
      const named = smPages ? await nameCompetitions(slate, fetchHtml, budget, log) : 0
      const postponed = marks.get(slate) ?? 0
      if (postponed) log.log(`[settle] ${d}: ${postponed} match(es) postponed per Statarea`)
      if (n.settled || n.backfilled || marked || named || postponed || copies.has(slate) || svMoved.has(slate)) await store.saveSlate(d, slate)
      settled += n.settled
      backfilled += n.backfilled
      slates.push(slate)
    }
    // A match listed on another day's slate takes the score of the same fixture settled there.
    const twins = settleFixtureTwins(slates, now().toISOString())
    for (const s of twins) await store.saveSlate(s.slateDate, s)
    if (twins.length) log.log(`[settle] settled matches from the same fixture on another day's slate on ${twins.length} slate(s)`)
    // Mixed tickets (I-21): legs on later days' slates take those slates' grades.
    const byDate = new Map(slates.map((s) => [s.slateDate, s]))
    for (const s of slates) if (stampMixedResults(s, byDate)) await store.saveSlate(s.slateDate, s)
    if (svFinals) log.log(`[settle] SoccerVital match pages gave ${svFinals} final score(s)`)
    log.log(`[settle] newly settled ${settled} matches, backfilled per-tip grades on ${backfilled}`, { settled, backfilled, days: slates.length, finals: results.size })
    if (validation.rejected || validation.conflicts) {
      log.warn(`[settle] results validation: ${validation.rejected} score(s) refused, ${validation.conflicts} disagreement(s) between sources (${validation.reasons.slice(0, 3).join('; ')})`, { rejected: validation.rejected, conflicts: validation.conflicts })
    }

    // The graded-prediction archive (Phase 3): each retained day's ledger rows, counted as the
    // backtest counts them (normalised, each fixture once). A day keeps the rows it last had
    // here once it leaves the window. A failure is logged, never fatal: the slates are saved.
    const archived = await archiveLedger(store, slates, log)
    if (archived != null) log.log(`[settle] archived the graded predictions of ${archived} day(s)`)

    await fillCalls(job?.jobs, slates, now, log)

    // `dataDir: null` (V-7, Vercel): no snapshot files on a read-only filesystem; the API
    // serves the same data from Redis.
    if (dataDir) {
      await materialise(slates, dates, dataDir)
      log.log(`[settle] materialised ${slates.length} day(s) → ${dataDir}/{history,dates,stats}.json`)
    }
    // A result source that failed makes the run 'partial', as a fetch with a failed source is
    // (scripts/lib/db.mjs JOB_STATUSES): the matches it would have graded stay pending until a
    // later run. So does the deadline (iteration 83): the next run asks the skipped sources.
    if (svBudget.cutShort) cut.push('SoccerVital match pages')
    if (budget.cutShort) cut.push('SportsMole competition lookups')
    const deadlineHit = cut.length > 0
    if (deadlineHit) log.warn(`[settle] deadline of ${Math.round(deadlineMs / 1000)} s reached: skipped ${cut.join(', ')}; graded with the scores collected so far`, { deadlineMs, skipped: cut })
    const problems = [...(deadlineHit ? [`deadline reached: skipped ${cut.join(', ')}`] : []), ...report.errors]
    await closeJob(job, {
      status: problems.length ? 'partial' : 'ok',
      error: problems.length ? problems.slice(0, 3).join('; ').slice(0, 500) : null,
      meta: {
        settled, backfilled, days: slates.length, finals: results.size,
        sources: { oddsapi: report.oddsapi, overrides: report.overrides, footballdata: report.footballdata ?? 0, thesportsdb: report.thesportsdb, openligadb: report.openligadb ?? 0, soccervital: svFinals, statarea: saFinals },
        validation: { rejected: validation.rejected, conflicts: validation.conflicts, reasons: validation.reasons.slice(0, JOB_REASONS) },
        sourceErrors: report.errors.length,
        archivedDays: archived,
        deadlineHit, skipped: cut,
      },
    }, log)
    return { settled, backfilled, days: slates.length, validation, deadlineHit }
  } catch (e) {
    await closeJob(job, { status: 'error', error: (e instanceof Error ? e.message : String(e)).slice(0, 500) }, log)
    throw e
  } finally {
    await store.closeStore()
  }
}

/**
 * People's own calls get their results once a day (iteration 211). A failure is logged, never fatal.
 * @param {SettleJobs | undefined} db @param {import('./lib/slate.mjs').SlSlate[]} slates @param {() => Date} now @param {SettleLog} log
 */
async function fillCalls(db, slates, now, log) {
  if (!db) return
  const { eachCalls, updateCalls, cacheGet, cacheSet } = db
  if (!eachCalls || !updateCalls || !cacheGet || !cacheSet) return
  try {
    const out = await settleAccountCalls({ eachCalls, updateCalls, cacheGet, cacheSet }, slates, { now })
    if (!out) return
    const text = `[settle] saved calls: results added for ${out.updated} of ${out.accounts} account(s) with calls`
    if (out.done) log.log(text, out)
    else log.warn(`${text}; ${out.failed} failed, the rest at the next run`, out)
  } catch (e) {
    log.warn(`[settle] could not add results to saved calls (${e instanceof Error ? e.message : String(e)}); the next run tries again`)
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
