// B-09 (ralph/hardening): the settle job runs every hour over the same retained slates. A
// re-run must change nothing: no regrading, no second count, no flipped result, and a later
// conflicting score for a settled match is ignored (a correction is a deliberate act:
// public/data/results-override.json), mixed legs included.
import { describe, it, expect } from 'vitest'
import { settleSlate } from '../../scripts/lib/settlement.mjs'
import { createResultsMap } from '../../scripts/lib/results.mjs'
import { addMixedBatch, stampMixedResults } from '../../shared/mixed.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const NOW = '2026-12-09T10:00:00.000Z'
// Team names differ by letters (the matcher ignores digits and punctuation).
const NAMES = ['Arsenal', 'Burnley', 'Chelsea', 'Dundee', 'Everton', 'Fulham', 'Girona', 'Hibernian', 'Inter', 'Juventus', 'Kilmarnock', 'Leeds']
const T = (date, i, side) => `${NAMES[(date.endsWith('9') ? 6 : 0) + i]} ${side}`
const day = (date, n) => slate(date, [{ key: 'football', name: 'Football', matches: Array.from({ length: n }, (_, i) => match({
  id: `${date}-m${i}`, home: T(date, i, 'Rovers'), away: T(date, i, 'Wanderers'), probs: { home: 0.6, draw: 0.2, away: 0.2 },
  tips: [tip('sm', 'Match Result', `${T(date, i, 'Rovers')} to win`), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
})) }])

describe('B-09 settlement is idempotent', () => {
  it('B-09-1 a second run over the same scores changes nothing and counts nothing', () => {
    const s = day('2026-12-08', 4)
    const { map, list, put } = createResultsMap()
    put(T('2026-12-08', 0, 'Rovers'), T('2026-12-08', 0, 'Wanderers'), 2, 1)
    put(T('2026-12-08', 1, 'Rovers'), T('2026-12-08', 1, 'Wanderers'), 0, 0)
    expect(settleSlate(s, map, NOW, list)).toEqual({ settled: 2, backfilled: 0 })
    const once = structuredClone(s)
    expect(settleSlate(s, map, '2026-12-09T11:00:00.000Z', list)).toEqual({ settled: 0, backfilled: 0 })
    expect(s).toEqual(once) // settledAt included: not rewritten
  })

  it('B-09-2 a later conflicting score does not flip a settled match', () => {
    const s = day('2026-12-08', 1)
    const first = createResultsMap()
    first.put(T('2026-12-08', 0, 'Rovers'), T('2026-12-08', 0, 'Wanderers'), 2, 1)
    settleSlate(s, first.map, NOW, first.list)
    const graded = structuredClone(s.sports[0].matches[0].result)
    const later = createResultsMap()
    later.put(T('2026-12-08', 0, 'Rovers'), T('2026-12-08', 0, 'Wanderers'), 0, 3)
    expect(settleSlate(s, later.map, NOW, later.list)).toEqual({ settled: 0, backfilled: 0 })
    expect(s.sports[0].matches[0].result).toEqual(graded)
  })

  it('B-09-3 mixed legs are stamped once', () => {
    const today = day('2026-12-08', 6)
    const tomorrow = day('2026-12-09', 6)
    today.mixed = { batches: [addMixedBatch([], [today, tomorrow]).added] }
    const { map, list, put } = createResultsMap()
    for (let i = 0; i < 6; i++) put(T('2026-12-09', i, 'Rovers'), T('2026-12-09', i, 'Wanderers'), 1, 0)
    settleSlate(tomorrow, map, NOW, list)
    const byDate = new Map([['2026-12-08', today], ['2026-12-09', tomorrow]])
    expect(stampMixedResults(today, byDate)).toBeGreaterThan(0)
    const once = structuredClone(today.mixed)
    expect(stampMixedResults(today, byDate)).toBe(0)
    expect(today.mixed).toEqual(once)
  })
})
