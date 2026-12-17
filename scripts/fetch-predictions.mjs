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
import { writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { saveSlate, getSlate, listDates, close as closeStore } from './lib/store.mjs'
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
import { addMixedBatch, mixedBatchForSummaries, MIXED_DAYS } from '../shared/mixed.mjs'
import { loadExcludedMatches, dropExcludedMatches, dropOtherDayMatches, nextDaySlate, gamesOnNoSlate } from './lib/exclusions.mjs'
import { summariseAccumulators, ACCA_AI_TRIES } from './lib/acca-ai.mjs'
import { DEFAULT_MODEL } from './lib/openrouter.mjs'
import { createStatsClient, addMatchStats, memoryCache, FD_PROVIDER } from './lib/match-stats.mjs'
import { localDate, slateZone, addDays } from '../shared/dates.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
export const OUT = join(ROOT, 'public', 'data', 'predictions.json')
/** The next days' slates (I-20, I-21), in a folder next to OUT: upcoming/<date>.json, the static fallback. */
export const UPCOMING_DIR = 'upcoming'
const ENV_FILE = join(ROOT, '.env')

/** Today's slate date: the local date in SLATE_TZ (default Africa/Johannesburg), not UTC (FRESH-01). */
export const todayISO = (now = new Date()) => localDate(now, slateZone())

/** Fetch bettingexpert fixtures for every sport, recording failures per sport. */
export async function fetchAllFixtures() {
  const fixturesBySport = {}
  const errors = []
  let count = 0
  for (const sport of SPORTS) {
    try {
      const fixtures = parseFixtures(await getHtml(`${BASE}/${sport.key}`), sport.key)
      console.log(`[fetch] ${sport.name}: ${fixtures.length} fixtures`)
      fixturesBySport[sport.key] = fixtures
      count += fixtures.length
    } catch (err) {
      console.warn(`[fetch] ${sport.name} failed: ${err.message}`)
      fixturesBySport[sport.key] = { error: err.message }
      errors.push(`${sport.key}: ${err.message}`)
    }
  }
  const rep = providerReport(count, errors.length === SPORTS.length ? errors.join('; ') : null)
  if (errors.length && errors.length < SPORTS.length) { rep.status = 'partial'; rep.error = errors.join('; ').slice(0, 200) }
  return { fixturesBySport, report: rep }
}

/** Layer bookmaker odds into the basketball/cricket extras maps. */
export async function addOddsApi(extras) {
  if (!apiKey()) {
    console.log('[fetch] THE_ODDS_API_KEY not set — skipping odds-api (football/basketball/cricket)')
    return { status: 'skipped', count: 0, error: 'THE_ODDS_API_KEY not configured', at: new Date().toISOString() }
  }
  takeErrors()
  const active = await listActiveSports(['Basketball', 'Cricket', 'Soccer'])
  const leagues = new Set(footballLeagues())
  // Football: only the configured leagues (each costs quota), with totals for the goal model.
  const wanted = active.filter((k) => !k.startsWith('soccer') || leagues.has(k))
  console.log(`[fetch] odds-api sports: ${wanted.join(', ') || 'none'}`)
  let added = 0
  for (const sportKey of wanted) {
    const ourKey = sportKey.startsWith('soccer') ? 'football' : sportKey.startsWith('basketball') ? 'basketball' : 'cricket'
    const opts = ourKey === 'football' ? FOOTBALL_ODDS : undefined
    for (const ev of (await getOdds(sportKey, opts)) || []) {
      const entry = eventToEntry(ev)
      if (!entry) continue
      addOddsEntry(extras[ourKey], entry)
      added++
    }
  }
  const errs = takeErrors()
  return providerReport(added, errs.length && !added ? errs.join('; ') : null)
}

/**
 * A source that normally yields items and now returns none, without an error, most likely
 * failed to parse a changed page: report it as `degraded` (parser drift) rather than empty.
 */
export function markDrift(reports, previousJob) {
  const out = {}
  for (const [id, r] of Object.entries(reports)) {
    const before = previousJob?.meta?.sources?.[id]?.count ?? 0
    // A page that listed rows (all of them filtered out, e.g. kicked off) did parse.
    out[id] = r.status === 'empty' && before > 0 && !(r.listed > 0)
      ? { ...r, status: 'degraded', error: `Returned no items; the previous run (${previousJob.startedAt}) returned ${before}. The page layout may have changed.` }
      : r
  }
  return out
}

/** Overall job status (db JOB_STATUSES) from its per-source reports; switched-off sources do not count. */
export function jobStatus(reports) {
  const ran = Object.values(reports).filter((r) => !['disabled', 'not_configured', 'inactive'].includes(r.status))
  if (!ran.length) return 'skipped'
  if (ran.every((r) => r.status === 'error')) return 'error'
  return ran.some((r) => ['error', 'partial', 'degraded'].includes(r.status)) ? 'partial' : 'ok'
}

// A summary is only started within this many ms of the step's start. One summary can take up
// to 2 × 60 s (two attempts, scripts/lib/acca-ai.mjs), so the step ends by about 270 s, inside
// Vercel's 300 s limit on Hobby (docs/vercel/FACTS.md).
export const SUMMARY_BUDGET_MS = 150_000

/**
 * The scheduled `summaries` step (V-5): writes the missing AI summaries of today's published
 * tickets, as many as the time budget allows, and saves the slate; the next run continues.
 * The tickets and their legs never change here. Resolves to what it did.
 */
export async function fillSummaries({
  dateISO = todayISO(), load = getSlate, save = saveSlate, summarise = summariseAccumulators,
  aiKey = process.env.OPENROUTER_API_KEY, aiModel = process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
  env = process.env, budgetMs = SUMMARY_BUDGET_MS, now = Date.now, log = console.log,
} = {}) {
  const slate = await load(dateISO)
  const ctx = { dateISO, save, summarise, aiKey, aiModel, env, budgetMs, now, log }
  const daily = await fillDailySummaries(slate, ctx)
  // B-13: the day's own tickets come first; mixed ones only when those have nothing left to
  // write and the free allowance has not run out today.
  if (daily.status !== 'nothing' || /allowance/i.test(daily.note ?? '')) return daily
  const mixed = await fillMixedSummaries(slate, ctx)
  return mixed ? { ...daily, mixed } : daily
}

/** True when the free daily allowance ran out on this report earlier the same UTC day. */
function allowanceUsedToday(report, now) {
  return /allowance/i.test(report?.note ?? '') && String(report?.retriedAt ?? '').slice(0, 10) === new Date(now()).toISOString().slice(0, 10)
}

async function fillDailySummaries(slate, { dateISO, save, summarise, aiKey, aiModel, env, budgetMs, now, log }) {
  const before = slate?.accumulatorsMeta?.ai?.status
  if (!slate?.accumulators?.length || !['pending', 'partial', 'error'].includes(before)) {
    return { status: 'nothing', date: dateISO, ai: before ?? null }
  }
  // The free daily allowance ran out earlier this UTC day: no request can succeed before it
  // resets at midnight UTC, so none is sent (the step runs every 15 min overnight, hourly by day).
  if (allowanceUsedToday(slate.accumulatorsMeta?.ai, now)) {
    return { status: 'nothing', date: dateISO, ai: before, note: 'free daily allowance used up; it resets at midnight UTC' }
  }
  // Every missing summary has failed its tries: nothing left worth a request.
  if (!slate.accumulators.some((a) => a.status === 'built' && !a.aiSkipped && !a.ai?.summary && (a.aiTries ?? 0) < ACCA_AI_TRIES)) {
    return { status: 'nothing', date: dateISO, ai: before, note: 'missing summaries have used their tries' }
  }
  if (!aiKey) return { status: 'skipped', date: dateISO, note: 'OPENROUTER_API_KEY not set' }
  const aiMax = Number.parseInt(env.ACCA_AI_MAX ?? '', 10)
  const report = await summarise(slate.accumulators, {
    apiKey: aiKey, model: aiModel, sources: slate.sources, log, onlyMissing: true,
    deadline: now() + budgetMs, now, ...(Number.isInteger(aiMax) ? { max: aiMax } : {}),
  })
  slate.accumulatorsMeta = { ...slate.accumulatorsMeta, ai: { ...report, retriedAt: new Date(now()).toISOString() } }
  await save(dateISO, slate)
  const pending = 'pending' in report ? report.pending : 0
  return { status: report.status, date: dateISO, count: report.count, ...(pending ? { pending } : {}) }
}

/**
 * B-13: summaries for ticket 1 of each size in the day's chosen mixed batch
 * (shared/mixed.mjs mixedBatchForSummaries), within the same time budget. The report is kept on
 * the batch (`batch.ai`), which marks it as the day's summarised batch. Resolves to null when
 * there is nothing to do (no request is sent and nothing is saved).
 */
async function fillMixedSummaries(slate, { dateISO, save, summarise, aiKey, aiModel, env, budgetMs, now, log }) {
  const batch = mixedBatchForSummaries(slate?.mixed?.batches, now())
  if (!batch || !aiKey) return null
  if (allowanceUsedToday(batch.ai, now)) return null
  if (batch.ai && !batch.tickets.some((a) => a.status === 'built' && !a.aiSkipped && !a.ai?.summary && (a.aiTries ?? 0) < ACCA_AI_TRIES)) return null
  // Ticket 1 of each size only, whatever the cap: a size that did not build must not let a
  // ticket 2 take its place.
  for (const a of batch.tickets) if (a.status === 'built' && (a.ticket ?? 1) !== 1) Object.assign(a, { ai: null, aiSkipped: true })
  const firsts = batch.tickets.filter((a) => (a.ticket ?? 1) === 1)
  const aiMax = Number.parseInt(env.ACCA_AI_MAX ?? '', 10)
  const report = await summarise(firsts, {
    apiKey: aiKey, model: aiModel, sources: slate.sources, log, onlyMissing: Boolean(batch.ai),
    deadline: now() + budgetMs, now, ...(Number.isInteger(aiMax) ? { max: aiMax } : {}),
  })
  batch.ai = { ...report, retriedAt: new Date(now()).toISOString() }
  await save(dateISO, slate)
  const pending = 'pending' in report ? report.pending : 0
  return { batch: batch.batch, status: report.status, count: report.count, ...(pending ? { pending } : {}) }
}

export async function run({
  dateISO = todayISO(), out = OUT, save = saveSlate, load = getSlate,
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
  console.log(`[fetch] building slate for ${dateISO}`)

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
    console.warn(`[fetch] database unavailable (${e.message}): all sources enabled, run not recorded`)
    jobs = null
  }
  const gate = (id) => sourceGate(id, { disabled, env })
  for (const id of REGISTRY.map((s) => s.id)) if (gate(id) !== 'enabled') console.log(`[fetch] ${id}: ${gate(id).replace('_', ' ')}, not fetched`)
  const off = (id) => ({ status: gate(id), count: 0, at: new Date().toISOString() })
  const ms = {}
  const timed = async (id, fn) => { const t = Date.now(); try { return await fn() } finally { ms[id] = (ms[id] ?? 0) + Date.now() - t } }
  const none = (id) => ({ map: new Map(), report: off(id), postponed: [], starts: [] })
  takeRetries()

  const [sm, sk, skBasket, skCricket, sa, sv] = await Promise.all([
    gate('sm') === 'enabled' ? timed('sm', scrapeSportsMole) : none('sm'),
    gate('sk') === 'enabled' ? timed('sk', scrapeSportskeeda) : none('sk'),
    gate('sk') === 'enabled' ? timed('sk', () => scrapeSportskeedaSport('basketball', ['https://www.sportskeeda.com/basketball', 'https://www.sportskeeda.com/basketball/nba'])) : none('sk'),
    gate('sk') === 'enabled' ? timed('sk', () => scrapeSportskeedaSport('cricket', ['https://www.sportskeeda.com/cricket'])) : none('sk'),
    gate('sa') === 'enabled' ? timed('sa', () => scrapeStatarea(dateISO)) : none('sa'),
    gate('sv') === 'enabled' ? timed('sv', () => scrapeSoccerVital(dateISO)) : none('sv'),
  ])

  const extras = {
    football: mergeFootballExtras([sm.map, sk.map, sa.map, sv.map], tipsFromProvider, dateISO, { curated: gate('curated') === 'enabled' }),
    basketball: skBasket.map,
    cricket: skCricket.map,
  }
  const oddsReport = gate('oddsapi') === 'enabled' ? await timed('oddsapi', () => addOddsApi(extras)) : off('oddsapi')
  const { fixturesBySport, report: beReport } = gate('bettingexpert') === 'enabled'
    ? await timed('bettingexpert', fetchAllFixtures)
    : { fixturesBySport: {}, report: off('bettingexpert') }

  const sumReports = (...rs) => ({
    status: rs.some((r) => r.status === 'ok') ? (rs.some((r) => r.status === 'error') ? 'partial' : 'ok') : rs.find((r) => r.status === 'error') ? 'error' : 'empty',
    count: rs.reduce((a, r) => a + r.count, 0),
    ...(rs.some((r) => r.error) ? { error: rs.map((r) => r.error).filter(Boolean).join('; ') } : {}),
    at: new Date().toISOString(),
  })

  const retries = takeRetries()
  const hostRetries = (id) => { const h = sourceHost(REGISTRY.find((s) => s.id === id)); return retries[h] ?? 0 }
  const reports = markDrift({
    bettingexpert: beReport,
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
  const model = await loadFootballModel()
  // M-30: the live monitor, from the stored slates' settled matches (read only when a model exists).
  if (model) {
    try {
      const slates = []
      for (const d of await listDates()) slates.push(await load(d))
      model.monitor = monitorModel(slates.filter(Boolean), model)
      for (const [div, m] of Object.entries(model.monitor)) if (m.tripped) console.warn(`[model] ${div}: live monitor tripped on ${m.n} settled matches (e ${m.max.toFixed(1)}); the model is off for it until the next fit`)
    } catch (e) {
      console.warn(`[model] live monitor unavailable (${e.message}); the model is off this run`)
      model.monitor = Object.fromEntries(Object.keys(model.divisions).map((div) => [div, { unavailable: true }]))
    }
  }
  const payload = buildSlate({ dateISO, startedAt, fixturesBySport, extras, providers: reports, model })
  if (jobId) payload.ingest.jobId = jobId

  // A second run on the same day keeps what the first stored: frozen forecasts, results,
  // matches that dropped off fixture pages and the published accumulators.
  let prev = null
  try {
    prev = await load(dateISO)
  } catch (e) {
    console.warn(`[fetch] could not read the stored slate (${e.message}); building fresh`)
  }
  carryForward(prev, payload)

  // Matches excluded by hand (config/excluded-matches.json) leave the slate on every run,
  // also when the stored slate carried them. Published tickets holding one are rebuilt.
  // Why published tickets were rebuilt during the day, shown with them (2026-12-13: today's
  // read "posted 17:29 … posted every day at midnight" with no reason).
  let rebuilt = null
  const excludedList = excluded ?? await loadExcludedMatches()
  const { removed, sizesHit } = dropExcludedMatches(payload, excludedList)
  if (removed.length) {
    console.log(`[fetch] excluded by config/excluded-matches.json: ${removed.join(', ')}`)
    if (sizesHit.length) {
      console.log(`[fetch] rebuilding the published accumulators: sizes ${sizesHit.join(', ')} held an excluded match`)
      rebuilt = { reason: 'excluded', previousBuiltAt: payload.accumulatorsMeta?.builtAt ?? null }
      delete payload.accumulators
      delete payload.accumulatorsMeta
    }
  }
  // A day's slate holds that day's games (I-19): games a preview gave another local date leave
  // it; a ticket holding one is rebuilt below (its leg no longer names a match on the slate).
  const otherDay = dropOtherDayMatches(payload, dateISO)
  if (otherDay.removed.length) console.log(`[fetch] ${otherDay.removed.length} game(s) dated another day left the ${dateISO} slate`)
  // Those dated tomorrow and the day after make those days' slates (I-20, I-21), cut before
  // statistics and tickets.
  const ahead = Array.from({ length: MIXED_DAYS - 1 }, (_, i) => addDays(dateISO, i + 1))
  const aheadFresh = ahead.map((iso) => nextDaySlate(structuredClone(payload), otherDay.taken, iso))
  const onNoSlate = gamesOnNoSlate(otherDay.taken, ahead)
  if (onNoSlate.length) console.log(`[fetch] ${onNoSlate.length} game(s) dated another day are on no slate: ${onNoSlate.slice(0, 12).join('; ')}`)
  // Starts Statarea still lists for games already played (no tip is read from those rows).
  const filledStarts = fillKickoffs(payload, sa.starts ?? [])
  if (filledStarts) console.log(`[fetch] ${filledStarts} match(es) took their kick-off from Statarea's listed starts`)
  // Matches Statarea's page for the day marks postponed: shown as such, never a new ticket's leg.
  const postponedNow = markPostponed(payload, sa.postponed ?? [], clock().toISOString())
  if (postponedNow) console.log(`[fetch] ${postponedNow} match(es) postponed per Statarea`)
  // A ticket whose leg names no match on the slate, or that holds one match twice, is wrong
  // (I-05): rebuild like an excluded match.
  if (payload.accumulators && ticketsNeedRebuild(payload)) {
    console.log('[fetch] rebuilding the published accumulators: a ticket held a match twice or a match no longer on the slate')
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
    console.log(`[fetch] statistics: ${reports.footballdata.count} of ${reports.footballdata.covered} covered matches (${reports.footballdata.requests} requests)${reports.footballdata.error ? `; ${reports.footballdata.error}` : ''}`)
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
    console.log('[fetch] keeping the accumulators already published for this date')
    // Posted while the AI failed (free models are often rate-limited at midnight): fill in the
    // missing summaries now. The tickets, their legs and builtAt stay as published.
    if (aiKey && !deferSummaries && ['error', 'partial', 'pending'].includes(payload.accumulatorsMeta?.ai?.status)) {
      const aiReport = await summarise(payload.accumulators, { apiKey: aiKey, model: aiModel, sources: payload.sources, log: console.log, onlyMissing: true, ...(Number.isInteger(aiMax) ? { max: aiMax } : {}) })
      payload.accumulatorsMeta = { ...payload.accumulatorsMeta, ai: { ...aiReport, retriedAt: new Date().toISOString() } }
    }
  } else {
    // Never a game already started (I-19), nor one no result source will settle.
    const hasResultSource = resultSourceRule(reports.footballdata, process.env)
    payload.accumulators = buildAccumulators(payload, { now: clock(), ...(hasResultSource ? { hasResultSource } : {}) })
    // Deferred: a deadline already passed marks every ticket to summarise as pending (and the
    // ones beyond ACCA_AI_MAX as skipped) without calling the model.
    const aiReport = await summarise(payload.accumulators, { apiKey: aiKey, model: aiModel, sources: payload.sources, log: console.log, ...(Number.isInteger(aiMax) ? { max: aiMax } : {}), ...(deferSummaries ? { deadline: 0 } : {}) })
    payload.accumulatorsMeta = { builtAt: new Date().toISOString(), ai: aiReport, ...(removed.length ? { excludedMatches: removed } : {}), ...(rebuilt?.previousBuiltAt ? { rebuilt } : {}) }
  }
  const built = payload.accumulators.filter((a) => a.status === 'built')
  const perSize = ACCA_SIZES.map((n) => `${n}×${built.filter((a) => a.size === n).length}`)
  console.log(`[fetch] accumulator tickets built (size×tickets): ${perSize.join(', ')}`)

  // `out: null` (V-7, Vercel): a read-only filesystem, so no snapshot files; Redis has it all.
  const upcomingDir = out ? join(dirname(out), UPCOMING_DIR) : null
  if (out) {
    await mkdir(dirname(out), { recursive: true })
    await mkdir(upcomingDir, { recursive: true })
  }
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
  if (mixed.added) console.log(`[fetch] mixed batch ${mixed.added.batch}: ${mixed.added.tickets.filter((t) => t.status === 'built').length} tickets over ${mixed.added.days.join(', ')} (${mixed.added.newMatches} new games)`)
  if (out) {
    await writeFile(out, JSON.stringify(payload, null, 2))
    console.log(`[fetch] wrote ${out}`)
  }

  if (jobs && jobId) {
    const status = jobStatus(reports)
    const failed = Object.entries(reports).filter(([, r]) => ['error', 'degraded'].includes(r.status)).map(([id, r]) => `${id}: ${r.error}`)
    try {
      await jobs.finishJob(jobId, { status, error: failed.length ? failed.join('; ') : null, meta: { sources: jobSources, totals: payload.totals } })
      console.log(`[fetch] job ${jobId}: ${status}`)
    } catch (e) {
      console.warn(`[fetch] could not record the job (${e.message})`)
    }
  }

  try {
    await save(dateISO, payload)
    console.log(`[fetch] saved slate ${dateISO} to Redis`)
  } catch (e) {
    console.warn(`[fetch] Redis save failed (is Redis running?): ${e.message}`)
    if (requireSave) throw new Error(`slate ${dateISO} not saved: ${e.message}`)
  } finally {
    await close().catch(() => {})
  }
  console.log(`[fetch] ${payload.totals.sports} sports, ${payload.totals.matches} matches, ${payload.totals.tips} tips${next ? `; tomorrow ${next.totals.matches} matches` : ''}`)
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
 */
export function resultSourceRule(fdReport, env = process.env) {
  if (!['ok', 'empty'].includes(fdReport?.status)) return null
  const statarea = statareaEnabled(env)
  return (m, sport) => mayHaveResultSource(m, sport, { statarea })
}

export async function saveNextDay({ fresh, nextISO, load, save, excluded = [], file, now = new Date() }) {
  let prev = null
  try {
    prev = await load(nextISO)
  } catch (e) {
    console.warn(`[fetch] could not read the stored ${nextISO} slate (${e.message})`)
  }
  if (!fresh && !prev?.sports?.length) return null
  const next = fresh ?? { ...prev, sports: [], totals: { sports: 0, matches: 0, tips: 0 } }
  carryForward(prev, next)
  dropExcludedMatches(next, excluded)
  dropOtherDayMatches(next, nextISO)
  next.accumulators = buildAccumulators(next, { now })
  next.accumulatorsMeta = { builtAt: now.toISOString(), provisional: true, ai: { status: 'skipped', count: 0, note: 'Summaries are written for the final tickets at 00:01' } }
  const built = next.accumulators.filter((a) => a.status === 'built').length
  if (file) await writeFile(file, JSON.stringify(next, null, 2))
  try {
    await save(nextISO, next, { index: false })
    console.log(`[fetch] saved the ${nextISO} slate ahead: ${next.totals.matches} matches, ${built} provisional tickets`)
  } catch (e) {
    console.warn(`[fetch] could not save tomorrow's slate (${e.message})`)
  }
  return next
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  run().catch((e) => { console.error('[fetch] fatal:', e); process.exit(1) })
}
/* v8 ignore stop */
