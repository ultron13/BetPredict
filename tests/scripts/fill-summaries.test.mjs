// V-5: the scheduled summaries step on Vercel. It writes the missing summaries of today's
// published tickets within a time budget, saves, and leaves the rest pending for the next run.
import { describe, it, expect, vi } from 'vitest'
import { fillSummaries, SUMMARY_BUDGET_MS } from '../../scripts/fetch-predictions.mjs'
import { partial } from '../fixtures.mjs'

/** @type {(status: string, tickets: object[]) => import('../../scripts/lib/slate.mjs').SlSlate} */
const slateWith = (status, tickets) => partial({
  slateDate: '2026-12-10',
  sources: {},
  accumulators: tickets,
  accumulatorsMeta: { builtAt: '2026-12-09T22:01:00Z', ai: { status } },
})
/** @type {(size: number, ai?: object | null) => import('../../scripts/lib/slate.mjs').SlTicket & { aiTries?: number }} */
const ticket = (size, ai = null) => partial({ status: 'built', size, ticket: 1, legs: [], ai, ...(ai ? {} : { aiPending: true }) })

describe('V-5 fillSummaries', () => {
  it('does nothing when there is no slate, no tickets, or the summaries are done', async () => {
    const save = vi.fn()
    const summarise = vi.fn()
    for (const slate of [null, partial({ slateDate: '2026-12-10' }), slateWith('ok', [ticket(2, { summary: 's' })]), slateWith('skipped', [ticket(2)])]) {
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
    expect(slate.accumulators.map((a) => /** @type {{ summary?: string } | undefined} */ (a.ai)?.summary ?? null)).toEqual(['Kept.', 'New.', 'New.', null])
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
  const quotaSlate = (retriedAt) => partial({ ...slateWith('pending', [ticket(2)]), accumulatorsMeta: { builtAt: '2026-12-13T22:06:00Z', ai: { status: 'pending', note: 'free daily allowance used up', retriedAt } } })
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
