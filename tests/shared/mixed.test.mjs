// I-21: accumulators mixing today's, tomorrow's and the day after's games.
import { describe, it, expect } from 'vitest'
import { addMixedBatch, stampMixedResults, MIN_NEW_MATCHES, MAX_BATCHES } from '../../shared/mixed.mjs'
import { gradeAccumulator } from '../../shared/accumulators.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const m = (id, kickoffUtc, p = 0.6) => match({
  id, home: `H${id}`, away: `A${id}`, kickoffUtc, probs: { home: p, draw: (1 - p) / 2, away: (1 - p) / 2 },
  tips: [tip('model', 'Match Result', `H${id} to win`, { prob: p }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
})
const day = (date, ids, p) => slate(date, [{ key: 'football', name: 'Football', matches: ids.map((id) => m(id, `${date}T18:00:00.000Z`, p)) }])
const ids = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i}`)

describe('IMP-21 mixed accumulators over three days', () => {
  it('IMP-21-1 a batch mixes the days: every built ticket of 4+ legs holds games from two days or more', () => {
    const slates = [day('2026-12-08', ids('a', 20), 0.8), day('2026-12-09', ids('b', 8)), day('2026-12-10', ids('c', 8))]
    const { batches, added } = addMixedBatch([], slates, { now: new Date('2026-12-08T10:00:00Z') })
    expect(batches).toHaveLength(1)
    expect(added).toMatchObject({ id: '2026-12-08-mix1', batch: 1, days: ['2026-12-08', '2026-12-09', '2026-12-10'], matches: 36, newMatches: 36 })
    const built = added.tickets.filter((t) => t.status === 'built')
    expect(built.length).toBeGreaterThan(0)
    for (const t of built) {
      expect(t.legs.every((l) => ['2026-12-08', '2026-12-09', '2026-12-10'].includes(l.date))).toBe(true)
      if (t.size >= 4) expect(Object.keys(/** @type {{ days: Record<string, number> }} */ (t).days).length).toBeGreaterThanOrEqual(2)
    }
    // Today is the strongest, yet the day cap (two-thirds) leaves room for the other days.
    const six = built.find((t) => t.size === 6)
    expect(/** @type {{ days: Record<string, number> }} */ (six).days['2026-12-08']).toBeLessThanOrEqual(4)
    expect(new Set(added.tickets.map((t) => t.id)).size).toBe(added.tickets.length)
  })

  it('IMP-21-2 no batch from a single day; started games are not legs', () => {
    expect(addMixedBatch([], [day('2026-12-08', ids('a', 10)), null, null]).added).toBeNull()
    const slates = [day('2026-12-08', ids('a', 10)), day('2026-12-09', ids('b', 10))]
    const { added } = addMixedBatch([], slates, { now: new Date('2026-12-08T19:00:00Z') }) // today's games kicked off at 18:00
    expect(added).toBeNull()
  })

  it('IMP-21-3 posted batches never change; a new one is added once enough new games arrive', () => {
    const slates = [day('2026-12-08', ids('a', 10)), day('2026-12-09', ids('b', 6))]
    const first = addMixedBatch([], slates).batches
    const frozen = structuredClone(first)
    // Two new games: not enough for a new batch.
    slates[1].sports[0].matches.push(m('new0', '2026-12-09T18:00:00.000Z'), m('new1', '2026-12-09T18:00:00.000Z'))
    expect(addMixedBatch(first, slates).added).toBeNull()
    // The day after's previews arrive.
    const later = [...slates, day('2026-12-10', ids('c', MIN_NEW_MATCHES))]
    const { batches, added } = addMixedBatch(first, later)
    expect(batches[0]).toEqual(frozen[0])
    expect(added).toMatchObject({ id: '2026-12-08-mix2', batch: 2, newMatches: MIN_NEW_MATCHES + 2 })
    expect(added.days).toEqual(['2026-12-08', '2026-12-09', '2026-12-10'])
    // At most MAX_BATCHES a day.
    const full = Array.from({ length: MAX_BATCHES }, (_, i) => ({ ...batches[0], batch: i + 1, matchKeys: [] }))
    expect(addMixedBatch(full, later).added).toBeNull()
  })

  it('IMP-21-4 settlement stamps other days\' grades on the legs; the ticket grades from them', () => {
    const today = day('2026-12-08', ids('a', 6))
    const tomorrow = day('2026-12-09', ids('b', 6))
    const { added } = addMixedBatch([], [today, tomorrow])
    today.mixed = { batches: [added] }
    const t = added.tickets.find((x) => x.status === 'built' && x.size === 4)
    const away = t.legs.find((l) => l.date === '2026-12-09')
    expect(gradeAccumulator(t, today).pending).toBe(4)
    // Tomorrow's game is played: every tip of it lost.
    const g = tomorrow.sports[0].matches.find((x) => x.id === away.matchId)
    g.result = { status: 'lost', score: '0-1', tipResults: g.tips.map(() => 'lost') }
    expect(stampMixedResults(today, new Map([['2026-12-09', tomorrow]]))).toBeGreaterThan(0)
    // Settlement writes the grade onto the stored leg.
    expect(/** @type {{ result?: string }} */ (away).result).toBe('lost')
    expect(gradeAccumulator(t, today).status).toBe('lost')
    expect(stampMixedResults(today, new Map([['2026-12-09', tomorrow]]))).toBe(0) // already stamped
  })
})

describe('IMP-23 mixed tickets have their own track record', () => {
  it('IMP-23-1 accumulatorStats counts mixed tickets separately, grading later days from leg.result', async () => {
    const { accumulatorStats, mixedTickets } = await import('../../scripts/lib/stats.mjs')
    const today = day('2026-12-08', ids('a', 6))
    const tomorrow = day('2026-12-09', ids('b', 6))
    const { added } = addMixedBatch([], [today, tomorrow])
    today.mixed = { batches: [added] }
    const two = added.tickets.find((t) => t.status === 'built' && t.size === 2)
    // Settle every game of both days as won.
    for (const s of [today, tomorrow]) for (const g of s.sports[0].matches) g.result = { status: 'won', score: '1-0', tipResults: g.tips.map(() => 'won') }
    stampMixedResults(today, new Map([['2026-12-09', tomorrow]]))
    const mixed = accumulatorStats([today], undefined, { tickets: mixedTickets })
    expect(mixed[2]).toMatchObject({ built: added.tickets.filter((t) => t.status === 'built' && t.size === 2).length, won: 3, lost: 0, pending: 0 })
    expect(mixed[2].legs.won).toBeGreaterThanOrEqual(two.legs.length)
    // The daily record is untouched by mixed tickets.
    expect(accumulatorStats([today])).toEqual({})
  })

  it('accumulatorHistory lists mixed tickets, lost ones too, and gives legs for one batch (iteration 132)', async () => {
    const { accumulatorHistory, accumulatorStats, mixedTickets } = await import('../../scripts/lib/stats.mjs')
    const today = day('2026-12-08', ids('a', 6))
    const tomorrow = day('2026-12-09', ids('b', 6))
    const { added } = addMixedBatch([], [today, tomorrow])
    today.mixed = { batches: [added, { ...structuredClone(added), id: '2026-12-08-mix2', batch: 2 }] }
    for (const [s, r] of /** @type {const} */ ([[today, 'won'], [tomorrow, 'lost']])) for (const g of s.sports[0].matches) g.result = { status: r, score: '1-0', tipResults: g.tips.map(() => r) }
    stampMixedResults(today, new Map([['2026-12-09', tomorrow]]))
    const all = accumulatorHistory([today, tomorrow], { kind: 'mixed' })
    const stats = Object.values(accumulatorStats([today, tomorrow], undefined, { tickets: mixedTickets }))
    // The same tickets as the record by size.
    for (const k of /** @type {const} */ (['won', 'lost'])) expect(all.filter((a) => a.status === k)).toHaveLength(stats.reduce((n, r) => n + r[k], 0))
    expect(all.some((a) => a.status === 'lost')).toBe(true)
    expect(all[0]).toMatchObject({ date: '2026-12-08', batch: 2 })
    expect(all.every((a) => !('legs' in a))).toBe(true)
    const one = accumulatorHistory([today, tomorrow], { kind: 'mixed', date: '2026-12-08', batch: 1 })
    expect(one).toHaveLength(all.length / 2)
    const lost = /** @type {{ legs: Array<{ date: string, result: string }> } | undefined} */ (/** @type {unknown} */ (one.find((a) => a.status === 'lost')))
    expect(lost?.legs.every((l) => l.result === (l.date === '2026-12-08' ? 'won' : 'lost'))).toBe(true)
    // The daily history is as before.
    expect(accumulatorHistory([today, tomorrow])).toEqual([])
  })
})
