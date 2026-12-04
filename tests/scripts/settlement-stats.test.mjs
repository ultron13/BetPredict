import { describe, it, expect } from 'vitest'
import { lookup, gradeTips, settleMatch, settleSlate, pickHeadline } from '../../scripts/lib/settlement.mjs'
import { computeStats, summariseSlate, withAcc, withinDays } from '../../scripts/lib/stats.mjs'
import { tip, match, slate, clone } from '../fixtures.mjs'

const NOW = '2026-12-02T08:00:00.000Z'

describe('lookup', () => {
  const results = new Map([['arsenal|chelsea', { hg: 2, ag: 1 }]])
  it('finds scores in either orientation', () => {
    expect(lookup(results, 'Arsenal', 'Chelsea')).toEqual({ hg: 2, ag: 1 })
    expect(lookup(results, 'Chelsea', 'Arsenal')).toEqual({ hg: 1, ag: 2 })
    expect(lookup(results, 'Spurs', 'Chelsea')).toBeNull()
  })
})

describe('settleMatch', () => {
  it('grades the headline and every tip of a pending match', () => {
    const m = match({ tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('sm', 'Total Goals', 'Over 2.5'), tip('model', 'Match Result', 'Chelsea to win', { confidence: 3 })] })
    expect(settleMatch(m, { hg: 2, ag: 0 }, NOW)).toBe(true)
    expect(m.result).toEqual({
      status: 'won',
      score: '2-0',
      tip: { source: 'sm', market: 'Match Result', pick: 'Arsenal to win' },
      tipResults: ['won', 'lost', 'lost'],
      settledAt: NOW,
    })
  })
  it('does nothing without a score or tips', () => {
    expect(settleMatch(match(), null)).toBe(false)
    expect(settleMatch(match({ tips: [] }), { hg: 1, ag: 0 })).toBe(false)
  })
  it('never re-grades a settled headline but backfills per-tip grades', () => {
    const m = match({ result: { status: 'lost', score: '0-1', tip: { source: 'model', market: 'Match Result', pick: 'Arsenal to win' } } })
    expect(settleMatch(m, { hg: 5, ag: 0 })).toBe(true)
    expect(m.result.status).toBe('lost')
    expect(m.result.tipResults).toEqual(['lost', 'lost'])
    expect(settleMatch(m, null)).toBe(false) // already backfilled
  })
  it('skips backfill when the stored score is unusable', () => {
    expect(settleMatch(match({ result: { status: 'void', score: 'abandoned' } }), null)).toBe(false)
    expect(settleMatch(match({ result: { status: 'void' } }), null)).toBe(false)
  })
  it('grades using normalised tips (legacy score orientation repaired)', () => {
    const m = match({ home: 'Senegal', away: 'Saudi Arabia', tips: [tip('sm', 'Match Result', 'Senegal to win'), tip('sm', 'Correct Score', '0-2')] })
    expect(gradeTips(m, 2, 0)).toEqual(['won', 'won'])
  })
  it('re-exports the shared headline rule', () => {
    expect(pickHeadline([tip('model', 'Match Result', 'x'), tip('sm', 'Total', 'Over 1.5')]).source).toBe('sm')
  })
})

describe('settleSlate', () => {
  it('counts newly settled and backfilled matches', () => {
    const s = slate('2026-12-01', [{
      key: 'football', name: 'Football', count: 3, matches: [
        match({ id: 'a' }),
        match({ id: 'b', home: 'Spurs', away: 'Fulham' }),
        match({ id: 'c', home: 'Leeds', away: 'Hull', result: { status: 'won', score: '1-0', tip: {} } }),
      ],
    }])
    const results = new Map([['arsenal|chelsea', { hg: 1, ag: 1 }]])
    expect(settleSlate(s, results, NOW)).toEqual({ settled: 1, backfilled: 1 })
    expect(s.sports[0].matches[0].result.status).toBe('lost')
    expect(s.sports[0].matches[1].result).toBeUndefined()
  })
})

describe('stats', () => {
  const settled = (id, status, extra = {}) => match({
    id,
    result: { status, score: '1-0', tip: { source: 'sm', market: 'Match Result', pick: 'Arsenal to win' }, ...extra },
  })

  it('summarises a slate for the dates index', () => {
    const s = slate('2026-12-01', [{ key: 'football', matches: [settled('a', 'won'), settled('b', 'lost'), settled('c', 'void'), match({ id: 'd' })] }])
    expect(summariseSlate(s)).toEqual({ date: '2026-12-01', total: 4, settled: 2, won: 1, lost: 1, void: 1, pending: 1 })
  })

  it('computes match-level and prediction-level accuracy without double counting', () => {
    const dup = settled('a', 'won', { tipResults: ['won', 'won', 'lost'] })
    dup.tips = [tip('sm', 'Match Result', 'Arsenal to win'), tip('sm', 'Match Result', 'Arsenal to win'), tip('model', 'Total Goals', 'Over 2.5')]
    const s1 = slate('2026-12-01', [
      { key: 'football', matches: [dup, dup, settled('b', 'lost', { tipResults: ['lost', 'void'] }), match({ id: 'p' })] },
      { key: 'tennis', matches: [match({ id: 't', result: { status: 'won', score: '2-0' } })] },
    ])
    const s2 = slate('2026-11-30', [{ key: 'football', matches: [settled('x', 'void'), match({ id: 'y', result: { status: 'odd' } })] }])
    const st = computeStats([s1, s2], new Date(NOW))

    expect(st.totalMatches).toBe(6) // duplicate "a" counted once
    expect(st.pending).toBe(1)
    expect(st.overall).toEqual({ won: 2, lost: 1, void: 1, settled: 3, accuracy: 66.7 })
    expect(st.bySource.sm).toMatchObject({ won: 1, lost: 1, void: 1 })
    expect(st.bySource.unknown).toMatchObject({ won: 1 })
    expect(st.byMarket.Unknown.won).toBe(1)
    expect(st.bySport.tennis.accuracy).toBe(100)
    // prediction level: duplicate identical sm tip counted once → sm won 1; model: lost (a) + lost, void (b)
    expect(st.predictions.overall).toEqual({ won: 1, lost: 2, void: 1, settled: 3, accuracy: 33.3 })
    expect(st.predictions.bySource.model).toMatchObject({ lost: 2, void: 1 })
    expect(st.daily.map((d) => d.date)).toEqual(['2026-11-30', '2026-12-01'])
    expect(st.daily[1]).toMatchObject({ won: 2, lost: 1, pending: 1 })
    expect(st.updatedAt).toBe(NOW)
    expect(st.windowDays).toBe(31)
  })

  it('reports null accuracy when nothing is graded', () => {
    expect(withAcc({ won: 0, lost: 0, void: 2 })).toMatchObject({ settled: 0, accuracy: null })
    expect(computeStats([]).overall.accuracy).toBeNull()
  })

  it('does not mutate input slates', () => {
    const s = slate()
    const before = clone(s)
    computeStats([s])
    expect(s).toEqual(before)
  })
})

describe('stats periods', () => {
  const at = (slateDate) => ({ slateDate, sports: [] })
  const slates = ['2026-12-04', '2026-11-28', '2026-11-27', '2026-11-21', '2026-11-05'].map(at)
  it('keeps the last N days counted back from the newest slate, inclusive', () => {
    expect(withinDays(slates, 7).map((s) => s.slateDate)).toEqual(['2026-12-04', '2026-11-28'])
    expect(withinDays(slates, 14).map((s) => s.slateDate)).toEqual(['2026-12-04', '2026-11-28', '2026-11-27', '2026-11-21'])
    expect(withinDays(slates, 31)).toBe(slates)
    expect(withinDays([], 7)).toEqual([])
  })
  it('computeStats reports the period it covers', () => {
    expect(computeStats(slates, new Date(), { days: 7 })).toMatchObject({ windowDays: 7, daily: [{ date: '2026-11-28' }, { date: '2026-12-04' }] })
    expect(computeStats(slates).windowDays).toBe(31)
  })
})
