import { describe, it, expect, vi } from 'vitest'
import {
  ACCA_SIZES, MIN_LEG_PROB, marketGroup, probFromLabel, isGradable, estimateProb, legCandidates, buildAccumulators,
  gradeLeg, gradeAccumulator, oneIn,
} from '../../shared/accumulators.mjs'
import { summariseAccumulators, accaPrompt, lastFullSentence } from '../../scripts/lib/acca-ai.mjs'
import { accumulatorStats } from '../../scripts/lib/stats.mjs'
import { tip, match, slate, partial } from '../fixtures.mjs'

/** @typedef {import('../../scripts/lib/openrouter.mjs').ChatOptions} ChatOptions */
/**
 * buildAccumulators, its tickets read as built ones that the AI summaries may have been added to
 * (tests check `status` themselves).
 * @type {(...a: Parameters<typeof buildAccumulators>) => Array<import('../../shared/accumulators.mjs').BuiltTicket & import('../../scripts/lib/acca-ai.mjs').AiAcca & { sportCapRelaxed?: boolean }>}
 */
const build = /** @type {never} */ (buildAccumulators)

/**
 * n football matches, each with a model result tip (60%) and a model Over 2.5 tip (prob given).
 * @param {number} n @param {{ overProb?: number, expertOn?: (i: number) => boolean }} [opts]
 */
function manyMatches(n, { overProb = 0.6, expertOn = () => false } = {}) {
  return Array.from({ length: n }, (_, i) => {
    const home = `Home${i}`
    const tips = [
      tip('model', 'Match Result', `${home} to win`, { prob: 0.6 }),
      tip('model', 'Total Goals', 'Over 2.5', { prob: overProb }),
    ]
    if (expertOn(i)) tips.push(tip('sm', 'Match Result', `${home} to win`))
    return match({ id: `m${i}`, home, away: `Away${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 }, tips })
  })
}
const slateOf = (matches, extra) => slate('2026-12-04', [{ key: 'football', name: 'Football', matches }], extra)

describe('market helpers', () => {
  it('groups markets for the mixture rule', () => {
    expect(marketGroup('Match Result')).toBe('Result')
    expect(marketGroup('Both Teams To Score')).toBe('Both teams to score')
    expect(marketGroup('Total Goals')).toBe('Totals')
    expect(marketGroup('Over/Under')).toBe('Totals')
    expect(marketGroup('Handicap')).toBe('Handicap')
    expect(marketGroup()).toBe('')
  })
  it('accepts only picks a final score can settle', () => {
    const g = (m, p) => isGradable(tip('sm', m, p), 'Arsenal', 'Chelsea')
    expect(g('Match Result', 'Arsenal to win')).toBe(true)
    expect(g('Match Result', 'Somebody else')).toBe(false)
    expect(g('Both Teams To Score', 'Yes')).toBe(true)
    expect(g('Both Teams To Score', 'Maybe')).toBe(false)
    expect(g('Total Goals', 'Over 2.5')).toBe(true)
    expect(g('Total Points', 'Over (line)')).toBe(false)
    expect(g('Correct Score', '2-1')).toBe(false)
    expect(g('Team Goals', 'Arsenal over 1.5')).toBe(false)
    expect(g('Handicap', 'Arsenal -1')).toBe(false)
    expect(isGradable({}, 'A', 'B')).toBe(false)
  })
})

it('labels where a probability came from', () => {
  expect(probFromLabel('market-goals')).toBe('market goal model')
  expect(probFromLabel('market')).toBe('market')
  expect(probFromLabel('other')).toBe('other')
  expect(probFromLabel(null)).toBe('')
})

describe('estimateProb', () => {
  const m = match({
    probsSource: 'market',
    tips: [
      tip('model', 'Total Goals', 'Over 2.5', { prob: 0.64 }),
      tip('model', 'Both Teams To Score', 'Yes', { prob: 0.55 }),
      tip('sm', 'Total Goals', 'Over 2.5'),
    ],
  })
  it('uses the probability strip for result markets, labelled by its source', () => {
    expect(estimateProb(m, 'Match Result', 'Arsenal to win')).toEqual({ prob: 0.5, from: 'market' })
    expect(estimateProb(match(), 'Match Result', 'Draw')).toEqual({ prob: 0.25, from: 'model' })
    expect(estimateProb(match({ probs: null }), 'Match Result', 'Arsenal to win')).toBeNull()
  })
  it("uses the model's own estimate, or its complement for the other side", () => {
    expect(estimateProb(m, 'Total Goals', 'Over 2.5')).toEqual({ prob: 0.64, from: 'model' })
    expect(estimateProb(m, 'Total Goals', 'Under 2.5')).toEqual({ prob: 0.36, from: 'model' })
    expect(estimateProb(m, 'Both Teams To Score', 'No')).toEqual({ prob: 0.45, from: 'model' })
    expect(estimateProb(m, 'Total Goals', 'Under 3.5')).toBeNull()
    expect(estimateProb(m, 'Corners', 'Over 9.5')).toBeNull()
  })
  it('A4: with market goal rates, totals and BTTS come from the Dixon–Coles score matrix', () => {
    // λ 1.6, μ 1.1, ρ −0.1: the research vector (ALG-DC-04/05): Over 2.5 0.5064, BTTS 0.5443.
    const g = match({ probsSource: 'market', goals: { model: 'dc', lambda: 1.6, mu: 1.1, rho: -0.1, totalsAssumed: false }, tips: [tip('model', 'Total Goals', 'Over 2.5', { prob: 0.9 })] })
    const over = estimateProb(g, 'Total Goals', 'Over 2.5')
    expect(over.from).toBe('market-goals') // ahead of the model's own number
    expect(over.prob).toBeCloseTo(0.5064, 4)
    expect(estimateProb(g, 'Total Goals', 'under 2.5').prob).toBeCloseTo(0.4936, 4)
    expect(estimateProb(g, 'Both Teams To Score', 'Yes').prob).toBeCloseTo(0.5443, 4)
    expect(estimateProb(g, 'Both Teams To Score', 'No').prob).toBeCloseTo(0.4557, 4)
    const o35 = estimateProb(g, 'Total Goals', 'Over 3.5') // any half line works
    expect(o35.from).toBe('market-goals')
    expect(o35.prob).toBeGreaterThan(0.2)
    expect(o35.prob).toBeLessThan(over.prob)
    expect(estimateProb(g, 'Over/Under', 'Over 2')).toBeNull() // a whole line can push: not a single win chance
    expect(estimateProb(g, 'Corners', 'Over 9.5')).toBeNull()
    // A goal level assumed from 1X2 alone (no totals priced) is not presented as market-derived.
    const a = match({ probsSource: 'market', goals: { model: 'dc', lambda: 1.6, mu: 1.1, rho: 0, totalsAssumed: true }, tips: [] })
    expect(estimateProb(a, 'Total Goals', 'Over 2.5')).toBeNull()
    expect(estimateProb(a, 'Both Teams To Score', 'Yes')).toBeNull()
    // Malformed goal rates are ignored, never thrown.
    expect(estimateProb(match({ goals: { lambda: -1, mu: 1, rho: 0 }, tips: [] }), 'Total Goals', 'Over 2.5')).toBeNull()
  })
  it('handles a model "No" pick and its "Yes" complement', () => {
    const n = match({ tips: [tip('model', 'Both Teams To Score', 'No', { prob: 0.52 })] })
    expect(estimateProb(n, 'Both Teams To Score', 'Yes')).toEqual({ prob: 0.48, from: 'model' })
  })
})

describe('legCandidates', () => {
  it('merges backers per pick, tiers them and drops weak or ungradable picks', () => {
    const m = match({
      tips: [
        tip('model', 'Match Result', 'Arsenal to win', { prob: 0.5 }),
        tip('sm', 'Match Result', 'Arsenal to win'),
        tip('sm', 'Match Result', 'Arsenal to win'), // same provider twice → one backer
        tip('sk', 'Total Goals', 'Over 2.5'),
        tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 }),
        tip('sk', 'Both Teams To Score', 'Yes'), // no estimate, but an expert pick → kept, chance unknown
        tip('model', 'Match Result', 'Draw', { prob: 0.25 }), // below MIN_LEG_PROB → dropped
        tip('sm', 'Correct Score', '2-1'), // ungradable → dropped
      ],
    })
    const legs = legCandidates(m, 'football')
    expect(legs.map((l) => [l.market, l.pick, l.backers, l.tier, l.prob])).toEqual([
      ['Match Result', 'Arsenal to win', ['model', 'sm'], 'agree', 0.5],
      ['Total Goals', 'Over 2.5', ['sk', 'model'], 'agree', 0.7],
      ['Both Teams To Score', 'Yes', ['sk'], 'expert', null],
    ])
    expect(legs[2].probFrom).toBeNull()
    expect(legs[0]).toMatchObject({ matchId: 'arsenal-vs-chelsea', sport: 'football', group: 'Result', probFrom: 'model', kickoff: '15:00' })
    expect(MIN_LEG_PROB).toBe(0.5)
  })
  it('labels expert-only and model-only legs', () => {
    const m = match({ tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('model', 'Total Goals', 'Under 2.5', { prob: 0.6 })], kickoff: undefined, link: undefined })
    expect(legCandidates(m, 'football').map((l) => [l.tier, l.kickoff, l.link])).toEqual([['expert', null, null], ['model', null, null]])
    expect(legCandidates({ ...m, tips: undefined }, 'football')).toEqual([])
  })
})

describe('buildAccumulators', () => {
  it('builds one leg per match, mixes markets and prefers expert agreement', () => {
    const s = slateOf(manyMatches(8, { overProb: 0.9, expertOn: (i) => i === 7 }))
    const [six, eight, ten] = build(s, { sizes: [6, 8, 10], tickets: 1 })
    expect(six.status).toBe('built')
    expect(new Set(six.legs.map((l) => l.matchId)).size).toBe(6)
    // Expert + model agreement ranks first even though Over 2.5 has a higher probability.
    expect(six.legs[0]).toMatchObject({ matchId: 'm7', tier: 'agree', market: 'Match Result' })
    // No group takes more than half the legs.
    expect(six.markets).toEqual({ Result: 3, Totals: 3 })
    expect(six.expertLegs).toBe(1)
    expect(six.agreeLegs).toBe(1)
    expect(six.combinedProb).toBeCloseTo(0.6 ** 3 * 0.9 ** 3, 10)
    expect(six.fairOdds).toBe(Math.round((1 / six.combinedProb) * 100) / 100)
    expect(eight.status).toBe('built')
    expect(ten).toEqual({ id: '2026-12-04-10-1', size: 10, ticket: 1, status: 'insufficient', qualifying: 8, legs: [] })
  })
  it('skips settled matches and reports how many matches qualify', () => {
    const ms = manyMatches(7)
    ms[0].result = { status: 'won' }
    const out = build(slateOf(ms))
    expect([...new Set(out.map((a) => a.size))]).toEqual(ACCA_SIZES)
    expect(bySize(out, 6)[0].status).toBe('built')
    expect(out.find((a) => a.size === 8)).toMatchObject({ status: 'insufficient', qualifying: 6 })
  })
  it('counts as insufficient when the market cap, not the match count, blocks a size', () => {
    // Only result legs qualify (totals at 40%), so a 6-leg accumulator can hold 3 at most.
    const [six] = build(slateOf(manyMatches(6, { overProb: 0.4 })), { sizes: [6] })
    expect(six).toMatchObject({ status: 'insufficient', qualifying: 3 })
  })
})

describe('grading', () => {
  const built = () => {
    const ms = manyMatches(6)
    const s = slateOf(ms)
    const [acca] = build(s, { sizes: [6] })
    return { s, ms, acca }
  }
  const settle = (m, grades) => { m.result = { status: 'settled', tipResults: grades } }

  it('is pending until every leg settles, and grades legs from the ledger', () => {
    const { s, ms, acca } = built()
    expect(gradeAccumulator(acca, s)).toMatchObject({ status: 'pending', pending: 6 })
    ms.forEach((m) => settle(m, ['won', 'won']))
    expect(gradeAccumulator(acca, s)).toMatchObject({ status: 'won', won: 6, lost: 0 })
  })
  it('is lost when any leg loses, even with others pending', () => {
    const { s, ms, acca } = built()
    settle(ms.find((m) => m.id === acca.legs[0].matchId), ['lost', 'lost'])
    expect(gradeAccumulator(acca, s)).toMatchObject({ status: 'lost', lost: 1, pending: 5 })
  })
  it('is void when every leg is void, and treats unknown grades as pending', () => {
    const { s, ms, acca } = built()
    ms.forEach((m) => settle(m, ['void', 'void']))
    expect(gradeAccumulator(acca, s).status).toBe('void')
    const byId = new Map([['football|x', partial({ result: { tipResults: ['weird'] }, tips: [tip('model', 'A', 'B')] })]])
    expect(gradeLeg({ sport: 'football', matchId: 'x', market: 'A', pick: 'B' }, byId)).toBe('pending')
    expect(gradeLeg({ sport: 'football', matchId: 'x', market: 'Z', pick: 'B' }, byId)).toBe('pending')
    expect(gradeLeg({ sport: 'football', matchId: 'nope' }, byId)).toBe('pending')
  })
  it('gives each size its losing runs by day, whatever order the days come in (iteration 193)', () => {
    const day = (/** @type {string} */ date, /** @type {string} */ grade) => {
      const { s, ms, acca } = built()
      ms.forEach((m) => settle(m, [grade, grade]))
      s.slateDate = date
      s.accumulators = [{ ...acca, legs: acca.legs.map((l) => ({ ...l, date })) }]
      return s
    }
    const days = [day('2026-12-05', 'lost'), day('2026-12-01', 'lost'), day('2026-12-03', 'won'), day('2026-12-02', 'lost')]
    expect(accumulatorStats(days)[6]).toMatchObject({ won: 1, lost: 3, runs: { longest: 2, current: 1 } })
  })
  it('aggregates a per-size record across slates, counting each date once', () => {
    const { s, ms, acca } = built()
    ms.forEach((m) => settle(m, ['won', 'won']))
    const other = slateOf(manyMatches(6))
    other.slateDate = '2026-12-03'
    other.accumulators = build(other, { sizes: [6, 8] })
    s.accumulators = [acca, { id: 'acca-8', size: 8, status: 'insufficient', legs: [] }]
    const rows = accumulatorStats([s, s, other, { slateDate: '2026-12-02', sports: [] }])
    expect(Object.keys(rows)).toEqual(['6'])
    expect(rows[6]).toMatchObject({ built: 2, won: 1, lost: 0, pending: 1, settled: 1, accuracy: 100 })
    expect(rows[6].legs).toMatchObject({ won: 6, lost: 0, settled: 6 })
  })
})

describe('labels', () => {
  it('describes risk and odds in plain words', () => {
    expect(oneIn(0.25)).toBe('about 1 in 4')
    expect(oneIn(1 / 4567)).toBe('about 1 in 4,600')
    expect(oneIn(0)).toBe('—')
  })
})

describe('AI summaries', () => {
  const accas = () => build(slateOf(manyMatches(8, { expertOn: (i) => i < 2 })), { sizes: [6, 8, 10], tickets: 1 })

  // Live 2026-12-13: the account's 50 free requests a day were used up; every later call failed.
  it('stops at the free daily allowance and leaves the rest for a later run', async () => {
    const quota = Object.assign(new Error('quota'), { code: 'quota' })
    const chatImpl = vi.fn(async (/** @type {ChatOptions} */ _o) => { if (chatImpl.mock.calls.length > 1) throw quota; return { text: 'Fine.', truncated: false, model: 'm' } })
    const list = build(slateOf(manyMatches(8, { expertOn: (i) => i < 2 })), { sizes: [2, 4, 6], tickets: 1 })
    const report = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl) })
    expect(chatImpl).toHaveBeenCalledTimes(2) // no call after the allowance ran out
    expect(report).toMatchObject({ status: 'pending', count: 1, pending: 2, note: 'free daily allowance used up' })
    expect(list.filter((a) => a.aiPending)).toHaveLength(2)
  })

  it('regression: retries a cut-off or empty reply with more room, and never stores half a sentence', async () => {
    const empty = Object.assign(new Error('empty'), { code: 'empty' })
    // 1st ticket: cut off, then complete on retry. 2nd: cut off twice → trimmed. 3rd: empty twice → no summary.
    const replies = [
      { text: 'Two legs. The only', truncated: true }, { text: 'Two legs. All fine.', truncated: false },
      { text: 'Eight legs. Still cut', truncated: true }, { text: 'Eight legs! Longer. Still cut', truncated: true },
      empty, empty,
    ]
    const chatImpl = vi.fn(async (/** @type {ChatOptions} */ _o) => { const r = replies.shift(); if (r instanceof Error) throw r; return { ...r, model: 'm' } })
    const list = build(slateOf(manyMatches(8, { expertOn: (i) => i < 2 })), { sizes: [2, 4, 6], tickets: 1 })
    const report = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl) })
    expect(chatImpl.mock.calls.map(([o]) => o.maxTokens)).toEqual([1500, 4000, 1500, 4000, 1500, 4000])
    const built = list.filter((a) => a.status === 'built')
    expect(built.map((a) => a.ai?.summary ?? null)).toEqual(['Two legs. All fine.', 'Eight legs! Longer.', null])
    expect(report.status).toBe('partial')
    expect(lastFullSentence('No stop here')).toBeNull()
    expect(lastFullSentence('One. Two? Thr')).toBe('One. Two?')
    expect(lastFullSentence('Odds 1.5 are fine. Then')).toBe('Odds 1.5 are fine.')
  })

  it('IMP-12-1 onlyMissing: asks only for tickets without a summary and keeps the ones already written', async () => {
    const list = accas()
    const built = list.filter((a) => a.status === 'built')
    built[0].ai = { summary: 'Already here.', model: 'm0' }
    const chatImpl = vi.fn(async (/** @type {ChatOptions} */ _o) => ({ text: 'New summary.', model: 'm1' }))
    const report = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl), onlyMissing: true })
    expect(chatImpl).toHaveBeenCalledTimes(built.length - 1)
    expect(built[0].ai).toEqual({ summary: 'Already here.', model: 'm0' })
    expect(built.slice(1).every((a) => a.ai?.summary === 'New summary.')).toBe(true)
    expect(report).toMatchObject({ status: 'ok', count: built.length })
  })

  it('V-5 a deadline leaves the remaining tickets pending, never invented, and a later run finishes them', async () => {
    const list = build(slateOf(manyMatches(8, { expertOn: (i) => i < 2 })), { sizes: [2, 4, 6], tickets: 1 })
    const built = list.filter((a) => a.status === 'built')
    expect(built.length).toBeGreaterThan(2)
    let t = 0
    const now = () => t
    const chatImpl = vi.fn(async (/** @type {ChatOptions} */ _o) => { t += 60_000; return { text: 'Written.', model: 'm' } })
    // Two summaries start before the deadline (t = 0 and 60 s); the third would start at 120 s.
    const first = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl), deadline: 120_000, now })
    expect(chatImpl).toHaveBeenCalledTimes(2)
    expect(first).toEqual({ status: 'pending', count: 2, model: 'm', pending: built.length - 2 })
    expect(built.slice(2).every((a) => a.ai === null && a.aiPending === true)).toBe(true)

    const second = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl), onlyMissing: true, deadline: Infinity, now })
    expect(second).toEqual({ status: 'ok', count: built.length, model: 'm' })
    expect(built.every((a) => a.ai?.summary === 'Written.' && !a.aiPending)).toBe(true)
  })

  it('V-5 deadline 0 (summaries deferred) calls nothing and marks every ticket pending', async () => {
    const list = accas()
    const chatImpl = vi.fn()
    const report = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl), deadline: 0 })
    expect(chatImpl).not.toHaveBeenCalled()
    const built = list.filter((a) => a.status === 'built')
    expect(report).toEqual({ status: 'pending', count: 0, model: 'm', pending: built.length })
  })

  it('V-5 pending outranks errors, so the run is resumed; the errors are still reported', async () => {
    const list = accas()
    let t = 0
    const chatImpl = vi.fn(async (/** @type {ChatOptions} */ _o) => { t += 100_000; throw new Error('rate limited') })
    const report = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl), deadline: 50_000, now: () => t })
    expect(chatImpl).toHaveBeenCalledTimes(1)
    expect(report).toMatchObject({ status: 'pending', count: 0, error: expect.stringContaining('rate limited') })
  })

  it('skips without a key and never calls the model', async () => {
    const chatImpl = vi.fn()
    expect(await summariseAccumulators(accas(), { apiKey: '', chatImpl: partial(chatImpl) })).toEqual({ status: 'skipped', count: 0, note: 'OPENROUTER_API_KEY not set' })
    expect(chatImpl).not.toHaveBeenCalled()
  })
  it('summarises built accumulators only, one at a time, and reports partial failures', async () => {
    const list = accas()
    const chatImpl = vi.fn()
      .mockResolvedValueOnce({ text: 'Six legs.', model: 'm1' })
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'empty' }))
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'empty' })) // the one retry
    const log = vi.fn()
    const report = await summariseAccumulators(list, { apiKey: 'k', model: 'm', sources: slate().sources, chatImpl: partial(chatImpl), log })
    expect(chatImpl).toHaveBeenCalledTimes(3)
    expect(list[0].ai).toEqual({ summary: 'Six legs.', model: 'm1' })
    expect(list[1].ai).toBeNull()
    expect(list[2].ai).toBeUndefined()
    expect(report).toEqual({ status: 'partial', count: 1, model: 'm', error: '8: empty' })
    expect(log).toHaveBeenCalledWith(expect.stringContaining('1/2'))
    const [{ messages }] = chatImpl.mock.calls[0]
    expect(messages[0].content).toMatch(/Never present anything as certain or free of risk/)
    expect(messages[1].content).toContain('6-selection accumulator')
  })
  it('reports ok and error outcomes', async () => {
    expect(await summariseAccumulators(accas(), { apiKey: 'k', model: 'm', chatImpl: partial(async () => ({ text: 't', model: 'm' })) }))
      .toEqual({ status: 'ok', count: 2, model: 'm' })
    expect((await summariseAccumulators(accas(), { apiKey: 'k', model: 'm', chatImpl: async () => { throw new Error('down') } })).status).toBe('error')
  })
  it('writes a prompt that names the sources and the stated chance', () => {
    const [six] = accas()
    const p = accaPrompt(six, slate().sources)
    expect(p).toContain(oneIn(six.combinedProb))
    expect(p).toContain('backed by BetPredict Model and SportsMole')
    expect(accaPrompt(six)).toContain('backed by BetPredict Model and sm')
    expect(p.split('\n').filter((l) => /^\d+\. /.test(l))).toHaveLength(6)
    // Estimates and model picks exist here, so the weakest legs and the agreement are asked for.
    expect(p).toMatch(/name the one or two weakest selections/)
    expect(p).toMatch(/backed by both an expert source and the BetPredict Model/)
  })
  // Live 2026-12-13: with no estimate and no model pick on any leg, the fixed instructions
  // still asked for the weakest legs by probability and the expert-model agreement, and the
  // summary read "Zero legs are backed by both … so both legs are the weakest on the ticket".
  it('asks only for what the legs can support when no leg has an estimate or a model pick', () => {
    const legs = ['A', 'B'].map((h) => ({ home: h, away: `${h}2`, sport: 'football', market: 'Match Result', pick: `${h} to win`, prob: null, probFrom: null, backers: ['sm', 'sk'] }))
    const p = accaPrompt({ size: 2, ticket: 1, combinedProb: null, legs })
    expect(p).toMatch(/No selection has a probability estimate/)
    expect(p).toMatch(/do not call any selection weak, weakest or strongest/)
    expect(p).not.toMatch(/name the one or two weakest selections/)
    expect(p).toMatch(/No selection has a BetPredict Model pick: do not mention the model/)
    expect(p).not.toMatch(/backed by both an expert source and the BetPredict Model/)
  })
})

// ---------------------------------------------------------------------------
// Multiple tickets per size, mixed sports (PROMPT_ACCA_TICKETS.md, ACCA-T-*)
// ---------------------------------------------------------------------------
import { TICKETS_PER_SIZE } from '../../shared/accumulators.mjs'
import { normalizeSlate } from '../../shared/predictions.mjs'

/** n matches of one sport, each with a 60 % result leg and a 70 % Over 2.5 leg. */
function sportMatches(sport, n) {
  return Array.from({ length: n }, (_, i) => {
    const home = `${sport}H${i}`
    return match({
      id: `${sport}-m${i}`, home, away: `${sport}A${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('model', 'Match Result', `${home} to win`, { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
    })
  })
}
const multiSlate = (counts) => slate('2026-12-04', Object.entries(counts).map(([key, n]) => ({ key, name: key, matches: sportMatches(key, n) })))
const bySize = (list, size) => list.filter((a) => a.size === size && a.status === 'built')
const matchSet = (a) => a.legs.map((l) => `${l.sport}|${l.matchId}`).sort().join(',')
const shared = (a, b) => a.legs.filter((l) => b.legs.some((x) => x.sport === l.sport && x.matchId === l.matchId)).length

describe('accumulator tickets (ACCA-T)', () => {
  const big = () => multiSlate({ football: 40, 'ice-hockey': 30, handball: 30 })

  it('ACCA-T-01 builds six tickets per size with unique ids, deterministically', () => {
    const out = build(big())
    expect(TICKETS_PER_SIZE).toBe(6)
    for (const size of ACCA_SIZES) {
      const t = bySize(out, size)
      expect(t.map((a) => a.ticket)).toEqual([1, 2, 3, 4, 5, 6])
      expect(t.every((a) => a.ticketsBuilt === 6 && a.reason === undefined)).toBe(true)
      expect(t[0].label).toBe('Strongest selections')
      expect(t.every((a) => !/safe|banker|sure|guarant/i.test(a.label))).toBe(true)
    }
    expect(new Set(out.map((a) => a.id)).size).toBe(out.length)
    expect(out[0].id).toBe('2026-12-04-2-1')
    expect(bySize(out, 6)[0].id).toBe('2026-12-04-6-1')
    expect(build(big())).toEqual(out)
  })

  it('ACCA-T-02 never repeats a match set and keeps overlap within half the legs while the pool allows', () => {
    const out = build(big())
    for (const size of ACCA_SIZES) {
      const t = bySize(out, size)
      expect(new Set(t.map(matchSet)).size).toBe(t.length)
      t.forEach((a, i) => {
        const actual = Math.max(0, ...t.slice(0, i).map((b) => shared(a, b)))
        expect(a.overlapMax).toBe(actual)
        if (size * TICKETS_PER_SIZE <= 100) expect(a.overlapMax).toBeLessThanOrEqual(Math.floor(size / 2))
      })
    }
  })

  it('ACCA-T-03 mixes sports: at least two per ticket and none over two-thirds unless flagged', () => {
    const out = build(big())
    for (const a of out.filter((x) => x.status === 'built')) {
      expect(Object.keys(a.sports).length).toBeGreaterThanOrEqual(2)
      if (!a.sportCapRelaxed) expect(Math.max(...Object.values(a.sports))).toBeLessThanOrEqual(Math.floor((2 * a.size) / 3))
      expect(Object.values(a.sports).reduce((x, y) => x + y, 0)).toBe(a.size)
    }
    // A second sport with at least two matches is mixed in; the cap is relaxed only as needed.
    const lopsided = build(multiSlate({ football: 40, basketball: 2 }))
    expect(lopsided.find((a) => a.size === 6)).toMatchObject({ sportCapRelaxed: false, sports: { football: 4, basketball: 2 } })
    expect(lopsided.find((a) => a.size === 2)).toMatchObject({ sportCapRelaxed: false, sports: { football: 1, basketball: 1 } })
    // Two basketball matches cannot sit in every ticket without being in more than half of
    // them: the spread wins, and a ticket left with one sport says its cap was relaxed.
    const built = lopsided.filter((a) => a.status === 'built')
    expect(built.every((a) => a.sports.basketball >= 1 || a.sportCapRelaxed)).toBe(true)
    expect(built.filter((a) => a.sports.basketball).length).toBeGreaterThan(built.length / 2)
    // The market cap cannot crowd the other sport out: football's result legs rank first,
    // the basketball legs are result legs too, and one still gets in.
    const fb = Array.from({ length: 20 }, (_, i) => match({
      id: `f${i}`, home: `F${i}`, away: `G${i}`, probs: { home: 0.8, draw: 0.1, away: 0.1 },
      tips: [tip('sm', 'Match Result', `F${i} to win`), tip('model', 'Match Result', `F${i} to win`, { prob: 0.8 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.55 })],
    }))
    const bb = [0, 1].map((i) => match({ id: `b${i}`, home: `B${i}`, away: `C${i}`, probs: { home: 0.51, draw: 0, away: 0.49 }, tips: [tip('model', 'Match Result', `B${i} to win`, { prob: 0.51 })] }))
    const crowded = build(slate('2026-12-04', [{ key: 'football', name: 'Football', matches: fb }, { key: 'basketball', name: 'Basketball', matches: bb }]), { sizes: [6, 10] })
    expect(crowded.filter((a) => a.status === 'built').every((a) => a.sports.basketball >= 1 && a.markets.Result <= Math.ceil(a.size / 2))).toBe(true)
  })

  it('ACCA-T-12 regression: a lone match of another sport is not forced into every ticket', () => {
    // 2026-12-07: USC v Penn State, the only basketball pick, was in all 54 tickets.
    const out = build(multiSlate({ football: 40, basketball: 1 }))
    const built = out.filter((a) => a.status === 'built')
    expect(built.length).toBe(6 * ACCA_SIZES.length)
    const withLone = built.filter((a) => a.sports.basketball)
    expect(withLone.length).toBeLessThanOrEqual(built.length / 2)
    // Single-sport tickets are honest about it: one sport, no relaxed-cap claim needed.
    expect(built.filter((a) => !a.sports.basketball).every((a) => Object.keys(a.sports).length === 1)).toBe(true)
  })

  it('ACCA-T-13 no match is in more than half of a size\'s tickets, while the pool allows', () => {
    for (const s of [big(), multiSlate({ football: 40, basketball: 1 }), multiSlate({ football: 30, basketball: 3, handball: 2 })]) {
      const out = build(s)
      const matches = s.sports.reduce((n, sp) => n + sp.matches.length, 0)
      for (const size of ACCA_SIZES) {
        const t = bySize(out, size)
        // A cap of 3 tickets per match needs at least 2 × size matches.
        if (t.length < TICKETS_PER_SIZE || 2 * size > matches) continue
        const use = {}
        for (const a of t) for (const l of a.legs) use[`${l.sport}|${l.matchId}`] = (use[`${l.sport}|${l.matchId}`] || 0) + 1
        expect([size, Math.max(...Object.values(use))]).toEqual([size, expect.toSatisfy((n) => n <= Math.ceil(TICKETS_PER_SIZE / 2))])
      }
    }
  })

  it('ACCA-T-14 ticket 1 of each size draws on different games when legs are equally strong', () => {
    // 40 equally strong football legs: the small sizes' first tickets should not all start
    // with the same games.
    const out = build(multiSlate({ football: 40 }))
    const firsts = [2, 4, 5, 6].map((n) => out.find((a) => a.size === n && a.ticket === 1).legs.map((l) => l.matchId))
    const all = firsts.flat()
    expect(new Set(all).size).toBeGreaterThan(all.length / 2)
    // Still deterministic for a slate, and a different date gives a different order.
    expect(build(multiSlate({ football: 40 }))).toEqual(out)
    const other = multiSlate({ football: 40 })
    other.slateDate = '2026-12-05'
    expect(build(other).find((a) => a.size === 2).legs.map((l) => l.matchId)).not.toEqual(firsts[0])
  })

  it('ACCA-T-04 uses only real candidates, one leg per match, never settled matches', () => {
    const s = big()
    s.sports[0].matches[0].result = { status: 'won' }
    const pool = s.sports.flatMap((sp) => sp.matches.filter((m) => !m.result).flatMap((m) => legCandidates(m, sp.key)))
    const key = (l) => `${l.sport}|${l.matchId}|${l.market}|${l.pick}`
    const valid = new Set(pool.map(key))
    for (const a of build(s).filter((x) => x.status === 'built')) {
      expect(a.legs.every((l) => valid.has(key(l)))).toBe(true)
      expect(new Set(a.legs.map((l) => `${l.sport}|${l.matchId}`)).size).toBe(a.size)
      expect(a.legs.some((l) => l.matchId === 'football-m0')).toBe(false)
    }
  })

  it('ACCA-T-05 builds fewer tickets on a small pool, with the count and the reason, never padded', () => {
    const out = build(multiSlate({ football: 6 }), { sizes: [6, 8] })
    const six = bySize(out, 6)
    expect(six).toHaveLength(1)
    expect(six[0]).toMatchObject({ ticketsBuilt: 1, reason: expect.stringMatching(/only 6 qualifying matches/) })
    expect(out.find((a) => a.size === 8)).toMatchObject({ status: 'insufficient', qualifying: 6, ticket: 1 })
    // Seven matches allow six different 6-match sets; each differs by one match, and the
    // overlap beyond half the legs is recorded rather than hidden.
    const seven = bySize(build(multiSlate({ football: 7 }), { sizes: [6] }), 6)
    expect(new Set(seven.map(matchSet)).size).toBe(seven.length)
    expect(seven.length).toBe(6)
    expect(Math.max(...seven.map((a) => a.overlapMax))).toBe(5)
  })

  it('ACCA-T-05b reports chance as unknown when a leg has no estimate', () => {
    const ms = Array.from({ length: 6 }, (_, i) => match({
      id: `e${i}`, home: `H${i}`, away: `A${i}`, probs: null,
      tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `H${i} to win`)],
    }))
    const [t] = build(slate('2026-12-04', [{ key: 'football', name: 'Football', matches: ms }]), { sizes: [6] })
    expect(t).toMatchObject({ status: 'built', combinedProb: null, fairOdds: null, band: null, oneInN: null, unestimatedLegs: 6, expertLegs: 6 })
  })

  it('ACCA-T-06 reads old single accumulators as ticket 1 of 1, grades them and counts tickets in stats', () => {
    const s = slateOf(manyMatches(6))
    const [old] = build(s, { sizes: [6], tickets: 1 })
    const { ticket, ticketsBuilt: _built, ...legacy } = old
    expect(ticket).toBe(1)
    s.accumulators = [{ ...legacy, id: 'acca-6' }]
    const n = normalizeSlate(s)
    expect(n.accumulators[0]).toMatchObject({ id: 'acca-6', ticket: 1, ticketsBuilt: 1 })
    expect(gradeAccumulator(n.accumulators[0], n).status).toBe('pending')
    const multi = multiSlate({ football: 20, handball: 20 })
    multi.accumulators = build(multi, { sizes: [6] })
    multi.slateDate = '2026-12-05'
    expect(accumulatorStats([multi])[6]).toMatchObject({ built: 6, tickets: 6, days: 1 })
    expect(accumulatorStats([n, multi])[6]).toMatchObject({ built: 7, tickets: 7, days: 2 })
  })

  it('ACCA-T-07 summarises at most ACCA_AI_MAX tickets, ticket 1 of each size first', async () => {
    const list = build(big())
    const n = ACCA_SIZES.length // 11 sizes: 2, 4, 5, 6, 8, 10, 13, 16, 20, 25, 30
    expect(list.filter((a) => a.status === 'built')).toHaveLength(6 * n)
    const chatImpl = vi.fn(async (/** @type {ChatOptions} */ _o) => ({ text: 'Summary.', model: 'm' }))
    const report = await summariseAccumulators(list, { apiKey: 'k', model: 'm', chatImpl: partial(chatImpl) })
    expect(chatImpl).toHaveBeenCalledTimes(n)
    expect(report).toEqual({ status: 'ok', count: n, model: 'm' })
    expect(list.filter((a) => a.ai).every((a) => a.ticket === 1)).toBe(true)
    expect(list.filter((a) => a.ai).map((a) => a.size)).toEqual(ACCA_SIZES)
    expect(list.filter((a) => a.aiSkipped)).toHaveLength(5 * n)
    const none = build(big(), { sizes: [6] })
    const c2 = vi.fn()
    await summariseAccumulators(none, { apiKey: 'k', model: 'm', chatImpl: partial(c2), max: 0 })
    expect(c2).not.toHaveBeenCalled()
    expect(none.every((a) => a.aiSkipped)).toBe(true)
  })
})

describe('legacy flag on rebuilt slates', () => {
  it('marks only pre-ticket accumulators as built from the retired model, not tickets rebuilt on the same slate', () => {
    // A slate that still holds a retired placeholder tip (no modelVersion) next to real expert picks.
    const ms = Array.from({ length: 8 }, (_, i) => match({
      id: `r${i}`, home: `H${i}`, away: `A${i}`, probs: null,
      tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `H${i} to win`), { ...tip('model', 'Match Result', `A${i} to win`, { prob: 0.9 }), modelVersion: undefined }],
    }))
    const raw = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: ms }])
    const tickets = build(normalizeSlate(raw), { sizes: [6] })
    raw.accumulators = [{ id: 'acca-8', size: 8, status: 'built', legs: [] }, ...tickets]
    const n = normalizeSlate(raw)
    expect(n.legacyModel).toBe(true)
    expect(n.accumulators.find((a) => a.id === 'acca-8').legacy).toBe(true)
    expect(n.accumulators.filter((a) => a.size === 6).every((a) => !a.legacy)).toBe(true)
  })
})

// 2026-12-13: on production a 12 Dec ticket leg pointed at "bologna-vs-como", but a later
// build of the slate named that match "como-vs-bologna"; Como won 2-1 and the leg stayed
// pending.
describe('a leg whose match was renamed by a rebuild', () => {
  const settledMatch = (id, home, away, extra = {}) => ({
    id, home, away, tips: [{ source: 'sa', market: 'Match Result', pick: `${home} to win` }],
    result: { status: 'won', score: '2-1', tipResults: ['won'] }, ...extra,
  })
  const leg = { sport: 'football', matchId: 'bologna-vs-como', home: 'Como', away: 'Bologna', market: 'Match Result', pick: 'Como to win' }
  const slateOf = (...matches) => ({ slateDate: '2026-12-12', sports: [{ key: 'football', matches }, { key: 'basketball', matches: [settledMatch('x', 'Como', 'Bologna')] }] })

  it('is graded from the match with the same teams in the same order', () => {
    const s = slateOf(settledMatch('como-vs-bologna', 'Como', 'Bologna'))
    expect(gradeAccumulator({ legs: [leg] }, s)).toMatchObject({ status: 'won', won: 1, pending: 0 })
  })
  it('stays pending when no match, or more than one, fits', () => {
    expect(gradeAccumulator({ legs: [leg] }, slateOf(settledMatch('bologna-vs-como', 'Bologna', 'Como')))).toMatchObject({ status: 'pending' }) // reversed is another fixture
    expect(gradeAccumulator({ legs: [leg] }, slateOf(settledMatch('a', 'Como', 'Bologna'), settledMatch('b', 'Como 1907', 'Bologna FC')))).toMatchObject({ status: 'pending' })
    expect(gradeAccumulator({ legs: [{ ...leg, sport: 'tennis' }] }, slateOf(settledMatch('como-vs-bologna', 'Como', 'Bologna')))).toMatchObject({ status: 'pending' })
  })
  it('still prefers the id', () => {
    const byId = settledMatch('bologna-vs-como', 'Como', 'Bologna', { result: { status: 'lost', score: '0-1', tipResults: ['lost'] } })
    expect(gradeAccumulator({ legs: [leg] }, slateOf(byId, settledMatch('como-vs-bologna', 'Como', 'Bologna')))).toMatchObject({ status: 'lost' })
  })
})

// 2026-12-13: /api/stats took 9 s on production. Each mixed leg for another day's game was
// looked for by teams on the batch's slate (it is never there), and that scan also let an
// unsettled copy there hide the grade the leg had from its own day.
describe('grading legs for other days', () => {
  const m = (id, home, away, result) => ({ id, home, away, tips: [{ source: 'sa', market: 'Match Result', pick: `${home} to win` }], ...(result ? { result } : {}) })
  const slateOf = (slateDate, matches) => ({ slateDate, sports: [{ key: 'football', matches }] })
  it('keeps a leg\'s own-day grade, and does not search this slate for it', () => {
    const leg = { sport: 'football', matchId: 'gone', date: '2026-12-12', home: 'Gladbach', away: 'Frankfurt', market: 'Match Result', pick: 'Frankfurt to win', result: 'lost' }
    const s = slateOf('2026-12-11', [m('gladbach-v-frankfurt', 'Gladbach', 'Frankfurt')]) // an unsettled preview copy
    expect(gradeAccumulator({ legs: [leg] }, s)).toMatchObject({ status: 'lost', lost: 1 })
    expect(gradeAccumulator({ legs: [{ ...leg, result: undefined }] }, s)).toMatchObject({ status: 'pending' })
  })
  it('still finds a renamed match for a leg dated on this slate', () => {
    const leg = { sport: 'football', matchId: 'dortmund-vs-augsburg', date: '2026-12-12', home: 'Dortmund', away: 'Augsburg', market: 'Match Result', pick: 'Dortmund to win' }
    const s = slateOf('2026-12-12', [m('borussiadortmund-vs-fcaugsburg', 'Borussia Dortmund', 'FC Augsburg', { status: 'won', score: '5-2', tipResults: ['won'] })])
    s.sports[0].matches[0].tips[0].pick = 'Dortmund to win'
    expect(gradeAccumulator({ legs: [leg] }, s)).toMatchObject({ status: 'won' })
  })
  it('indexes a slate once for all its tickets', () => {
    const s = slateOf('2026-12-12', [m('a', 'A', 'B', { status: 'won', score: '1-0', tipResults: ['won'] })])
    const leg = { sport: 'football', matchId: 'a', home: 'A', away: 'B', market: 'Match Result', pick: 'A to win' }
    expect(gradeAccumulator({ legs: [leg] }, s).status).toBe('won')
    s.sports[0].matches.push(m('c', 'C', 'D')) // the index is per slate object: built at first use
    expect(gradeAccumulator({ legs: [leg] }, s).status).toBe('won')
  })
})

// Live 2026-12-13: midnight tickets held "Psv v Telstar" and "PSV Eindhoven v Telstar" (one
// game listed twice under two spellings) as two legs.
describe('a ticket never holds one game twice under two spellings', () => {
  it('skips a leg whose teams match a leg already on the ticket', () => {
    const strong = (id, home, away) => match({ id, home, away, probs: { home: 0.8, draw: 0.1, away: 0.1 }, tips: [
      tip('model', 'Match Result', `${home} to win`, { prob: 0.8 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.8 }), tip('sm', 'Match Result', `${home} to win`),
    ] })
    const twins = [strong('psv-vs-telstar', 'Psv', 'Telstar'), strong('psv-eindhoven-vs-telstar', 'PSV Eindhoven', 'Telstar'), strong('telstar-vs-psv', 'Telstar', 'PSV')]
    const list = build(slateOf([...twins, ...manyMatches(8)]), { sizes: [2, 4, 5, 6], tickets: 3 })
    const built = list.filter((a) => a.status === 'built')
    expect(built.length).toBeGreaterThan(0)
    for (const a of built) {
      expect([a.id, a.legs.filter((l) => /telstar/.test(l.matchId)).length]).toEqual([a.id, Math.min(1, a.legs.filter((l) => /telstar/.test(l.matchId)).length)])
    }
    expect(built.some((a) => a.legs.some((l) => /telstar/.test(l.matchId)))).toBe(true)
  })
  it('on a mixed ticket allows a basketball rematch days apart, never a football one', async () => {
    const { sameGameOnTicket } = await import('../../shared/accumulators.mjs')
    const leg = (/** @type {string} */ sport, /** @type {string} */ date, /** @type {string} */ home, /** @type {string} */ away) => partial({ sport, date, home, away })
    const on = [leg('basketball', '2026-12-13', 'Lakers', 'Celtics'), leg('football', '2026-12-13', 'PSV Eindhoven', 'Telstar')]
    expect(sameGameOnTicket(on, leg('basketball', '2026-12-15', 'Celtics', 'Lakers'))).toBe(false)
    expect(sameGameOnTicket(on, leg('basketball', '2026-12-13', 'Celtics', 'Lakers'))).toBe(true)
    expect(sameGameOnTicket(on, leg('football', '2026-12-14', 'Telstar', 'Psv'))).toBe(true)
    expect(sameGameOnTicket(on, leg('football', '2026-12-13', 'Psv', 'Ajax'))).toBe(false)
    expect(sameGameOnTicket(on, leg('ice-hockey', '2026-12-13', 'Lakers', 'Celtics'))).toBe(false)
  })
  it('also by one team the same and the other spelt another way, on one day (live 2026-12-14)', async () => {
    const { sameGameOnTicket } = await import('../../shared/accumulators.mjs')
    const leg = (/** @type {string} */ date, /** @type {string} */ home, /** @type {string} */ away) => partial({ sport: 'football', date, home, away })
    const on = [leg('2026-12-14', 'Al Ahly Cairo', 'Asyut Petroleum'), leg('2026-12-10', 'Leicester', 'Sheffield Wednesday')]
    expect(sameGameOnTicket(on, leg('2026-12-14', 'Al Ahly', 'Asyut Petrol'))).toBe(true)
    expect(sameGameOnTicket(on, leg('2026-12-10', 'Leicester', 'Sheff Weds'))).toBe(true)
    expect(sameGameOnTicket(on, partial({ sport: 'football', home: 'Leicester', away: 'Sheffield Wed' }))).toBe(true) // a daily ticket's legs carry no date
    expect(sameGameOnTicket(on, leg('2026-12-16', 'Al Ahly', 'Asyut Petrol'))).toBe(false) // another day: a return game
    expect(sameGameOnTicket(on, leg('2026-12-14', 'Al Ahly', 'Zamalek'))).toBe(false)
  })
  it('builds tickets without two such legs', () => {
    const strong = (id, home, away) => match({ id, home, away, probs: { home: 0.8, draw: 0.1, away: 0.1 }, tips: [
      tip('model', 'Match Result', `${home} to win`, { prob: 0.8 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.8 }), tip('sm', 'Match Result', `${home} to win`),
    ] })
    const twins = [strong('leicester-vs-sheffweds', 'Leicester', 'Sheff Weds'), strong('leicester-vs-sheffield-wednesday', 'Leicester', 'Sheffield Wednesday')]
    const built = build(slateOf([...twins, ...manyMatches(8)]), { sizes: [2, 4, 5, 6], tickets: 3 }).filter((a) => a.status === 'built')
    expect(built.some((a) => a.legs.some((l) => /leicester/.test(l.matchId)))).toBe(true)
    for (const a of built) expect(a.legs.filter((l) => /leicester/.test(l.matchId)).length).toBeLessThanOrEqual(1)
  })
})

describe('the spread rule yields when its pool cannot pass the market cap (live 2026-12-14)', () => {
  it('keeps building a size whose spare matches are all one market', () => {
    // 20 matches with only a result tip, 4 with only a goals tip. An 8-leg ticket takes at most
    // 4 legs of one market, so it needs all 4 goals matches; after 3 tickets they are spent
    // under the spread rule, and the 20 spare result matches alone cannot fill a ticket.
    const result = Array.from({ length: 20 }, (_, i) => match({ id: `r${i}`, home: `Home${i}`, away: `Away${i}`, probs: null, probsSource: 'unavailable', hasExpert: true, tips: [tip('sm', 'Match Result', `Home${i} to win`)] }))
    const goals = Array.from({ length: 4 }, (_, i) => match({ id: `g${i}`, home: `GHome${i}`, away: `GAway${i}`, probs: null, probsSource: 'unavailable', hasExpert: true, tips: [tip('sm', 'Total Goals', 'Over 2.5')] }))
    const built = build(slateOf([...result, ...goals]), { sizes: [8] }).filter((a) => a.status === 'built')
    // Before: the spread rule's pool failed the cap at ticket 4 and the size stopped at 3.
    expect(built.length).toBeGreaterThan(3)
    for (const t of built) expect(t.legs.filter((l) => l.group === 'Totals')).toHaveLength(4)
    expect(new Set(built.map((t) => t.legs.map((l) => l.matchId).sort().join('|'))).size).toBe(built.length) // all different
  })
})

describe('gradeLeg when the tip was renamed by a merge (live 2026-12-14: "Neftchi Baku to win" became "FK Neftchi to win")', () => {
  const settled = (score, tips) => ({ id: 'fk-neftchi-vs-imisli-fk', home: 'FK Neftchi', away: 'Imisli FK', formerIds: ['neftchibaku-vs-imislifk'], tips, result: { status: 'won', score, tipResults: tips.map(() => 'won') } })
  const leg = { matchId: 'neftchibaku-vs-imislifk', sport: 'football', home: 'Neftchi Baku', away: 'Imisli FK', market: 'Match Result', pick: 'Neftchi Baku to win' }
  const byId = (m) => new Map([[`football|${m.id}`, m]])
  it('grades the leg from the score by team', () => {
    const tips = [{ source: 'sv', market: 'Match Result', pick: 'FK Neftchi to win' }]
    expect(gradeLeg(leg, byId(settled('2-0', tips)))).toBe('won')
    expect(gradeLeg(leg, byId(settled('0-1', tips)))).toBe('lost')
    expect(gradeLeg({ ...leg, market: 'Total Goals', pick: 'Over 2.5' }, byId(settled('2-0', tips)))).toBe('lost')
  })
  it('still uses the stored grade when the text matches, and waits without a score', () => {
    const tips = [{ source: 'sv', market: 'Match Result', pick: 'Neftchi Baku to win' }]
    const m = { ...settled('0-1', tips), result: { status: 'void', score: '0-1', tipResults: ['void'] } }
    expect(gradeLeg(leg, byId(m))).toBe('void')
    expect(gradeLeg(leg, byId({ ...settled('2-0', []), result: { status: 'void', score: null } }))).toBe('pending')
  })
})

describe('buildAccumulators hasResultSource (2026-12-14: legs no source would ever settle)', () => {
  it('never uses a match the rule rejects', () => {
    const ms = Array.from({ length: 12 }, (_, i) => match({ id: `m${i}`, modelVersion: undefined, home: `Home ${i}`, away: `Away ${i}`, probs: null, probsSource: 'unavailable', tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `Home ${i} to win`)], ...(i < 6 ? { stats: { provider: 'football-data.org' } } : {}) }))
    const s = slate('2026-12-14', [{ key: 'football', name: 'Football', icon: '⚽', count: ms.length, matches: ms }])
    const rule = (m) => Boolean(m.stats)
    const built = build(s, { sizes: [2, 4], hasResultSource: rule }).filter((a) => a.status === 'built')
    expect(built.length).toBeGreaterThan(0)
    for (const a of built) for (const l of a.legs) expect(Number(l.matchId.slice(1))).toBeLessThan(6)
    // Without the rule the other matches are used too.
    const all = build(s, { sizes: [4] }).flatMap((a) => a.legs.map((l) => Number(l.matchId.slice(1))))
    expect(all.some((i) => i >= 6)).toBe(true)
  })
})
