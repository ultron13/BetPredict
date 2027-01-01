#!/usr/bin/env node
/**
 * Daily predictions fetcher.
 *
 * Pulls today's real fixture slate across nine sports from bettingexpert.com, layers
 * in scraped expert verdicts (SportsMole, Sportskeeda), real bookmaker odds (The Odds
 * API, when THE_ODDS_API_KEY is set) and a transparent algorithmic pick (BetPredict
 * Model), then saves the slate to Redis (31-day retention) and writes the static
 * fallback snapshot public/data/predictions.json.
 *
 * Every run records an integration report (`ingest.providers`) with each provider's
 * status, item count and error, which the Data Sources page displays.
 *
 * Run manually:   node scripts/fetch-predictions.mjs
 * Run daily:      see scripts/setup-cron.sh
 *
 * Sources & provenance: see README.md. The model is an opinion, not a guarantee.
 */
import { withoutStatedChances } from '../shared/predictions.mjs'
import { writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { saveSlate, getSlate, listDates, listPosted, appendPosted, close as closeStore } from './lib/store.mjs'
import { recordPosted } from './lib/posted-record.mjs'
import { getDb } from './lib/db.mjs'
import { listActiveSports, getOdds, eventToEntry, apiKey, takeErrors, footballLeagues, FOOTBALL_ODDS } from './lib/odds-api.mjs'
import { getHtml, takeRetries } from './lib/http.mjs'
import { SOURCES as REGISTRY, sourceGate, sourceHost } from '../shared/sources.mjs'
import {
  BASE, SPORTS, parseFixtures, scrapeSportsMole, scrapeSportskeeda, scrapeSportskeedaSport, scrapeStatarea, scrapeSoccerVital,
  tipsFromProvider, providerReport,
} from './lib/providers.mjs'
import { loadFootballModel } from './lib/models/football-model.mjs'
import { monitorModel } from './lib/models/model-monitor.mjs'
import { markPostponed, statareaEnabled } from './lib/statarea-results.mjs'
import { mayHaveResultSource } from '../shared/coverage.mjs'
import { buildSlate, mergeFootballExtras, addOddsEntry, carryForward, fillKickoffs, ticketsNeedRebuild, CURATED_DATE } from './lib/slate.mjs'
import { buildAccumulators, ACCA_SIZES } from '../shared/accumulators.mjs'
import { addMixedBatch, MIXED_DAYS } from '../shared/mixed.mjs'
import { buildCombos, refillCombos } from '../shared/match-combos.mjs'
import { loadExcludedMatches, dropExcludedMatches, dropOtherDayMatches, nextDaySlate, gamesOnNoSlate } from './lib/exclusions.mjs'
import { summariseAccumulators, ACCA_AI_TRIES, MIXED_AI_MAX } from './lib/acca-ai.mjs'
import { DEFAULT_MODEL } from './lib/openrouter.mjs'
import { createStatsClient, addMatchStats, memoryCache, FD_PROVIDER } from './lib/match-stats.mjs'
import { localDate, slateZone, addDays } from '../shared/dates.mjs'
import { logger } from '../shared/logger.mjs'
import { validateList, validateOddsEvent, withCheck, checkFeed, LIMITS } from './lib/feed-validation.mjs'
import { parseTipCounts, scrapeBettingexpertTips } from './lib/bettingexpert-tips.mjs'
import { stepLog } from './lib/step-log.mjs'

// Structured lines (scripts/lib/step-log.mjs, iteration 74): this step also runs in the API's
// process on Vercel, where its lines share the API's JSON log.
const plog = stepLog('fetch')

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
export const OUT = join(ROOT, 'public', 'data', 'predictions.json')
/** The next days' slates (I-20, I-21), in a folder next to OUT: upcoming/<date>.json, the static fallback. */
export const UPCOMING_DIR = 'upcoming'
const ENV_FILE = join(ROOT, '.env')

/**
 * What this script works with. Stored slates carry more fields than these name.
 * @typedef {import('./lib/feed-validation.mjs').FeedCheck} FeedCheck
 * @typedef {import('./lib/providers.mjs').Fixture} Fixture
 * @typedef {import('./lib/slate.mjs').Extra} Extra
 * @typedef {{ status: string, count: number, error?: string | null, at?: string, listed?: number, note?: string,
 *   [k: string]: unknown }} SourceReport one source's line in the run's integration report
 * @typedef {{ map: Map<string, never>, report: { status: string, count: number, at: string }, postponed: never[], starts: never[] }} Skipped a switched-off scraper's result
 * @typedef {{ startedAt?: string, meta?: { sources?: Record<string, { count?: number }> } }} PrevJob
 * @typedef {{ status?: string, note?: string, retriedAt?: string, [k: string]: unknown }} AiMeta
 * @typedef {{ builtAt?: string, provisional?: boolean, ai?: AiMeta, excludedMatches?: string[],
 *   rebuilt?: { reason: string, previousBuiltAt: string | null }, [k: string]: unknown }} AccMeta
 * @typedef {ReturnType<typeof import('../shared/accumulators.mjs').buildAccumulators>[number] & { aiSkipped?: boolean,
 *   ai?: { summary: string, model: string } | null, aiTries?: number }} Ticket a published ticket, with its AI summary once written
 * @typedef {ReturnType<typeof buildSlate> & { ingest: { jobId?: string }, accumulators?: Ticket[], accumulatorsMeta?: AccMeta,
 *   combos?: import('../shared/match-combos.mjs').Combos, mixed?: { batches: ReturnType<typeof addMixedBatch>['batches'] }, statsMeta?: { provider: string, status: string } }} FetchSlate
 */

/** Today's slate date: the local date in SLATE_TZ (default Africa/Johannesburg), not UTC (FRESH-01). */
export const todayISO = (now = new Date()) => /** @type {string} */ (localDate(now, slateZone()))

/** Fetch bettingexpert fixtures for every sport, recording failures per sport. */
export async function fetchAllFixtures({ now = new Date() } = {}) {
  /** @type {Record<string, Fixture[] | { error: string }>} */
  const fixturesBySport = {}
  /** @type {string[]} */
  const errors = []
  let count = 0
  // Feed validation (scripts/lib/feed-validation.mjs): malformed fixtures never reach a slate.
  /** @type {FeedCheck} */
  const check = { accepted: 0, rejected: 0, pruned: 0, reasons: [] }
  // The tip count the list shows for each listed fixture: the tipster pages worth reading (`bet`).
  /** @type {Record<string, Map<string, number>>} */
  const tipCounts = {}
  for (const sport of SPORTS) {
    try {
      const html = await getHtml(`${BASE}/${sport.key}`)
      const parsed = validateList('bettingexpert', parseFixtures(html, sport.key), { host: 'bettingexpert.com', now })
      const fixtures = parsed.list
      check.accepted += parsed.check.accepted
      check.rejected += parsed.check.rejected
      check.pruned += parsed.check.pruned
      check.reasons.push(...parsed.check.reasons.slice(0, LIMITS.reasonsKept - check.reasons.length))
      plog.log(`[fetch] ${sport.name}: ${fixtures.length} fixtures`, { sport: sport.name, fixtures: fixtures.length })
      fixturesBySport[sport.key] = fixtures
      const counts = parseTipCounts(html, sport.key)
      tipCounts[sport.key] = new Map(fixtures.flatMap((f) => (counts.get(f.slug) ? [[f.slug, /** @type {number} */ (counts.get(f.slug))]] : [])))
      count += fixtures.length
    } catch (e) {
      const err = /** @type {Error} */ (e)
      plog.warn(`[fetch] ${sport.name} failed: ${err.message}`, { sport: sport.name, error: err.message })
      fixturesBySport[sport.key] = { error: err.message }
      errors.push(`${sport.key}: ${err.message}`)
    }
  }
  const rep = providerReport(count, errors.length === SPORTS.length ? errors.join('; ') : null)
  if (errors.length && errors.length < SPORTS.length) { rep.status = 'partial'; rep.error = errors.join('; ').slice(0, 200) }
  return { fixturesBySport, tipCounts, report: withCheck(rep, check) }
}

/**
 * Layer bookmaker odds into the basketball/cricket extras maps.
 * @param {Record<string, Map<string, Extra>>} extras by sport key
 * @param {{ now?: Date }} [options]
 */
export async function addOddsApi(extras, { now = new Date() } = {}) {
  if (!apiKey()) {
    plog.log('[fetch] THE_ODDS_API_KEY not set — skipping odds-api (football/basketball/cricket)')
    return { status: 'skipped', count: 0, error: 'THE_ODDS_API_KEY not configured', at: new Date().toISOString() }
  }
  takeErrors()
  const active = await listActiveSports(['Basketball', 'Cricket', 'Soccer'])
  const leagues = new Set(footballLeagues())
  // Football: only the configured leagues (each costs quota), with totals for the goal model.
  const wanted = active.filter((k) => !k.startsWith('soccer') || leagues.has(k))
  plog.log(`[fetch] odds-api sports: ${wanted.join(', ') || 'none'}`)
  let added = 0
  // Feed validation: an event with unusable teams or start is rejected; impossible prices are
  // removed before they can skew the consensus (scripts/lib/feed-validation.mjs).
  /** @type {FeedCheck} */
  const check = { accepted: 0, rejected: 0, pruned: 0, reasons: [] }
  for (const sportKey of wanted) {
    const ourKey = sportKey.startsWith('soccer') ? 'football' : sportKey.startsWith('basketball') ? 'basketball' : 'cricket'
    const opts = ourKey === 'football' ? FOOTBALL_ODDS : undefined
    const events = await getOdds(sportKey, opts)
    for (const raw of Array.isArray(events) ? events : []) {
      const { event: ev, problems, pruned } = validateOddsEvent(raw, { now })
      check.pruned += pruned
      if (!ev) {
        check.rejected++
        if (check.reasons.length < LIMITS.reasonsKept) check.reasons.push(`${sportKey}: ${problems.join('; ')}`)
        logger('warn', 'feed_entry_rejected', { source: 'oddsapi', sportKey, problems })
        continue
      }
      const entry = eventToEntry(ev)
      if (!entry) continue
      addOddsEntry(extras[ourKey], entry)
      added++
    }
  }
  check.accepted = added
  if (check.pruned && check.reasons.length < LIMITS.reasonsKept) check.reasons.push(`${check.pruned} bookmaker market(s) with an impossible price removed`)
  const errs = takeErrors()
  return withCheck(providerReport(added, errs.length && !added ? errs.join('; ') : null), check)
}

/**
 * A source that normally yields items and now returns none, without an error, most likely
 * failed to parse a changed page: report it as `degraded` (parser drift) rather than empty.
 * @param {Record<string, SourceReport>} reports
 * @param {PrevJob | null | undefined} previousJob
 * @returns {Record<string, SourceReport>}
 */
export function markDrift(reports, previousJob) {
  /** @type {Record<string, SourceReport>} */
  const out = {}
  for (const [id, r] of Object.entries(reports)) {
    const before = previousJob?.meta?.sources?.[id]?.count ?? 0
    // A page that listed rows (all of them filtered out, e.g. kicked off) did parse.
    out[id] = r.status === 'empty' && before > 0 && !((r.listed ?? 0) > 0)
      ? { ...r, status: 'degraded', error: `Returned no items; the previous run (${previousJob?.startedAt}) returned ${before}. The page layout may have changed.` }
      : r
  }
  return out
}

/**
 * Overall job status (db JOB_STATUSES) from its per-source reports; switched-off sources do not count.
 * @param {Record<string, { status: string }>} reports
 */
export function jobStatus(reports) {
  const ran = Object.values(reports).filter((r) => !['disabled', 'not_configured', 'inactive'].includes(r.status))
  if (!ran.length) return 'skipped'
  if (ran.every((r) => r.status === 'error')) return 'error'
  return ran.some((r) => ['error', 'partial', 'degraded'].includes(r.status)) ? 'partial' : 'ok'
}

/**
 * A set of tickets summarised together, with its AI record: the day's own tickets
 * (`accumulatorsMeta.ai`) or one mixed batch (`batch.ai`, iteration 76).
 * @typedef {{ tickets: import('./lib/acca-ai.mjs').AiAcca[], meta: AiMeta | undefined, set: (ai: AiMeta) => void,
 *   max: number | undefined, label: string }} SummaryGroup
 */

const OPEN = ['pending', 'partial', 'error']

/** The per-batch summary limit: `ACCA_MIXED_AI_MAX`, else MIXED_AI_MAX. @param {NodeJS.ProcessEnv} env */
export const mixedAiMax = (env) => {
  const n = Number.parseInt(env.ACCA_MIXED_AI_MAX ?? '', 10)
  return Number.isInteger(n) && n >= 0 ? n : MIXED_AI_MAX
}

/**
 * The slate's ticket groups that still have summaries to write: the day's tickets first, then
 * the mixed batches. A batch posted before iteration 76 has no AI record and is left as it is.
 * @param {FetchSlate} slate @param {NodeJS.ProcessEnv} env
 * @returns {SummaryGroup[]}
 */
function openGroups(slate, env) {
  const aiMax = Number.parseInt(env.ACCA_AI_MAX ?? '', 10)
  /** @type {SummaryGroup[]} */
  const groups = []
  if (slate.accumulators?.length) {
    groups.push({ tickets: slate.accumulators, meta: slate.accumulatorsMeta?.ai, set: (ai) => { slate.accumulatorsMeta = { ...slate.accumulatorsMeta, ai } }, max: Number.isInteger(aiMax) ? aiMax : undefined, label: '' })
  }
  for (const b of /** @type {Array<{ batch?: number, tickets?: import('./lib/acca-ai.mjs').AiAcca[], ai?: AiMeta }>} */ (slate.mixed?.batches ?? [])) {
    if (b.tickets?.length) groups.push({ tickets: b.tickets, meta: b.ai, set: (ai) => { b.ai = ai }, max: mixedAiMax(env), label: `mixed batch ${b.batch ?? '?'}` })
  }
  return groups.filter((g) => OPEN.includes(String(g.meta?.status)))
}

/**
 * One status for several groups' runs: work left anywhere is `pending`, so the step resumes.
 * @param {string[]} statuses
 */
const combined = (statuses) => statuses.includes('pending') ? 'pending'
  : statuses.every((x) => x === 'ok') ? 'ok' : statuses.every((x) => x === 'error') ? 'error' : 'partial'

/**
 * AI summaries for mixed tickets (iteration 76), as for the day's: the batch just posted is
 * summarised (on Vercel, `deferSummaries`, its tickets are marked pending for the summaries
 * step), and an earlier batch whose summaries failed or were left pending is filled in on a run
 * that may call the AI. A batch posted before iteration 76 has no AI record and is left alone.
 * Sets `batch.ai` to the run's report; the tickets and their legs never change.
 * @param {Array<{ batch?: number, tickets?: import('./lib/acca-ai.mjs').AiAcca[], ai?: AiMeta }>} batches
 * @param {unknown} added the batch posted on this run, if any
 * @param {{ summarise?: typeof summariseAccumulators, aiKey?: string, aiModel?: string, sources?: import('./lib/acca-ai.mjs').AiSources,
 *   deferSummaries?: boolean, env?: NodeJS.ProcessEnv, now?: () => Date }} [opts]
 */
export async function summariseMixed(batches, added, { summarise = summariseAccumulators, aiKey = undefined, aiModel = undefined, sources = undefined, deferSummaries = false, env = process.env, now = () => new Date() } = {}) {
  for (const b of batches) {
    if (!b.tickets?.length) continue
    const fresh = b === added
    if (!fresh && !(aiKey && !deferSummaries && OPEN.includes(String(b.ai?.status)))) continue
    const report = await summarise(b.tickets, {
      apiKey: aiKey, model: aiModel, sources, log: plog.log, max: mixedAiMax(env), label: `mixed batch ${b.batch ?? '?'}`,
      ...(fresh ? (deferSummaries ? { deadline: 0 } : {}) : { onlyMissing: true }),
    })
    b.ai = fresh ? report : { ...report, retriedAt: now().toISOString() }
  }
}

// A summary is only started within this many ms of the step's start. One summary can take up
// to 2 × 60 s (two attempts, scripts/lib/acca-ai.mjs), so the step ends by about 270 s, inside
// Vercel's 300 s limit on Hobby (docs/vercel/FACTS.md).
export const SUMMARY_BUDGET_MS = 150_000

/**
 * The scheduled `summaries` step (V-5): writes the missing AI summaries of today's published
 * tickets, then of today's mixed batches (iteration 76), as many as the time budget allows, and
 * saves the slate; the next run continues. The tickets and their legs never change here.
 * Resolves to what it did.
 */
export async function fillSummaries({
  dateISO = todayISO(), load = getSlate, save = saveSlate, summarise = summariseAccumulators,
  aiKey = process.env.OPENROUTER_API_KEY, aiModel = process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
  env = process.env, budgetMs = SUMMARY_BUDGET_MS, now = Date.now, log = plog.log,
} = {}) {
  const slate = /** @type {FetchSlate | null} */ (await load(dateISO))
  const groups = slate ? openGroups(slate, env) : []
  const before = slate?.accumulatorsMeta?.ai?.status
  if (!slate || !groups.length) return { status: 'nothing', date: dateISO, ai: before ?? null }
  // The free daily allowance ran out earlier this UTC day: no request can succeed before it
  // resets at midnight UTC, so none is sent (the step runs every 15 min overnight, hourly by day).
  const today = new Date(now()).toISOString().slice(0, 10)
  if (groups.some((g) => /allowance/i.test(g.meta?.note ?? '') && String(g.meta?.retriedAt ?? '').slice(0, 10) === today)) {
    return { status: 'nothing', date: dateISO, ai: before, note: 'free daily allowance used up; it resets at midnight UTC' }
  }
  // Every missing summary has failed its tries: nothing left worth a request.
  const live = groups.filter((g) => g.tickets.some((a) => a.status === 'built' && !a.aiSkipped && !a.ai?.summary && (a.aiTries ?? 0) < ACCA_AI_TRIES))
  if (!live.length) return { status: 'nothing', date: dateISO, ai: before, note: 'missing summaries have used their tries' }
  if (!aiKey) return { status: 'skipped', date: dateISO, note: 'OPENROUTER_API_KEY not set' }
  const deadline = now() + budgetMs
  /** @type {Array<{ status: string, count: number, pending?: number }>} */
  const reports = []
  for (const g of live) {
    const report = await summarise(g.tickets, {
      apiKey: aiKey, model: aiModel, sources: slate.sources, log, onlyMissing: true, deadline, now,
      ...(g.max !== undefined ? { max: g.max } : {}), ...(g.label ? { label: g.label } : {}),
    })
    g.set({ ...report, retriedAt: new Date(now()).toISOString() })
    reports.push(report)
  }
  await save(dateISO, slate)
  const pending = reports.reduce((n, r) => n + ('pending' in r && r.pending ? r.pending : 0), 0)
  return { status: combined(reports.map((r) => r.status)), date: dateISO, count: reports.reduce((n, r) => n + r.count, 0), ...(pending ? { pending } : {}) }
}

export async function run({
  dateISO = todayISO(), out = /** @type {string | null} */ (OUT), save = saveSlate, load = getSlate,
  posted = /** @type {import('./lib/posted-record.mjs').PostedStore | null} */ (save === saveSlate ? { listPosted, appendPosted } : null),
  aiKey = process.env.OPENROUTER_API_KEY, aiModel = process.env.OPENROUTER_MODEL || DEFAULT_MODEL, summarise = summariseAccumulators,
  db = getDb, env = process.env, statsFetch = globalThis.fetch, statsSleep = undefined, excluded = null, clock = () => new Date(),
  // In the API process (server/refresh.mjs IN_PROCESS_STEPS) the Redis client is shared, so it
  // must stay open, and a slate that was not saved is a failed run (V-3).
  close = closeStore, requireSave = false,
  // On Vercel (V-5) the tickets are published without summaries, marked pending; the scheduled
  // `summaries` step (fillSummaries) writes them in batches that fit the time limit.
  deferSummaries = false,
} = {}) {
  const startedAt = new Date().toISOString()
  plog.log(`[fetch] building slate for ${dateISO}`, { date: dateISO })

  // The job record (B10) and the source switches live in the database. Without it the
  // slate is still built: every source is enabled and the run is not recorded.
  let jobs = null
  let disabled = new Set()
  let previousJob = null
  let jobId = null
  try {
    jobs = await db()
    disabled = new Set((await jobs.getSettings())['sources.disabled'])
    previousJob = (await jobs.listJobs(20)).find((j) => j.type === 'fetch' && j.status !== 'running') ?? null
    jobId = (await jobs.createJob('fetch', { date: dateISO })).id
  } catch (e) {
    plog.warn(`[fetch] database unavailable (${/** @type {Error} */ (e).message}): all sources enabled, run not recorded`)
    jobs = null
  }
  const gate = (/** @type {string} */ id) => sourceGate(id, { disabled, env })
  for (const id of REGISTRY.map((s) => s.id)) if (gate(id) !== 'enabled') plog.log(`[fetch] ${id}: ${gate(id).replace('_', ' ')}, not fetched`)
  const off = (/** @type {string} */ id) => ({ status: gate(id), count: 0, at: new Date().toISOString() })
  /** @type {Record<string, number>} */
  const ms = {}
  /** @type {<T>(id: string, fn: () => Promise<T>) => Promise<T>} */
  const timed = async (id, fn) => { const t = Date.now(); try { return await fn() } finally { ms[id] = (ms[id] ?? 0) + Date.now() - t } }
  /** @type {(id: string) => Skipped} */
  const none = (id) => ({ map: /** @type {Map<string, never>} */ (new Map()), report: off(id), postponed: [], starts: [] })
  takeRetries()

  // Kick-offs are checked against the slate's own day, not the wall clock (a back-fill run
  // for an old date is still valid).
  const slateNoon = new Date(`${dateISO}T12:00:00Z`)
  // The days saved ahead with today's slate (I-20, I-21).
  const ahead = Array.from({ length: MIXED_DAYS - 1 }, (_, i) => addDays(dateISO, i + 1))
  // Feed validation (scripts/lib/feed-validation.mjs): each scraper's entries are checked before
  // they are merged; quarantined entries and removed tips show in the source's report.
  /**
   * @template {Parameters<typeof checkFeed>[1]} T
   * @param {string} id @param {T} r @returns {T} the same result with the checked entries and the check in its report
   */
  const checked = (id, r) => checkFeed(id, r, { host: sourceHost(/** @type {{ url?: string }} */ (REGISTRY.find((s) => s.id === id))), now: slateNoon })
  const [smR, skR, skBasketR, skCricketR, saR, svR] = await Promise.all([
    gate('sm') === 'enabled' ? timed('sm', scrapeSportsMole) : none('sm'),
    gate('sk') === 'enabled' ? timed('sk', scrapeSportskeeda) : none('sk'),
    gate('sk') === 'enabled' ? timed('sk', () => scrapeSportskeedaSport('basketball', ['https://www.sportskeeda.com/basketball', 'https://www.sportskeeda.com/basketball/nba'])) : none('sk'),
    gate('sk') === 'enabled' ? timed('sk', () => scrapeSportskeedaSport('cricket', ['https://www.sportskeeda.com/cricket'])) : none('sk'),
    gate('sa') === 'enabled' ? timed('sa', () => scrapeStatarea(dateISO, { ahead })) : none('sa'),
    gate('sv') === 'enabled' ? timed('sv', () => scrapeSoccerVital(dateISO)) : none('sv'),
  ])
  const sm = checked('sm', smR)
  const sk = checked('sk', skR)
  const skBasket = checked('sk', skBasketR)
  const skCricket = checked('sk', skCricketR)
  const sa = checked('sa', saR)
  const sv = checked('sv', svR)

  const extras = {
    football: mergeFootballExtras([sm.map, sk.map, sa.map, sv.map], tipsFromProvider, dateISO, { curated: gate('curated') === 'enabled' }),
    basketball: skBasket.map,
    cricket: skCricket.map,
  }
  const oddsReport = gate('oddsapi') === 'enabled' ? await timed('oddsapi', () => addOddsApi(extras, { now: slateNoon })) : off('oddsapi')
  const { fixturesBySport, tipCounts, report: beReport } = gate('bettingexpert') === 'enabled'
    ? await timed('bettingexpert', () => fetchAllFixtures({ now: slateNoon }))
    : { fixturesBySport: {}, tipCounts: {}, report: off('bettingexpert') }
  // bettingexpert's tipsters (`bet`): the match pages of listed fixtures that have tips, every
  // market; each entry joins its sport's extras beside the other sources' entries for the match.
  const bet = checked('bet', gate('bet') === 'enabled' ? await timed('bet', () => scrapeBettingexpertTips(tipCounts)) : none('bet'))
  /** @type {Record<string, Map<string, Extra>>} */
  const allExtras = extras
  for (const [key, entry] of bet.map) {
    const sportExtras = allExtras[entry.sport] ?? (allExtras[entry.sport] = new Map())
    sportExtras.set(`bet|${key}`, { home: entry.home, away: entry.away, link: entry.link, tips: entry.tips })
  }

  const sumReports = (/** @type {SourceReport[]} */ ...rs) => ({
    status: rs.some((r) => r.status === 'ok') ? (rs.some((r) => r.status === 'error') ? 'partial' : 'ok') : rs.find((r) => r.status === 'error') ? 'error' : 'empty',
    count: rs.reduce((a, r) => a + r.count, 0),
    ...(rs.some((r) => r.error) ? { error: rs.map((r) => r.error).filter(Boolean).join('; ') } : {}),
    at: new Date().toISOString(),
  })

  const retries = takeRetries()
  const hostRetries = (/** @type {string} */ id) => { const h = sourceHost(/** @type {{ url?: string }} */ (REGISTRY.find((s) => s.id === id))); return h ? retries[h] ?? 0 : 0 }
  const reports = markDrift({
    bettingexpert: beReport,
    bet: bet.report,
    sm: sm.report,
    sa: sa.report,
    sv: sv.report,
    sk: gate('sk') === 'enabled' ? sumReports(sk.report, skBasket.report, skCricket.report) : sk.report,
    oddsapi: oddsReport,
    // FootballWhispers / DailySports / JohnnyBet: a static curated set, not a live feed.
    curated: gate('curated') === 'enabled'
      ? { status: dateISO === CURATED_DATE ? 'ok' : 'inactive', count: 0, at: startedAt, note: `Curated tips apply to ${CURATED_DATE} only` }
      : off('curated'),
  }, previousJob)
  const jobSources = Object.fromEntries(Object.entries(reports).map(([id, r]) => [id, { ...r, ms: ms[id] ?? 0, retries: hostRetries(id) }]))

  // The published football model (M-11/M-12): used only for leagues where it beat the market.
  let modelFault = false
  const model = await loadFootballModel(undefined, { warn: (detail) => { modelFault = true; plog.warn(detail) } })
  // M-30: the live monitor, from the stored slates' settled matches (read only when a model exists).
  if (model) {
    try {
      const slates = []
      for (const d of await listDates()) slates.push(await load(d))
      model.monitor = monitorModel(slates.filter(Boolean), model)
      for (const [div, m] of Object.entries(model.monitor)) if (m.tripped) plog.warn(`[model] ${div}: live monitor tripped on ${m.n} settled matches (e ${Number(m.max).toFixed(1)}); the model is off for it until the next fit`)
    } catch (e) {
      plog.warn(`[model] live monitor unavailable (${/** @type {Error} */ (e).message}); the model is off this run`)
      model.monitor = Object.fromEntries(Object.keys(model.divisions).map((div) => [div, { unavailable: true }]))
    }
  }
  const payload = /** @type {FetchSlate} */ (buildSlate({ dateISO, startedAt, fixturesBySport, extras, providers: reports, model, modelFault }))
  if (jobId) payload.ingest.jobId = jobId

  // A second run on the same day keeps what the first stored: frozen forecasts, results,
  // matches that dropped off fixture pages and the published accumulators.
  let prev = null
  try {
    prev = await load(dateISO)
  } catch (e) {
    plog.warn(`[fetch] could not read the stored slate (${/** @type {Error} */ (e).message}); building fresh`)
  }
  carryForward(prev, payload)

  // Matches excluded by hand (config/excluded-matches.json) leave the slate on every run,
  // also when the stored slate carried them. Published tickets holding one are rebuilt.
  // Why published tickets were rebuilt during the day, shown with them (2026-12-13: today's
  // read "posted 17:29 … posted every day at midnight" with no reason).
  /** @type {AccMeta['rebuilt'] | null} */
  let rebuilt = null
  const excludedList = excluded ?? await loadExcludedMatches()
  const { removed, sizesHit } = dropExcludedMatches(payload, excludedList)
  if (removed.length) {
    plog.log(`[fetch] excluded by config/excluded-matches.json: ${removed.join(', ')}`)
    if (sizesHit.length) {
      plog.log(`[fetch] rebuilding the published accumulators: sizes ${sizesHit.join(', ')} held an excluded match`)
      rebuilt = { reason: 'excluded', previousBuiltAt: payload.accumulatorsMeta?.builtAt ?? null }
      delete payload.accumulators
      delete payload.accumulatorsMeta
    }
  }
  // A day's slate holds that day's games (I-19): games a preview gave another local date leave
  // it; a ticket holding one is rebuilt below (its leg no longer names a match on the slate).
  const otherDay = dropOtherDayMatches(payload, dateISO)
  if (otherDay.removed.length) plog.log(`[fetch] ${otherDay.removed.length} game(s) dated another day left the ${dateISO} slate`)
  // Those dated tomorrow and the day after make those days' slates (I-20, I-21), cut before
  // statistics and tickets.
  const aheadFresh = ahead.map((iso) => /** @type {FetchSlate | null} */ (nextDaySlate(structuredClone(payload), otherDay.taken, iso)))
  const onNoSlate = gamesOnNoSlate(otherDay.taken, ahead)
  if (onNoSlate.length) plog.log(`[fetch] ${onNoSlate.length} game(s) dated another day are on no slate: ${onNoSlate.slice(0, 12).join('; ')}`)
  // Starts Statarea still lists for games already played (no tip is read from those rows).
  const filledStarts = fillKickoffs(payload, sa.starts ?? [])
  if (filledStarts) plog.log(`[fetch] ${filledStarts} match(es) took their kick-off from Statarea's listed starts`)
  // Matches Statarea's page for the day marks postponed: shown as such, never a new ticket's leg.
  const postponedNow = markPostponed(payload, sa.postponed ?? [], clock().toISOString())
  if (postponedNow) plog.log(`[fetch] ${postponedNow} match(es) postponed per Statarea`)
  // A ticket whose leg names no match on the slate, or that holds one match twice, is wrong
  // (I-05): rebuild like an excluded match.
  if (payload.accumulators && ticketsNeedRebuild(payload)) {
    plog.log('[fetch] rebuilding the published accumulators: a ticket held a match twice or a match no longer on the slate')
    rebuilt ??= { reason: 'invalid', previousBuiltAt: payload.accumulatorsMeta?.builtAt ?? null }
    delete payload.accumulators
    delete payload.accumulatorsMeta
  }

  // Match statistics (B12): only with FOOTBALL_DATA_API_KEY; otherwise every match's
  // statistics are reported unavailable, never estimated.
  if (gate('footballdata') === 'enabled') {
    const cache = jobs ? { get: jobs.cacheGet, set: jobs.cacheSet } : memoryCache()
    const client = createStatsClient({ apiKey: env.FOOTBALL_DATA_API_KEY, fetchImpl: statsFetch, cache, ...(statsSleep ? { sleep: statsSleep } : {}) })
    const t = Date.now()
    reports.footballdata = await addMatchStats(payload, { client, dateISO })
    ms.footballdata = Date.now() - t
    plog.log(`[fetch] statistics: ${reports.footballdata.count} of ${reports.footballdata.covered} covered matches (${reports.footballdata.requests} requests)${reports.footballdata.error ? `; ${reports.footballdata.error}` : ''}`, { statistics: reports.footballdata.count, covered: reports.footballdata.covered, requests: reports.footballdata.requests })
  } else {
    reports.footballdata = off('footballdata')
  }
  jobSources.footballdata = { ...reports.footballdata, ms: ms.footballdata ?? 0, retries: 0 }
  payload.ingest.providers.footballdata = reports.footballdata
  payload.statsMeta = { provider: FD_PROVIDER, status: reports.footballdata.status }

  // BetPredict's own accumulators: deterministic selection from the slate, then an
  // AI-written summary of each (the AI never picks legs). Built once per date.
  const aiMax = Number.parseInt(process.env.ACCA_AI_MAX ?? '', 10)
  if (payload.accumulators) {
    plog.log('[fetch] keeping the accumulators already published for this date')
    // Posted while the AI failed (free models are often rate-limited at midnight): fill in the
    // missing summaries now. The tickets, their legs and builtAt stay as published.
    if (aiKey && !deferSummaries && ['error', 'partial', 'pending'].includes(String(payload.accumulatorsMeta?.ai?.status))) {
      const aiReport = await summarise(payload.accumulators, { apiKey: aiKey, model: aiModel, sources: payload.sources, log: plog.log, onlyMissing: true, ...(Number.isInteger(aiMax) ? { max: aiMax } : {}) })
      payload.accumulatorsMeta = { ...payload.accumulatorsMeta, ai: { ...aiReport, retriedAt: new Date().toISOString() } }
    }
  } else {
    // Never a game already started (I-19), nor one no result source will settle.
    const hasResultSource = resultSourceRule(reports.footballdata, process.env)
    payload.accumulators = buildAccumulators(payload, { now: clock(), ...(hasResultSource ? { hasResultSource } : {}) })
    // Deferred: a deadline already passed marks every ticket to summarise as pending (and the
    // ones beyond ACCA_AI_MAX as skipped) without calling the model.
    const aiReport = await summarise(payload.accumulators, { apiKey: aiKey, model: aiModel, sources: payload.sources, log: plog.log, ...(Number.isInteger(aiMax) ? { max: aiMax } : {}), ...(deferSummaries ? { deadline: 0 } : {}) })
    payload.accumulatorsMeta = { builtAt: new Date().toISOString(), ai: aiReport, ...(removed.length ? { excludedMatches: removed } : {}), ...(rebuilt?.previousBuiltAt ? { rebuilt } : {}) }
  }
  // Same-match combos (iteration 157), from the statistics above; posted once a day, like the tickets.
  // A combo that lost a match goes, and new ones take the place of those lost (iteration 176).
  if (payload.combos?.tickets.length || payload.combos?.last) {
    const before = payload.combos
    payload.combos = refillCombos(before, payload, { now: clock() })
    const added = payload.combos.tickets.filter((t) => !before.tickets.some((b) => b.id === t.id)).length
    const withdrawn = before.tickets.length + added - payload.combos.tickets.length
    if (added || withdrawn) plog.log(`[fetch] same-match combos: ${withdrawn} withdrawn, ${added} added`, { withdrawn, added })
  } else {
    const tickets = buildCombos(payload, { now: clock() })
    payload.combos = { builtAt: clock().toISOString(), tickets }
    plog.log(`[fetch] same-match combos built: ${tickets.length}`, { combos: tickets.length })
  }
  const built = payload.accumulators.filter((a) => a.status === 'built')
  const perSize = ACCA_SIZES.map((n) => `${n}×${built.filter((a) => a.size === n).length}`)
  plog.log(`[fetch] accumulator tickets built (size×tickets): ${perSize.join(', ')}`, { tickets: perSize })

  // `out: null` (V-7, Vercel): a read-only filesystem, so no snapshot files; Redis has it all.
  const upcomingDir = out ? join(dirname(out), UPCOMING_DIR) : null
  if (out && upcomingDir) {
    await mkdir(dirname(out), { recursive: true })
    await mkdir(upcomingDir, { recursive: true })
  }
  /** @type {Array<FetchSlate | null>} */
  const nexts = []
  for (const [i, nextISO] of ahead.entries()) {
    nexts.push(await saveNextDay({ fresh: aheadFresh[i], nextISO, load, save, excluded: excludedList, file: upcomingDir ? join(upcomingDir, `${nextISO}.json`) : null, now: clock() }))
  }
  if (upcomingDir) for (const f of await readdir(upcomingDir)) if (!ahead.some((d) => f === `${d}.json`)) await rm(join(upcomingDir, f)).catch(() => {})
  const next = nexts[0]

  // Mixed tickets over today and the next days (I-21): posted batches stay; a new batch when
  // enough new games have appeared since the last one.
  const mixed = addMixedBatch(payload.mixed?.batches ?? [], [payload, ...nexts], { now: clock() })
  if (mixed.batches.length) payload.mixed = { batches: mixed.batches }
  if (mixed.added) plog.log(`[fetch] mixed batch ${mixed.added.batch}: ${mixed.added.tickets.filter((t) => t.status === 'built').length} tickets over ${mixed.added.days.join(', ')} (${mixed.added.newMatches} new games)`)
  // Iteration 76: AI summaries for mixed tickets too (summariseMixed).
  await summariseMixed(payload.mixed?.batches ?? [], mixed.added, { summarise, aiKey, aiModel, sources: payload.sources, deferSummaries, env: process.env })
  if (out) {
    await writeFile(out, JSON.stringify(withoutStatedChances(payload), null, 2))
    plog.log(`[fetch] wrote ${out}`)
  }

  if (jobs && jobId) {
    const status = jobStatus(reports)
    const failed = Object.entries(reports).filter(([, r]) => ['error', 'degraded'].includes(r.status)).map(([id, r]) => `${id}: ${r.error}`)
    try {
      await jobs.finishJob(jobId, { status, error: failed.length ? failed.join('; ') : null, meta: { sources: jobSources, totals: payload.totals } })
      plog.log(`[fetch] job ${jobId}: ${status}`, { jobId, status })
    } catch (e) {
      plog.warn(`[fetch] could not record the job (${/** @type {Error} */ (e).message})`)
    }
  }

  try {
    await save(dateISO, payload)
    plog.log(`[fetch] saved slate ${dateISO} to Redis`, { date: dateISO })
    // Their fingerprints (iteration 195). A failure never fails the run: the next one records them.
    if (posted) {
      try {
        const added = await recordPosted(posted, payload, { now: clock() })
        if (added.length) plog.log(`[fetch] recorded ${added.length} posted set(s) of accumulators`, { recorded: added.map((e) => e.hash) })
      } catch (e) {
        plog.warn(`[fetch] could not record the posted accumulators (${/** @type {Error} */ (e).message})`)
      }
    }
  } catch (e) {
    const err = /** @type {Error} */ (e)
    plog.warn(`[fetch] Redis save failed (is Redis running?): ${err.message}`, { error: err.message })
    if (requireSave) throw new Error(`slate ${dateISO} not saved: ${err.message}`)
  } finally {
    await close().catch(() => {})
  }
  if (!payload.totals.matches) plog.warn(`[fetch] the ${dateISO} slate has no matches; sources: ${Object.entries(reports).map(([id, r]) => `${id} ${r.status} ${r.count}`).join(', ')}`, { date: dateISO })
  plog.log(`[fetch] ${payload.totals.sports} sports, ${payload.totals.matches} matches, ${payload.totals.tips} tips${next ? `; tomorrow ${next.totals.matches} matches` : ''}`, { date: dateISO, sports: payload.totals.sports, matches: payload.totals.matches, tips: payload.totals.tips, ...(next ? { tomorrowMatches: next.totals.matches } : {}) })
  return payload
}

/**
 * Tomorrow's slate (I-20): the games previews dated tomorrow, merged with what earlier runs
 * stored for that date, with provisional tickets (rebuilt every run; the day's own 00:01 build
 * replaces them) and no AI summaries (those come with the final tickets). Saved outside the
 * dated index and written to `file`. Resolves to the slate, or null when there is none.
 */
/**
 * The midnight build's leg rule (2026-12-14): a match some result source will settle, or null
 * for no rule. Only when football-data.org answered in full (`ok`, or `empty` with nothing to
 * cover): without its statistics every game it covers would look unlisted, so on a night it
 * failed (or is not configured) the legs are chosen as before.
 * @param {{ status?: string } | null | undefined} fdReport
 */
export function resultSourceRule(fdReport, env = process.env) {
  if (!['ok', 'empty'].includes(String(fdReport?.status))) return null
  const statarea = statareaEnabled(env)
  return (/** @type {import('../shared/coverage.mjs').CovMatch} */ m, /** @type {string} */ sport) => mayHaveResultSource(m, sport, { statarea })
}

/**
 * @param {{ fresh: FetchSlate | null, nextISO: string, load: (date: string) => Promise<unknown>,
 *   save: (date: string, slate: unknown, opts?: { index?: boolean }) => Promise<unknown>,
 *   excluded?: import('./lib/exclusions.mjs').Excluded[], file: string | null, now?: Date }} p
 * @returns {Promise<FetchSlate | null>}
 */
export async function saveNextDay({ fresh, nextISO, load, save, excluded = [], file, now = new Date() }) {
  /** @type {FetchSlate | null} */
  let prev = null
  try {
    prev = /** @type {FetchSlate | null} */ (await load(nextISO))
  } catch (e) {
    plog.warn(`[fetch] could not read the stored ${nextISO} slate (${/** @type {Error} */ (e).message})`)
  }
  if (!fresh && !prev?.sports?.length) return null
  const next = fresh ?? /** @type {FetchSlate} */ ({ ...prev, sports: [], totals: { sports: 0, matches: 0, tips: 0 } })
  carryForward(prev, next)
  dropExcludedMatches(next, excluded)
  dropOtherDayMatches(next, nextISO)
  next.accumulators = buildAccumulators(next, { now })
  next.accumulatorsMeta = { builtAt: now.toISOString(), provisional: true, ai: { status: 'skipped', count: 0, note: 'Summaries are written for the final tickets at 00:01' } }
  const built = next.accumulators.filter((a) => a.status === 'built').length
  if (file) await writeFile(file, JSON.stringify(withoutStatedChances(next), null, 2))
  try {
    await save(nextISO, next, { index: false })
    plog.log(`[fetch] saved the ${nextISO} slate ahead: ${next.totals.matches} matches, ${built} provisional tickets`, { date: nextISO, matches: next.totals.matches, tickets: built })
  } catch (e) {
    plog.warn(`[fetch] could not save tomorrow's slate (${/** @type {Error} */ (e).message})`)
  }
  return next
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  run().catch((e) => { console.error('[fetch] fatal:', e); process.exit(1) })
}
/* v8 ignore stop */
