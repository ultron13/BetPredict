// End-to-end test server (backlog B17). The real Express app and the production build,
// with every outside dependency replaced, so a run never touches Redis, the network or
// OpenRouter:
//   store      a slate dated today (UTC), built from the unit-test fixtures
//   db         the in-memory database, with one administrator and one finished fetch run
//   assistant  a scripted model that answers in OpenRouter's streamed (SSE) format
// Usage: node e2e/server.mjs   (after `npm run build`; port E2E_PORT, default 4317)
import { resolve } from 'node:path'
import { createApp } from '../server/app.mjs'
import { createAssistant } from '../server/assistant.mjs'
import { hashPassword } from '../server/auth.mjs'
import { createDb, memoryKv } from '../scripts/lib/db.mjs'
import { slate, match, tip } from '../tests/fixtures.mjs'

export const PORT = Number(process.env.E2E_PORT || 4317)
export const ADMIN = { email: 'admin@e2e.test', password: 'e2e-admin-password' }
export const TODAY = new Date().toISOString().slice(0, 10)

// Football: home-win prices 1.50, 1.60, … so a slip's combined odds are easy to check by hand.
const FOOTBALL = [['Arsenal', 'Chelsea'], ['Brighton', 'Everton'], ['Fulham', 'Burnley'], ['Leeds', 'Wolves'], ['Spurs', 'Villa'], ['Newcastle', 'Brentford']]
export const HOME_ODDS = FOOTBALL.map((_, i) => Math.round((1.5 + i * 0.1) * 100) / 100)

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
    { key: 'football', name: 'Football', icon: '⚽', count: FOOTBALL.length, matches: FOOTBALL.map(fixture) },
    { key: 'basketball', name: 'Basketball', icon: '🏀', count: 1, matches: [nba] },
  ])
  s.generatedAt = new Date().toISOString()
  s.ingest = { finishedAt: s.generatedAt, providers: { model: { status: 'ok', count: 12, at: s.generatedAt }, sm: { status: 'ok', count: 2, at: s.generatedAt } } }
  return s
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
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  await db.createUser({ email: ADMIN.email, passwordHash: await hashPassword(ADMIN.password), role: 'admin' })
  const job = await db.createJob('fetch', {})
  await db.finishJob(job.id, { status: 'ok', meta: { sources: { model: { status: 'ok', count: 12 }, sm: { status: 'ok', count: 2 } } } })
  const store = { listDates: async () => [TODAY], getSlate: async (d) => (d === TODAY ? s : null), getSlates: async (ds) => (ds.includes(TODAY) ? [s] : []), ping: async () => true }
  const app = createApp({
    store, db, distDir: resolve(import.meta.dirname, '../dist'), log: () => {},
    // Page loads make several API calls each; the per-minute limits are for the public internet.
    rateLimitPerMin: 100_000, assistantRatePerMin: 1000, loginLimitPerWindow: 1000,
    assistant: createAssistant({ apiKey: 'e2e', fetchImpl: scriptedModel }),
  })
  return new Promise((ok) => { const srv = app.listen(port, () => ok(srv)) })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await startE2eServer()
  console.log(`e2e server on http://localhost:${PORT} (slate ${TODAY})`)
}
