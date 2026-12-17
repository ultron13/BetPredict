// V-5: the scheduled summaries step on Vercel. It writes the missing summaries of today's
// published tickets within a time budget, saves, and leaves the rest pending for the next run.
import { describe, it, expect, vi } from 'vitest'
import { fillSummaries, SUMMARY_BUDGET_MS } from '../../scripts/fetch-predictions.mjs'

const slateWith = (status, tickets) => ({
  slateDate: '2026-12-10',
  sources: {},
  accumulators: tickets,
  accumulatorsMeta: { builtAt: '2026-12-09T22:01:00Z', ai: { status } },
})
const ticket = (size, ai = null) => ({ status: 'built', size, ticket: 1, legs: [], ai, ...(ai ? {} : { aiPending: true }) })

describe('V-5 fillSummaries', () => {
  it('does nothing when there is no slate, no tickets, or the summaries are done', async () => {
    const save = vi.fn()
    const summarise = vi.fn()
    for (const slate of [null, { slateDate: '2026-12-10' }, slateWith('ok', [ticket(2, { summary: 's' })]), slateWith('skipped', [ticket(2)])]) {
      const out = await fillSummaries({ dateISO: '2026-12-10', load: async () => slate, save, summarise, aiKey: 'k' })
      expect(out.status).toBe('nothing')
    }
    expect(summarise).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it('skips without a key, and saves nothing', async () => {
    const save = vi.fn()
    const out = await fillSummaries({ dateISO: '2026-12-10', load: async () => slateWith('pending', [ticket(2)]), save, aiKey: '' })
    expect(out).toEqual({ status: 'skipped', date: '2026-12-10', note: 'OPENROUTER_API_KEY not set' })
    expect(save).not.toHaveBeenCalled()
  })

  it('fills only the missing ones within the budget, saves the slate, and reports what is left', async () => {
    const slate = slateWith('pending', [ticket(2, { summary: 'Kept.', model: 'm0' }), ticket(4), ticket(6), ticket(8)])
    const save = vi.fn()
    let t = 1_000_000
    const chatImpl = vi.fn(async () => { t += 80_000; return { text: 'New.', model: 'm' } })
    const { summariseAccumulators } = await import('../../scripts/lib/acca-ai.mjs')
    const summarise = (accas, opts) => summariseAccumulators(accas, { ...opts, chatImpl })
    const out = await fillSummaries({ dateISO: '2026-12-10', load: async () => slate, save, summarise, aiKey: 'k', aiModel: 'm', env: {}, now: () => t, log: () => {} })
    // 150 s budget, 80 s per summary: starts at 0, 80 s; the third would start at 160 s.
    expect(chatImpl).toHaveBeenCalledTimes(2)
    expect(out).toEqual({ status: 'pending', date: '2026-12-10', count: 3, pending: 1 })
    expect(slate.accumulators.map((a) => a.ai?.summary ?? null)).toEqual(['Kept.', 'New.', 'New.', null])
    expect(slate.accumulators[3].aiPending).toBe(true)
    expect(slate.accumulatorsMeta).toMatchObject({ builtAt: '2026-12-09T22:01:00Z', ai: { status: 'pending', count: 3, pending: 1, retriedAt: expect.any(String) } })
    expect(save).toHaveBeenCalledWith('2026-12-10', slate)
  })

  it('the budget leaves room for one slow summary inside the 300 s limit', () => {
    expect(SUMMARY_BUDGET_MS + 2 * 60_000).toBeLessThan(300_000)
  })

  it('a load or save failure fails the step', async () => {
    await expect(fillSummaries({ dateISO: '2026-12-10', load: async () => { throw new Error('redis down') } })).rejects.toThrow('redis down')
    const summarise = vi.fn(async () => ({ status: 'ok', count: 1, model: 'm' }))
    await expect(fillSummaries({ dateISO: '2026-12-10', load: async () => slateWith('pending', [ticket(2)]), save: async () => { throw new Error('write failed') }, summarise, aiKey: 'k', env: {} })).rejects.toThrow('write failed')
  })
})

// 2026-12-13: missing summaries were retried on every one of 36 runs a day, two requests per
// failure, against a free allowance of 50 requests a day shared with the assistant.
describe('failed summaries stop being retried', () => {
  it('skips the step when every missing summary has used its tries', async () => {
    const { ACCA_AI_TRIES } = await import('../../scripts/lib/acca-ai.mjs')
    const save = vi.fn()
    const summarise = vi.fn()
    const spent = { ...ticket(2), aiTries: ACCA_AI_TRIES }
    const out = await fillSummaries({ dateISO: '2026-12-10', load: async () => slateWith('partial', [ticket(4, { summary: 's' }), spent]), save, summarise, aiKey: 'k' })
    expect(out).toMatchObject({ status: 'nothing', note: 'missing summaries have used their tries' })
    expect(summarise).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
  it('counts a failed try on the ticket and leaves a spent one alone', async () => {
    const { summariseAccumulators, ACCA_AI_TRIES } = await import('../../scripts/lib/acca-ai.mjs')
    const fail = Object.assign(new Error('upstream'), { code: 'upstream' })
    const chatImpl = vi.fn(async () => { throw fail })
    const fresh = ticket(2)
    const spent = { ...ticket(4), aiTries: ACCA_AI_TRIES }
    await summariseAccumulators([fresh, spent], { apiKey: 'k', model: 'm', chatImpl, onlyMissing: true })
    expect(fresh.aiTries).toBe(1)
    expect(chatImpl).toHaveBeenCalledTimes(1) // the spent ticket costs nothing
  })
})

describe('fillSummaries waits for the allowance to reset (live 2026-12-14: a refused request every 15 min)', () => {
  const quotaSlate = (retriedAt) => ({ ...slateWith('pending', [ticket(2)]), accumulatorsMeta: { builtAt: '2026-12-13T22:06:00Z', ai: { status: 'pending', note: 'free daily allowance used up', retriedAt } } })
  it('sends no request later the same UTC day', async () => {
    const summarise = vi.fn()
    const save = vi.fn()
    const out = await fillSummaries({ dateISO: '2026-12-14', load: async () => quotaSlate('2026-12-13T22:17:12.660Z'), save, summarise, aiKey: 'k', now: () => Date.parse('2026-12-13T23:45:00Z') })
    expect(out).toMatchObject({ status: 'nothing', note: 'free daily allowance used up; it resets at midnight UTC' })
    expect(summarise).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
  it('tries again once the UTC day has turned', async () => {
    const summarise = vi.fn(async () => ({ status: 'ok', count: 1, model: 'm' }))
    const out = await fillSummaries({ dateISO: '2026-12-14', load: async () => quotaSlate('2026-12-13T23:45:00Z'), save: vi.fn(), summarise, aiKey: 'k', env: {}, now: () => Date.parse('2026-12-14T00:00:30Z'), log: () => {} })
    expect(summarise).toHaveBeenCalledOnce()
    expect(out.status).toBe('ok')
  })
})

// B-13 (user 2026-12-17: "ticket 1, latest batch"): once the day's own tickets have nothing
// left to write, the step summarises ticket 1 of each size in one mixed batch a day.
describe('B-13 fillSummaries writes one mixed batch a day', () => {
  const T = (h) => Date.parse(`2026-12-17T${String(h).padStart(2, '0')}:00:00Z`)
  const mixedTicket = (size, ticket) => ({ status: 'built', size, ticket, legs: [{ home: 'A', away: 'B', sport: 'football', market: 'Match Result', pick: 'A to win', prob: 0.6, probFrom: 'market', backers: ['sm'], date: '2026-12-18' }] })
  const batch = (n, h) => ({ id: `2026-12-17-mix${n}`, batch: n, builtAt: new Date(T(h)).toISOString(), days: ['2026-12-17', '2026-12-18'], tickets: [2, 3].flatMap((size) => [1, 2, 3].map((t) => mixedTicket(size, t))) })
  const doneSlate = (batches) => ({ ...slateWith('ok', [ticket(2, { summary: 's', model: 'm' })]), slateDate: '2026-12-17', mixed: { batches } })
  const run = async (slate, opts = {}) => {
    const { summariseAccumulators } = await import('../../scripts/lib/acca-ai.mjs')
    const chatImpl = vi.fn(async () => ({ text: 'Mixed summary.', model: 'm' }))
    const save = vi.fn()
    const out = await fillSummaries({ dateISO: '2026-12-17', load: async () => slate, save, summarise: (a, o) => summariseAccumulators(a, { ...o, chatImpl }), aiKey: 'k', aiModel: 'm', env: {}, now: () => T(12), log: () => {}, ...opts })
    return { out, chatImpl, save }
  }

  it('summarises ticket 1 of each size in the settled latest batch, and records it on the batch', async () => {
    const slate = doneSlate([batch(1, 6), batch(2, 9)])
    const { out, chatImpl, save } = await run(slate)
    expect(chatImpl).toHaveBeenCalledTimes(2) // sizes 2 and 3, ticket 1 each
    const [b1, b2] = slate.mixed.batches
    expect(b2.tickets.filter((t) => t.ai?.summary).map((t) => [t.size, t.ticket])).toEqual([[2, 1], [3, 1]])
    expect(b2.tickets.filter((t) => t.aiSkipped).length).toBe(4)
    expect(b2.ai).toMatchObject({ status: 'ok', count: 2, retriedAt: expect.any(String) })
    expect(b1.ai).toBeUndefined()
    expect(b1.tickets.some((t) => t.ai || t.aiSkipped)).toBe(false)
    expect(chatImpl.mock.calls[0][0].messages[1].content).toContain('2026-12-18: A v B')
    expect(out).toEqual({ status: 'nothing', date: '2026-12-17', ai: 'ok', mixed: { batch: 2, status: 'ok', count: 2 } })
    expect(save).toHaveBeenCalledWith('2026-12-17', slate)
  })

  it('leaves mixed tickets alone while the day\'s own tickets still have summaries to write', async () => {
    const slate = { ...slateWith('pending', [ticket(2)]), slateDate: '2026-12-17', mixed: { batches: [batch(1, 6)] } }
    const { out } = await run(slate)
    expect(slate.mixed.batches[0].ai).toBeUndefined()
    expect(out.mixed).toBeUndefined()
  })

  it('does nothing for a batch posted under two hours ago, and costs no request', async () => {
    const slate = doneSlate([batch(1, 11)])
    const { out, chatImpl, save } = await run(slate)
    expect(chatImpl).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(out.status).toBe('nothing')
    expect(out.mixed).toBeUndefined()
  })

  it('chooses no batch without a key, so one can still be chosen once a key is set', async () => {
    const slate = doneSlate([batch(1, 6)])
    const { out, save } = await run(slate, { aiKey: '' })
    expect(slate.mixed.batches[0].ai).toBeUndefined()
    expect(save).not.toHaveBeenCalled()
    expect(out.status).toBe('nothing')
  })

  it('waits for midnight UTC once the free allowance ran out on a mixed batch today', async () => {
    const b = { ...batch(1, 6), ai: { status: 'pending', count: 0, note: 'free daily allowance used up', retriedAt: new Date(T(10)).toISOString() } }
    const slate = doneSlate([b])
    const { chatImpl, save } = await run(slate)
    expect(chatImpl).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
})
