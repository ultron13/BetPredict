// End-to-end test server (backlog B17). The real Express app and the production build,
// with every outside dependency replaced, so a run never touches Redis, the network or
// OpenRouter:
//   store      a slate dated today (local) with its accumulator tickets, yesterday's slate
//              with settled matches, four older days (one settled match each) so the day
//              strip scrolls on a phone as it does with live data, and tomorrow's and the day
//              after's slates (local dates, not in the index), so the day switch shows all
//              four buttons with counts (B-36); built from the unit-test fixtures
//   db         the in-memory database, with one administrator and one finished fetch run
//   refresher  a stand-in for the fetch + settle child processes: a run takes about a second
//   assistant  a scripted model that answers in OpenRouter's streamed (SSE) format
// Usage: node e2e/server.mjs   (after `npm run build`; port E2E_PORT, default 4317)
import { LEGAL_PUBLISHED, TERMS_VERSION } from '../shared/pages.mjs'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createApp } from '../server/app.mjs'
import { createAssistant } from '../server/assistant.mjs'
import { hashPassword } from '../server/auth.mjs'
import { createDb, memoryKv } from '../scripts/lib/db.mjs'
import { slate, match, tip } from '../tests/fixtures.mjs'
import { recordPosted } from '../scripts/lib/posted-record.mjs'
import { buildCombos } from '../shared/match-combos.mjs'
import { buildAccumulators } from '../shared/accumulators.mjs'
import { addDays, localDate, slateZone } from '../shared/dates.mjs'
import { loadFootballModel, footballModelForecast } from '../scripts/lib/models/football-model.mjs'
import { E2E_NOW } from './now.mjs'

export const PORT = Number(process.env.E2E_PORT || 4317)
export const ADMIN = { email: 'admin@e2e.test', password: 'e2e-admin-password' }
/** The browser's local date `offset` days from now, as the app's daysAhead() computes it. */
// Dates in the slates' zone, as the app's "today" (slateToday, 2026-12-14): not UTC ones (from
// 22:00 UTC the UTC date was still yesterday and E2E-10 failed every night, I-24), and not the
// machine's local ones, which differ from the app's wherever the runner is not on SAST.
const localDay = (offset) => addDays(localDate(E2E_NOW, slateZone()), offset)
export const TODAY = localDay(0)
export const YESTERDAY = localDay(-1)

// Football: home-win prices 1.50, 1.60, … so a slip's combined odds are easy to check by hand.
const FOOTBALL = [['Arsenal', 'Chelsea'], ['Brighton', 'Everton'], ['Fulham', 'Burnley'], ['Leeds', 'Wolves'], ['Spurs', 'Villa'], ['Newcastle', 'Brentford']]
export const HOME_ODDS = FOOTBALL.map((_, i) => Math.round((1.5 + i * 0.1) * 100) / 100)

// The published football model (M-12/M-13), from a fixture file through the real loader and
// gate; its fit is dated three days ago so the 14-day freshness check passes. Only Arsenal v
// Chelsea is in the fixture's league and teams, so only that match gets model provenance.
const MODEL = await loadFootballModel(resolve(import.meta.dirname, 'fixtures', 'football-dc.json'))
if (!MODEL) throw new Error('e2e/fixtures/football-dc.json is missing or invalid')
MODEL.divisions.E0.fitDate = localDay(-3)

function withModel(m) {
  const f = footballModelForecast({ ...m, league: 'Premier League' }, MODEL, TODAY)
  if (!f.probs) return m
  return { ...m, league: 'Premier League', modelInfo: f.meta, forecasts: { ...m.forecasts, model: { probs: [f.probs.home, f.probs.draw, f.probs.away], createdAt: new Date().toISOString() } } }
}

function e2eSlate() {
  const fixture = ([home, away], i) => {
    const odds = HOME_ODDS[i]
    const p = Math.round((1 / odds) * 1000) / 1000
    return match({
      id: `${home.toLowerCase()}-vs-${away.toLowerCase()}`, home, away, kickoff: `${String(18 + (i % 4)).padStart(2, '0')}:00`,
      link: null, probs: { home: p, draw: 0.2, away: Math.round((0.8 - p) * 1000) / 1000 }, probsSource: 'model', hasExpert: i < 2,
      tips: [
        tip('model', 'Match Result', `${home} to win`, { prob: p, odds, oddsKind: 'model-fair', confidence: 4, modelVersion: 'test' }),
        tip('model', 'Total Goals', 'Over 1.5', { prob: 0.75, odds: 1.33, oddsKind: 'model-fair', confidence: 3, modelVersion: 'test' }),
        ...(i < 2 ? [tip('sm', 'Match Result', `${home} to win`), tip('sk', 'Match Result', `${home} to win`)] : []),
      ],
    })
  }
  const nba = match({
    id: 'celtics-vs-knicks', sport: 'basketball', home: 'Celtics', away: 'Knicks', kickoff: '23:30', link: null,
    probs: { home: 0.62, away: 0.38 }, probsSource: 'market',
    tips: [tip('oddsapi', 'Moneyline', 'Celtics to win', { prob: 0.62, odds: 1.55, oddsKind: 'bookmaker' })],
  })
  const s = slate(TODAY, [
    { key: 'football', name: 'Football', icon: '⚽', count: FOOTBALL.length, matches: FOOTBALL.map(fixture).map(withModel) },
    { key: 'basketball', name: 'Basketball', icon: '🏀', count: 1, matches: [nba] },
  ])
  const at = new Date().toISOString()
  const base = { ...s, generatedAt: at, ingest: { finishedAt: at, providers: { model: { status: 'ok', count: 12, at }, sm: { status: 'ok', count: 2, at } } } }
  // Combos (iteration 157): the first four football matches with a season behind them.
  const rates = { lambda: 2.1, mu: 0.8, avgHome: 1.5, avgAway: 1.2, home: { games: 16, scored: 34, conceded: 12 }, away: { games: 16, scored: 14, conceded: 26 } }
  const played = s.sports[0].matches.slice(0, 4).map((m) => ({ ...m, kickoffUtc: new Date(Date.now() + 3_600_000).toISOString(), stats: { competition: { name: 'Premier League' }, rates } }))
  const combos = { builtAt: at, tickets: buildCombos({ slateDate: TODAY, sports: [{ key: 'football', matches: played }] }, { now: new Date() }) }
  return { ...base, combos, accumulators: buildAccumulators(base), accumulatorsMeta: { builtAt: at, ai: { status: 'skipped', count: 0 } } }
}

// Yesterday: three settled matches (won, lost, void) and one still pending.
export const SETTLED = [
  { home: 'Derby', away: 'Stoke', score: '2-0', status: 'won', pick: 'Derby to win' },
  { home: 'Hull', away: 'Luton', score: '0-1', status: 'lost', pick: 'Hull to win' },
  { home: 'Millwall', away: 'Reading', score: '1-1', status: 'void', pick: 'Millwall -0.25', market: 'Asian Handicap' },
]
function yesterdaySlate() {
  const settled = SETTLED.map((r) => {
    const t = tip('sm', r.market ?? 'Match Result', r.pick)
    return match({
      id: `${r.home.toLowerCase()}-vs-${r.away.toLowerCase()}`, home: r.home, away: r.away, kickoff: '15:00', link: null, hasExpert: true, tips: [t],
      result: { status: r.status, score: r.score, tip: { source: 'sm', market: t.market, pick: r.pick }, tipResults: [r.status], settledAt: `${YESTERDAY}T22:00:00.000Z` },
    })
  })
  const pending = match({ id: 'qpr-vs-oxford', home: 'QPR', away: 'Oxford', kickoff: '20:00', link: null, hasExpert: true, tips: [tip('sm', 'Match Result', 'QPR to win')] })
  const s = slate(YESTERDAY, [{ key: 'football', name: 'Football', icon: '⚽', count: 4, matches: [...settled, pending] }])
  s.generatedAt = `${YESTERDAY}T08:00:00.000Z`
  return s
}

// B-36: with only two retained days and no next-day slates, the 320 px check (UI-RESP-01) could
// not see the overflow live data caused (B-33). Distinct teams per day: the same teams on
// adjacent slates would be one fixture (I-01).
/** @type {Array<[string, string]>} */
const OLDER = [['Barnsley', 'Wrexham'], ['Ipswich', 'Norwich'], ['Wigan', 'Bolton'], ['Exeter', 'Plymouth']]
export const OLDER_DAYS = OLDER.map((_, i) => localDay(-(i + 2)))
function olderSlate([home, away], i) {
  const date = OLDER_DAYS[i]
  const t = tip('sm', 'Match Result', `${home} to win`)
  const s = slate(date, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({
    id: `${home.toLowerCase()}-vs-${away.toLowerCase()}`, home, away, kickoff: '15:00', link: null, hasExpert: true, tips: [t],
    result: { status: 'won', score: '2-0', tip: { source: 'sm', market: t.market, pick: t.pick }, tipResults: ['won'], settledAt: `${date}T22:00:00.000Z` },
  })] }])
  s.generatedAt = `${date}T08:00:00.000Z`
  return s
}
export const AHEAD_DAYS = [localDay(1), localDay(2)]
const AHEAD = [[['Celtic', 'Rangers'], ['Hearts', 'Hibs']], [['Ajax', 'PSV'], ['Porto', 'Benfica']]]
function aheadSlate(date, pairs) {
  const s = slate(date, [{ key: 'football', name: 'Football', icon: '⚽', count: pairs.length, matches: pairs.map(([home, away]) => match({
    id: `${home.toLowerCase()}-vs-${away.toLowerCase()}`, home, away, kickoff: '15:00', link: null, hasExpert: true, tips: [tip('sm', 'Match Result', `${home} to win`)],
  })) }])
  s.generatedAt = `${TODAY}T08:00:00.000Z`
  return s
}

/** The admin Refresh panel's runner without child processes: one run at a time, ~1 s long. */
export function fakeRefresher({ ms = 1000 } = {}) {
  let current = null
  let last = null
  return {
    running: () => current,
    last: () => last,
    start(by) {
      if (current) return null
      const startedAt = new Date().toISOString()
      current = { startedAt, by: by ?? null, pid: null, steps: ['fetch', 'settle'], step: 'fetch' }
      setTimeout(() => {
        last = { startedAt, endedAt: new Date().toISOString(), by: by ?? null, exitCode: 0, steps: [{ name: 'fetch', exitCode: 0 }, { name: 'settle', exitCode: 0 }] }
        current = null
      }, ms)
      return current
    },
  }
}

// ---------- scripted model ----------
const sse = (chunks) => new Response(new ReadableStream({
  start(c) {
    const enc = new TextEncoder()
    for (const ch of chunks) c.enqueue(enc.encode(`data: ${JSON.stringify(ch)}\n\n`))
    c.enqueue(enc.encode('data: [DONE]\n\n'))
    c.close()
  },
}), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })

/**
 * Round 0 of "… N-leg accumulator …" calls build_accumulator {legs: N}; every other turn
 * (and the round after a tool call) answers with short text. Both chat() (JSON) and
 * chatStream() (SSE) requests are served.
 */
export async function scriptedModel(_url, opts) {
  const body = JSON.parse(opts.body)
  const msgs = body.messages
  const lastUser = msgs.findLastIndex((m) => m.role === 'user')
  const round = msgs.slice(lastUser + 1).filter((m) => m.role === 'assistant').length
  const legs = /(\d+)-leg/.exec(msgs[lastUser]?.content ?? '')?.[1]
  const call = round === 0 && legs ? { id: 'call_e2e_1', name: 'build_accumulator', arguments: JSON.stringify({ legs: Number(legs) }) } : null
  const text = call ? null : legs ? `I built a ${legs}-leg accumulator from today's slate.` : 'This is the end-to-end test model.'
  if (!body.stream) {
    const message = call ? { content: null, tool_calls: [{ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } }] } : { content: text }
    return new Response(JSON.stringify({ model: 'e2e/scripted', usage: { total_tokens: 1 }, choices: [{ message, finish_reason: call ? 'tool_calls' : 'stop' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return call
    ? sse([{ model: 'e2e/scripted', choices: [{ delta: { tool_calls: [{ index: 0, id: call.id, function: { name: call.name, arguments: call.arguments } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { total_tokens: 1 } }])
    : sse([{ model: 'e2e/scripted', choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 1 } }])
}

export async function startE2eServer({ port = PORT } = {}) {
  const s = e2eSlate()
  const y = yesterdaySlate()
  /** @type {Map<string, object>} */
  const byDate = new Map([[TODAY, s], [YESTERDAY, y], ...OLDER.map((pair, i) => /** @type {[string, object]} */ ([OLDER_DAYS[i], olderSlate(pair, i)]))])
  const retained = [...byDate.keys()]
  AHEAD_DAYS.forEach((d, i) => { if (!byDate.has(d)) byDate.set(d, aheadSlate(d, AHEAD[i])) })
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  await db.createUser({ email: ADMIN.email, passwordHash: await hashPassword(ADMIN.password), role: 'admin', terms: TERMS_VERSION })
  const job = await db.createJob('fetch', {})
  await db.finishJob(job.id, { status: 'ok', meta: { sources: { model: { status: 'ok', count: 12 }, sm: { status: 'ok', count: 2 } } } })
  // What was posted today, with its fingerprints (iteration 195).
  const postedLog = []
  const postedFiles = new Map()
  await recordPosted({ listPosted: async () => [...postedLog], appendPosted: async (e, text) => { postedLog.push(e); postedFiles.set(e.hash, text); return true } }, byDate.get(TODAY))
  const store = { listDates: async () => retained, getSlate: async (d) => byDate.get(d) ?? null, getSlates: async (ds) => ds.map((d) => byDate.get(d)).filter(Boolean), ping: async () => true,
    listPosted: async () => postedLog, getPosted: async (h) => postedLog.find((e) => e.hash === h) ?? null, getPostedFile: async (h) => postedFiles.get(h) ?? null }
  const app = createApp({
    store, db, distDir: resolve(import.meta.dirname, '../dist'), log: () => {},
    // Page loads make several API calls each; the per-minute limits are for the public internet.
    rateLimitPerMin: 100_000, assistantRatePerMin: 1000, loginLimitPerWindow: 1000, registerLimitPerWindow: 1000,
    assistant: createAssistant({ apiKey: 'e2e', fetchImpl: scriptedModel }),
    refresher: fakeRefresher(), refreshLimitPerWindow: 1000,
    termsVersion: LEGAL_PUBLISHED ? TERMS_VERSION : null, // as server/build.mjs
    mfaKey: randomBytes(32), // two-step sign-in (B-31-b-2); a fresh key each run
  })
  return new Promise((ok) => { const srv = app.listen(port, () => ok(srv)) })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await startE2eServer()
  console.log(`e2e server on http://localhost:${PORT} (slate ${TODAY})`)
}
