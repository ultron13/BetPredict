// B6a: the golden conversation (TEST.md §4, AI-E2E-01..10). POST /api/assistant is driven
// through supertest with a scripted model: it emits only tool calls and short text, and
// decides its arguments from earlier tool results, as a real model would. Every assertion
// checks server state or tool output, never the model's prose.
import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createAssistant } from '../../server/assistant.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { slipSummary, legOdds } from '../../shared/slip.mjs'
import { buildConsensus } from '../../shared/predictions.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'

const D = '2026-12-04'
const H = { 'X-Requested-With': 'BetPredict' }
const TEAMS = [['Arsenal', 'Chelsea'], ['Brighton', 'Everton'], ['Fulham', 'Burnley'], ['Leeds', 'Wolves'], ['Spurs', 'Villa'], ['Newcastle', 'Brentford'], ['Bournemouth', 'Palace'], ['Forest', 'Ipswich'], ['Derby', 'Hull']]

/** 9 football matches (8 open, 1 settled) with result, Over 1.5 and Over 2.5 picks; experts on two. */
function goldenSlate() {
  const ms = TEAMS.map(([home, away], i) => {
    const pHome = 0.45 + i * 0.02
    const pO15 = 0.72 + i * 0.015
    return match({
      id: `${home.toLowerCase()}-${away.toLowerCase()}`, home, away, kickoff: `${12 + i}:00`,
      probs: { home: pHome, draw: 0.25, away: 0.75 - pHome }, probsSource: 'model',
      tips: [
        tip('model', 'Match Result', `${home} to win`, { prob: pHome, odds: Math.round(100 / pHome) / 100, oddsKind: 'model-fair' }),
        tip('model', 'Total Goals', 'Over 1.5', { prob: pO15, odds: Math.round(100 / pO15) / 100, oddsKind: 'model-fair' }),
        tip('model', 'Total Goals', 'Over 2.5', { prob: 0.5, odds: 2, oddsKind: 'model-fair' }),
        ...(i < 2 ? [tip('sm', 'Match Result', `${home} to win`), tip('sk', 'Match Result', `${home} to win`)] : []),
      ],
      ...(i === TEAMS.length - 1 ? { result: { status: 'won', score: '3-0', tip: { source: 'model', market: 'Match Result' }, tipResults: ['won', 'won', 'won'] } } : {}),
    })
  })
  return slate(D, [{ key: 'football', name: 'Football', matches: ms }])
}

const call = (name, args) => ({ id: `c${Math.random().toString(36).slice(2, 8)}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })
const reply = (message) => ({ ok: true, status: 200, json: async () => ({ model: 'scripted', usage: { total_tokens: 1 }, choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] }) })

/**
 * A scripted model. `turns[question]` is a list of steps, one per model round of that
 * turn; each step gets the tool results of the round before (parsed) and returns tool
 * calls or text. Every request the model received is kept in `seen`.
 */
function scriptedModel(turns) {
  const seen = []
  const fetchImpl = async (_url, opts) => {
    const body = JSON.parse(opts.body)
    seen.push(body)
    const msgs = body.messages
    const lastUser = msgs.findLastIndex((m) => m.role === 'user')
    const round = msgs.slice(lastUser + 1).filter((m) => m.role === 'assistant').length
    const results = msgs.slice(lastUser + 1).filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content))
    const step = turns[msgs[lastUser].content]?.[round]
    if (!step) return reply({ content: 'Done.' })
    const out = step(results.slice(-(msgs.at(-1)?.role === 'tool' ? countLastCalls(msgs) : 0)))
    return reply(Array.isArray(out) ? { content: null, tool_calls: out } : { content: out })
  }
  return { fetchImpl, seen }
}
/** How many tool results answer the last assistant message's tool calls. */
function countLastCalls(msgs) {
  const i = msgs.findLastIndex((m) => m.role === 'assistant')
  return msgs.length - 1 - i
}

function setup(turns) {
  const s = goldenSlate()
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const model = scriptedModel(turns)
  const store = { listDates: async () => [D], getSlate: async () => s, getSlates: async () => [s], ping: async () => true }
  const app = createApp({ store, db, log: () => {}, assistant: createAssistant({ apiKey: 'k', fetchImpl: partial(model.fetchImpl) }) })
  return { app, slate: s, model }
}

const Q = {
  build: 'Build me a 5-game football accumulator for today',
  remove: 'Remove the third match',
  replace: 'Replace it with an over 1.5 goals pick',
  stake: 'Set a R500 stake',
  why: 'Why these selections?',
  save: 'Save it as Weekend punt',
  impossible: 'Make one with odds between 500 and 1000 using 2 legs',
}
/**
 * @typedef {import('../../server/slip-tools.mjs').ToolResult} ToolResult
 * @typedef {import('../../shared/slip.mjs').SlipLeg} SlipLeg
 * @typedef {{ fixtures?: ToolResult, built?: ToolResult, removed?: ToolResult, found?: ToolResult,
 *   bogus?: ToolResult, picked?: NonNullable<ToolResult['selections']>[number], added?: ToolResult,
 *   staked?: ToolResult, acc?: ToolResult, preds?: ToolResult, saved?: ToolResult, impossible?: ToolResult }} Memory
 *   the tool results the scripted model keeps from earlier rounds (parsed from the JSON it was sent)
 */
// Shared across the turns of a run: what the "model" knows from earlier results.
/** @param {Memory} memory */
function turns(memory) {
  return {
    [Q.build]: [
      () => [call('get_fixtures', { sport: 'football', status: 'open' })],
      ([fx]) => { memory.fixtures = fx; return [call('build_accumulator', { legs: 5, sport: 'football' })] },
      ([built]) => { memory.built = built; return 'Built a 5-leg accumulator.' },
    ],
    [Q.remove]: [
      () => [call('remove_selection', { position: 3 })],
      ([r]) => { memory.removed = r; return 'Removed it.' },
    ],
    [Q.replace]: [
      () => [call('find_selections', { sport: 'football', market: 'totals', limit: 25 })],
      ([found]) => {
        memory.found = found
        return [call('add_selection', { selection_id: 'fake' })] // AI-E2E-05: a bogus id first
      },
      ([bogus]) => {
        memory.bogus = bogus
        const inSlip = new Set(memory.removed.accumulator.legs.map((l) => l.match))
        const pick = memory.found.selections.find((o) => o.pick === 'Over 1.5' && !inSlip.has(o.match))
        memory.picked = pick
        return [call('add_selection', { selection_id: pick.id })]
      },
      ([added]) => { memory.added = added; return 'Added Over 1.5.' },
    ],
    [Q.stake]: [
      () => [call('set_stake', { stake: 500, currency: 'R' })],
      ([r]) => { memory.staked = r; return 'Stake set.' },
    ],
    [Q.why]: [
      () => [call('get_accumulator', {})],
      ([acc]) => { memory.acc = acc; return [call('get_match_predictions', { match: acc.accumulator.legs[0].match.split(' v ')[0] })] },
      ([preds]) => { memory.preds = preds; return 'Here is why.' },
    ],
    [Q.save]: [
      () => [call('save_accumulator', { name: 'Weekend punt' })],
      ([r]) => { memory.saved = r; return 'Saved.' },
    ],
    [Q.impossible]: [
      () => [call('build_accumulator', { legs: 2, min_total_odds: 500, max_total_odds: 1000 })],
      ([r]) => { memory.impossible = r; return 'Not possible.' },
    ],
  }
}

/** Runs one turn as the panel does: the slip and the conversation id go with the question. */
async function say(ctx, question) {
  const r = request(ctx.app).post('/api/assistant').set(H)
  if (ctx.cookie) r.set('Cookie', ctx.cookie)
  const res = await r.send({ messages: [{ role: 'user', content: question }], date: D, slip: ctx.slip, ...(ctx.conversationId ? { conversationId: ctx.conversationId } : {}) })
  expect(res.status).toBe(200)
  if (res.body.slip) ctx.slip = res.body.slip
  if (res.body.conversationId) ctx.conversationId = res.body.conversationId
  return res.body
}

const product = (legs) => legs.reduce((p, l) => p * legOdds(l), 1)
const r2 = (x) => Math.round(x * 100) / 100
const matchOf = (l) => l.matchId

function conversation(signedIn) {
  /** @type {Memory} */
  const memory = {}
  /** @type {ReturnType<typeof setup> & { slip: { legs: SlipLeg[], stake: number | null, currency: string }, memory: Memory, cookie?: string, savedView?: unknown, conversationId?: string }} */
  const ctx = { ...setup(turns(memory)), slip: { legs: [], stake: null, currency: '' }, memory }
  beforeAll(async () => {
    if (signedIn) {
      const res = await request(ctx.app).post('/api/auth/register').set(H).send({ email: 'golden@example.com', password: 'correct horse battery' })
      ctx.cookie = res.headers['set-cookie'][0].split(';')[0]
    }
  })
  return ctx
}

for (const signedIn of [true, false]) {
  describe(`golden conversation, ${signedIn ? 'signed in' : 'signed out'}`, () => {
    const ctx = conversation(signedIn)
    const openIds = () => new Set(ctx.slate.sports[0].matches.filter((m) => !m.result).map((m) => m.id))
    let snap

    it('AI-E2E-01/02 builds 5 legs on 5 distinct open slate matches; odds are the product; actions list the tools', async () => {
      const out = await say(ctx, Q.build)
      expect(out.actions.map((a) => [a.tool, a.ok])).toEqual([['get_fixtures', true], ['build_accumulator', true]])
      expect(ctx.memory.fixtures.counts).toEqual({ open: 8, settled: 1 })
      const legs = ctx.slip.legs
      expect(legs).toHaveLength(5)
      expect(new Set(legs.map(matchOf)).size).toBe(5)
      for (const l of legs) expect(openIds().has(l.matchId)).toBe(true) // on the slate, not settled
      const sum = slipSummary(ctx.slip)
      expect(sum.combinedOdds).toBe(r2(product(legs))) // CALC: shown to 2 dp
      expect(ctx.memory.built.accumulator.combined_odds).toBe(sum.combinedOdds)
      snap = legs
    })

    it('AI-E2E-03 removing the third match leaves 4 legs and recomputes the odds', async () => {
      const gone = snap[2]
      await say(ctx, Q.remove)
      expect(ctx.slip.legs).toHaveLength(4)
      expect(ctx.slip.legs.map(matchOf)).not.toContain(gone.matchId)
      expect(ctx.slip.legs.map((l) => l.key)).toEqual(snap.filter((_, i) => i !== 2).map((l) => l.key))
      expect(slipSummary(ctx.slip).combinedOdds).toBe(r2(product(ctx.slip.legs)))
      expect(ctx.memory.removed.removed).toContain(`${gone.home} v ${gone.away}`)
    })

    it('AI-E2E-04/05 a bogus id is an error that changes nothing; then Over 1.5 on a new match is added', async () => {
      const before = ctx.slip.legs.map((l) => l.key)
      const out = await say(ctx, Q.replace)
      expect(ctx.memory.bogus).toEqual({ error: expect.stringMatching(/Unknown selection id/) })
      expect(out.actions.map((a) => [a.tool, a.ok])).toEqual([['find_selections', true], ['add_selection', false], ['add_selection', true]])
      expect(ctx.slip.legs).toHaveLength(5)
      expect(ctx.slip.legs.slice(0, 4).map((l) => l.key)).toEqual(before)
      const added = ctx.slip.legs[4]
      expect(added).toMatchObject({ market: 'Total Goals', pick: 'Over 1.5' })
      expect(ctx.slip.legs.slice(0, 4).map(matchOf)).not.toContain(added.matchId)
      expect(openIds().has(added.matchId)).toBe(true)
    })

    it('AI-E2E-06 a R500 stake returns 500 × combined odds to 2 dp', async () => {
      await say(ctx, Q.stake)
      const sum = slipSummary(ctx.slip)
      expect(ctx.slip).toMatchObject({ stake: 500, currency: 'R' })
      // CALC-03: the return comes from the unrounded product, then is rounded.
      expect(sum.returns).toBe(r2(500 * product(ctx.slip.legs)))
      expect(ctx.memory.staked.accumulator.potential_return).toBe(`R${sum.returns.toFixed(2)}`)
    })

    it('AI-E2E-07 the explanation data names only providers and consensus that are on the slate', async () => {
      const before = JSON.stringify(ctx.slip)
      await say(ctx, Q.why)
      expect(JSON.stringify(ctx.slip)).toBe(before) // reading changes nothing
      expect(ctx.memory.acc.accumulator.legs.map((l) => l.id)).toEqual(ctx.slip.legs.map((l) => l.key))
      const p = ctx.memory.preds
      const m = ctx.slate.sports[0].matches.find((x) => `${x.home} v ${x.away}` === p.match)
      expect(m).toBeDefined()
      const names = new Set(Object.values(ctx.slate.sources).map((x) => x.name))
      for (const t of p.predictions) expect(names.has(t.provider)).toBe(true)
      expect(p.predictions.map((t) => `${t.market}|${t.pick}`).sort()).toEqual(m.tips.map((t) => `${t.market}|${t.pick}`).sort())
      const c = buildConsensus(m)
      expect(p.expert_consensus).toMatchObject({ experts: c.n, counts: { home_win: c.counts.home, draw: c.counts.draw, away_win: c.counts.away }, status: c.status })
    })

    it(`AI-E2E-08 save as "Weekend punt" ${signedIn ? 'persists it with identical legs and odds' : 'needs a sign-in'}`, async () => {
      await say(ctx, Q.save)
      if (!signedIn) {
        expect(ctx.memory.saved.error).toBe('sign_in_required')
        expect((await request(ctx.app).get('/api/accumulators')).status).toBe(401)
        return
      }
      expect(ctx.memory.saved).toMatchObject({ ok: true, name: 'Weekend punt' })
      const list = (await request(ctx.app).get('/api/accumulators').set('Cookie', ctx.cookie)).body
      expect(list).toHaveLength(1)
      const saved = list[0]
      expect(saved).toMatchObject({ id: ctx.memory.saved.id, name: 'Weekend punt', stake: 500, currency: 'R' })
      expect(saved.legs.map((l) => [l.key, legOdds(l)])).toEqual(ctx.slip.legs.map((l) => [l.key, legOdds(l)]))
      expect(slipSummary(saved).combinedOdds).toBe(slipSummary(ctx.slip).combinedOdds)
      ctx.savedView = saved
    })

    it('AI-E2E-10 an impossible odds window is a structured "cannot" with the closest result; the slip is unchanged', async () => {
      const before = JSON.stringify(ctx.slip)
      const out = await say(ctx, Q.impossible)
      expect(ctx.memory.impossible).toMatchObject({ error: expect.stringMatching(/No 2-selection combination found with combined odds 500–1000; the closest was \d/), accumulator_unchanged: true })
      expect(out.slip ?? null).toBeNull()
      expect(JSON.stringify(ctx.slip)).toBe(before)
    })

    if (signedIn) {
      it('the whole conversation was stored, and the stored slip is the final one', async () => {
        const conv = (await request(ctx.app).get(`/api/conversations/${ctx.conversationId}`).set('Cookie', ctx.cookie)).body
        expect(conv.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(Object.values(Q))
        expect(conv.slip.legs.map((l) => l.key)).toEqual(ctx.slip.legs.map((l) => l.key))
      })
    }
  })
}
