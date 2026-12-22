// Iteration 76 (B-13): AI summaries for mixed tickets (I-21). A new batch is summarised when it
// is posted, a batch left pending is filled in later, and the scheduled summaries step covers
// the batches after the day's own tickets, within one time budget.
import { describe, it, expect, vi } from 'vitest'
import { summariseMixed, fillSummaries, mixedAiMax } from '../../scripts/fetch-predictions.mjs'
import { accaPrompt, summariseAccumulators, MIXED_AI_MAX } from '../../scripts/lib/acca-ai.mjs'
import { partial } from '../fixtures.mjs'

/** @type {(size: number, extra?: object) => import('../../scripts/lib/acca-ai.mjs').AiAcca} */
const ticket = (size, extra = {}) => ({ status: 'built', size, ticket: 1, legs: [], ...extra })
const report = (status = 'ok', count = 1) => ({ status, count, model: 'm' })

describe('mixed tickets in the prompt', () => {
  it("gives each leg its day and says the ticket spans them; a day's ticket is unchanged", () => {
    const leg = { sport: 'football', market: 'Match Result', pick: 'Home', prob: 0.6, probFrom: 'model', backers: ['model'] }
    const mixed = accaPrompt({ size: 2, ticket: 1, combinedProb: 0.36, legs: [{ ...leg, home: 'A', away: 'B', date: '2026-12-22' }, { ...leg, home: 'C', away: 'D', date: '2026-12-23' }] })
    expect(mixed).toContain('2-selection accumulator over 2 days (2026-12-22, 2026-12-23), ticket 1.')
    expect(mixed).toContain('1. 2026-12-22: A v B (football)')
    expect(mixed).toContain('2. 2026-12-23: C v D (football)')
    const day = accaPrompt({ size: 2, ticket: 1, combinedProb: 0.36, legs: [{ ...leg, home: 'A', away: 'B' }, { ...leg, home: 'C', away: 'D' }] })
    expect(day).toContain('2-selection accumulator, ticket 1.')
    expect(day).toContain('1. A v B (football)')
  })

  it('names the batch in the log line', async () => {
    const log = vi.fn()
    await summariseAccumulators([ticket(2)], { apiKey: 'k', chatImpl: async () => ({ text: 'Two legs.', model: 'm', tokens: null, truncated: false, toolCalls: [] }), log, label: 'mixed batch 2' })
    expect(log).toHaveBeenCalledWith('[fetch] AI summaries for mixed batch 2: 1/1')
  })
})

describe('summariseMixed', () => {
  it('summarises the batch just posted, ticket 1 of the smallest sizes, and records the run on the batch', async () => {
    const added = { batch: 2, tickets: [ticket(2), ticket(4)] }
    const old = { batch: 1, tickets: [ticket(2)] } // posted before iteration 76: no AI record
    const summarise = vi.fn(async (/** @type {unknown} */ _list, /** @type {Record<string, unknown>} */ _opts) => report())
    await summariseMixed([old, added], added, { summarise, aiKey: 'k', aiModel: 'm', env: {} })
    expect(summarise).toHaveBeenCalledTimes(1)
    expect(summarise).toHaveBeenCalledWith(added.tickets, expect.objectContaining({ apiKey: 'k', model: 'm', max: MIXED_AI_MAX, label: 'mixed batch 2' }))
    expect(summarise.mock.calls[0][1]).not.toHaveProperty('onlyMissing')
    expect(added).toMatchObject({ ai: { status: 'ok', count: 1 } })
    expect(old).not.toHaveProperty('ai')
  })

  it('on Vercel marks the new batch pending for the summaries step, and fills nothing in', async () => {
    const added = { batch: 1, tickets: [ticket(2)] }
    const pending = { batch: 0, tickets: [ticket(2)], ai: { status: 'pending' } }
    const summarise = vi.fn(async () => report('pending', 0))
    await summariseMixed([pending, added], added, { summarise, aiKey: 'k', deferSummaries: true, env: {} })
    expect(summarise).toHaveBeenCalledTimes(1)
    expect(summarise).toHaveBeenCalledWith(added.tickets, expect.objectContaining({ deadline: 0 }))
  })

  it('fills in a batch left pending or failed, only its missing summaries, when the AI may be called', async () => {
    const left = { batch: 1, tickets: [ticket(2)], ai: { status: 'error' } }
    const done = { batch: 2, tickets: [ticket(2)], ai: { status: 'ok' } }
    const summarise = vi.fn(async () => report())
    await summariseMixed([left, done], null, { summarise, aiKey: 'k', env: {}, now: () => new Date('2026-12-22T10:00:00Z') })
    expect(summarise).toHaveBeenCalledTimes(1)
    expect(summarise).toHaveBeenCalledWith(left.tickets, expect.objectContaining({ onlyMissing: true }))
    expect(left.ai).toEqual({ ...report(), retriedAt: '2026-12-22T10:00:00.000Z' })
    // no key: nothing to fill in
    summarise.mockClear()
    await summariseMixed([{ batch: 1, tickets: [ticket(2)], ai: { status: 'error' } }], null, { summarise, aiKey: '', env: {} })
    expect(summarise).not.toHaveBeenCalled()
  })

  it('ACCA_MIXED_AI_MAX sets the per-batch limit; a bad value keeps the default', () => {
    expect(mixedAiMax({})).toBe(MIXED_AI_MAX)
    expect(mixedAiMax({ ACCA_MIXED_AI_MAX: '0' })).toBe(0)
    expect(mixedAiMax({ ACCA_MIXED_AI_MAX: '7' })).toBe(7)
    expect(mixedAiMax({ ACCA_MIXED_AI_MAX: '-1' })).toBe(MIXED_AI_MAX)
    expect(mixedAiMax({ ACCA_MIXED_AI_MAX: 'x' })).toBe(MIXED_AI_MAX)
  })
})

describe('fillSummaries with mixed batches', () => {
  /** @type {(day: string, batches: object[]) => import('../../scripts/lib/slate.mjs').SlSlate} */
  const slateWith = (day, batches) => partial({
    slateDate: '2026-12-22', sources: {},
    accumulators: [ticket(2, day === 'ok' ? { ai: { summary: 'Done.', model: 'm' } } : { ai: null, aiPending: true })],
    accumulatorsMeta: { ai: { status: day } },
    mixed: { batches },
  })

  it("writes a batch's missing summaries once the day's are done, and saves", async () => {
    const batch = { batch: 1, tickets: [ticket(2, { ai: null, aiPending: true })], ai: { status: 'pending' } }
    const slate = slateWith('ok', [batch])
    const save = vi.fn()
    const summarise = vi.fn(async (/** @type {Array<{ ai?: unknown }>} */ list) => { list[0].ai = { summary: 'Mixed.', model: 'm' }; return report() })
    const out = await fillSummaries({ dateISO: '2026-12-22', load: async () => slate, save, summarise, aiKey: 'k', env: {}, now: () => Date.parse('2026-12-22T10:00:00Z') })
    expect(out).toEqual({ status: 'ok', date: '2026-12-22', count: 1 })
    expect(summarise).toHaveBeenCalledTimes(1)
    expect(summarise).toHaveBeenCalledWith(batch.tickets, expect.objectContaining({ onlyMissing: true, max: MIXED_AI_MAX, label: 'mixed batch 1' }))
    expect(batch.ai).toMatchObject({ status: 'ok', retriedAt: '2026-12-22T10:00:00.000Z' })
    expect(save).toHaveBeenCalledWith('2026-12-22', slate)
  })

  it("does the day's tickets first, then the batches, within one deadline, and stays pending while work is left", async () => {
    const batch = { batch: 1, tickets: [ticket(2, { ai: null, aiPending: true })], ai: { status: 'pending' } }
    const slate = slateWith('pending', [batch])
    /** @type {unknown[][]} */
    const calls = []
    const summarise = vi.fn(async (/** @type {unknown[]} */ list, /** @type {{ deadline: number }} */ o) => { calls.push([list, o.deadline]); return list === batch.tickets ? report('pending', 0) : report() })
    const out = await fillSummaries({ dateISO: '2026-12-22', load: async () => slate, save: vi.fn(), summarise, aiKey: 'k', env: {}, now: () => 1_000_000, budgetMs: 5000 })
    expect(calls.map(([list]) => list)).toEqual([slate.accumulators, batch.tickets])
    expect(calls.map(([, d]) => d)).toEqual([1_005_000, 1_005_000])
    expect(out.status).toBe('pending')
    expect(slate.accumulatorsMeta?.ai).toMatchObject({ status: 'ok' })
  })

  it('sends nothing while a batch has used up the allowance today, or when every batch is done', async () => {
    const summarise = vi.fn()
    const spent = slateWith('ok', [{ batch: 1, tickets: [ticket(2, { ai: null, aiPending: true })], ai: { status: 'pending', note: 'free daily allowance used up', retriedAt: '2026-12-22T01:00:00Z' } }])
    expect(await fillSummaries({ dateISO: '2026-12-22', load: async () => spent, save: vi.fn(), summarise, aiKey: 'k', env: {}, now: () => Date.parse('2026-12-22T10:00:00Z') })).toMatchObject({ status: 'nothing', note: expect.stringMatching(/allowance/) })
    const done = slateWith('ok', [{ batch: 1, tickets: [ticket(2, { ai: { summary: 's', model: 'm' } })], ai: { status: 'ok' } }, { batch: 2, tickets: [ticket(2)] }])
    expect(await fillSummaries({ dateISO: '2026-12-22', load: async () => done, save: vi.fn(), summarise, aiKey: 'k', env: {} })).toMatchObject({ status: 'nothing' })
    expect(summarise).not.toHaveBeenCalled()
  })
})
