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
import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { saveSlate, getSlate, close as closeStore } from './lib/store.mjs'
import { listActiveSports, getOdds, eventToEntry, apiKey, takeErrors, footballLeagues, FOOTBALL_ODDS } from './lib/odds-api.mjs'
import { getHtml } from './lib/http.mjs'
import {
  BASE, SPORTS, parseFixtures, scrapeSportsMole, scrapeSportskeeda, scrapeSportskeedaSport,
  tipsFromProvider, providerReport,
} from './lib/providers.mjs'
import { buildSlate, mergeFootballExtras, addOddsEntry, carryForward, CURATED_DATE } from './lib/slate.mjs'
import { buildAccumulators } from '../shared/accumulators.mjs'
import { summariseAccumulators } from './lib/acca-ai.mjs'
import { DEFAULT_MODEL } from './lib/openrouter.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
export const OUT = join(ROOT, 'public', 'data', 'predictions.json')
const ENV_FILE = join(ROOT, '.env')

const todayISO = () => new Date().toISOString().slice(0, 10)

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

export async function run({
  dateISO = todayISO(), out = OUT, save = saveSlate, load = getSlate,
  aiKey = process.env.OPENROUTER_API_KEY, aiModel = process.env.OPENROUTER_MODEL || DEFAULT_MODEL, summarise = summariseAccumulators,
} = {}) {
  const startedAt = new Date().toISOString()
  console.log(`[fetch] building slate for ${dateISO}`)

  const [sm, sk, skBasket, skCricket] = await Promise.all([
    scrapeSportsMole(),
    scrapeSportskeeda(),
    scrapeSportskeedaSport('basketball', ['https://www.sportskeeda.com/basketball', 'https://www.sportskeeda.com/basketball/nba']),
    scrapeSportskeedaSport('cricket', ['https://www.sportskeeda.com/cricket']),
  ])

  const extras = {
    football: mergeFootballExtras([sm.map, sk.map], tipsFromProvider, dateISO),
    basketball: skBasket.map,
    cricket: skCricket.map,
  }
  const oddsReport = await addOddsApi(extras)
  const { fixturesBySport, report: beReport } = await fetchAllFixtures()

  const sumReports = (...rs) => ({
    status: rs.some((r) => r.status === 'ok') ? (rs.some((r) => r.status === 'error') ? 'partial' : 'ok') : rs.find((r) => r.status === 'error') ? 'error' : 'empty',
    count: rs.reduce((a, r) => a + r.count, 0),
    ...(rs.some((r) => r.error) ? { error: rs.map((r) => r.error).filter(Boolean).join('; ') } : {}),
    at: new Date().toISOString(),
  })

  const payload = buildSlate({
    dateISO,
    startedAt,
    fixturesBySport,
    extras,
    providers: {
      bettingexpert: beReport,
      sm: sm.report,
      sk: sumReports(sk.report, skBasket.report, skCricket.report),
      oddsapi: oddsReport,
      // FootballWhispers / DailySports / JohnnyBet: a static curated set, not a live feed.
      curated: { status: dateISO === CURATED_DATE ? 'ok' : 'inactive', count: 0, at: startedAt, note: `Curated tips apply to ${CURATED_DATE} only` },
    },
  })

  // A second run on the same day keeps what the first stored: frozen forecasts, results,
  // matches that dropped off fixture pages and the published accumulators.
  let prev = null
  try {
    prev = await load(dateISO)
  } catch (e) {
    console.warn(`[fetch] could not read the stored slate (${e.message}); building fresh`)
  }
  carryForward(prev, payload)

  // BetPredict's own accumulators: deterministic selection from the slate, then an
  // AI-written summary of each (the AI never picks legs). Built once per date.
  if (payload.accumulators) {
    console.log('[fetch] keeping the accumulators already published for this date')
  } else {
    payload.accumulators = buildAccumulators(payload)
    const aiReport = await summarise(payload.accumulators, { apiKey: aiKey, model: aiModel, sources: payload.sources, log: console.log })
    payload.accumulatorsMeta = { builtAt: new Date().toISOString(), ai: aiReport }
  }
  const built = payload.accumulators.filter((a) => a.status === 'built').map((a) => a.size)
  console.log(`[fetch] accumulators built: ${built.join(', ') || 'none'}`)

  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(payload, null, 2))
  console.log(`[fetch] wrote ${out}`)

  try {
    await save(dateISO, payload)
    console.log(`[fetch] saved slate ${dateISO} to Redis`)
  } catch (e) {
    console.warn(`[fetch] Redis save failed (is Redis running?): ${e.message}`)
  } finally {
    await closeStore().catch(() => {})
  }
  console.log(`[fetch] ${payload.totals.sports} sports, ${payload.totals.matches} matches, ${payload.totals.tips} tips`)
  return payload
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  run().catch((e) => { console.error('[fetch] fatal:', e); process.exit(1) })
}
/* v8 ignore stop */
