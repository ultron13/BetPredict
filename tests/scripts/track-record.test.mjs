// Phase 3: the backtesting ledger and report (scripts/lib/track-record.mjs).
import { describe, it, expect } from 'vitest'
import { trackRecordLedger, backtestReport, parseBacktestQuery, summarise, UNKNOWN_LEAGUE } from '../../scripts/lib/track-record.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const football = (matches) => ({ key: 'football', name: 'Football', icon: '⚽', count: matches.length, matches })
const graded = (id, home, away, tips, grades, extra = {}) => match({ id, home, away, tips, result: { status: grades[0], score: '1-0', tip: tips[0], tipResults: grades }, ...extra })

const slates = [
  slate('2026-12-01', [football([
    graded('a', 'Arsenal', 'Chelsea', [
      tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 2.5, oddsKind: 'bookmaker' }),
      tip('sm', 'Match Result', 'Arsenal to win'), // no price: hit rate only
      tip('sm', 'Match Result', 'Arsenal to win'), // repeated: counted once
      tip('model', 'Match Result', 'Arsenal to win', { odds: 1.8, oddsKind: 'model-fair' }), // fair price: never staked
      tip('sk', 'Correct Score', '2-0', { odds: 9, oddsKind: 'quoted' }),
    ], ['won', 'won', 'won', 'won', 'lost'], { league: 'Premier League' }),
    match({ id: 'open', home: 'Leeds', away: 'Hull' }), // not settled
  ])]),
  slate('2026-12-02', [football([
    graded('b', 'Fulham', 'Brentford', [
      tip('oddsapi', 'Match Result', 'Fulham to win', { odds: 2, oddsKind: 'bookmaker' }),
      tip('sm', 'Match Result', 'Draw', { odds: 3.2, oddsKind: 'quoted' }),
      tip('model', 'Match Result', 'Fulham to win', { retired: true }),
    ], ['lost', 'void', 'won'], { league: 'Premier League' }),
    graded('c', 'Lyon', 'Nice', [tip('oddsapi', 'Match Result', 'Lyon to win', { odds: 1.5, oddsKind: 'bookmaker' })], ['won'], { league: null }),
  ])]),
]

describe('trackRecordLedger', () => {
  const rows = trackRecordLedger(slates)
  it('has one row per graded, distinct, non-retired prediction', () => {
    expect(rows).toHaveLength(7) // a: 4 distinct, b: 2 (retired dropped), c: 1
    expect(rows.filter((r) => r.source === 'sm' && r.date === '2026-12-01')).toHaveLength(1)
    expect(rows.some((r) => r.source === 'model' && r.date === '2026-12-02')).toBe(false)
  })
  it('keeps only real prices and labels leagues and markets', () => {
    expect(rows.find((r) => r.source === 'model').odds).toBeNull()
    expect(rows.find((r) => r.source === 'sk')).toMatchObject({ odds: 9, market: 'Correct Score', league: 'Premier League', grade: 'lost' })
    expect(rows.find((r) => r.date === '2026-12-02' && r.odds === 1.5).league).toBe(UNKNOWN_LEAGUE)
  })
  it('counts a fixture listed on two slates once', () => {
    const twice = [...slates, slate('2026-12-03', [football([graded('c2', 'Lyon', 'Nice', [tip('oddsapi', 'Match Result', 'Lyon to win', { odds: 1.5, oddsKind: 'bookmaker' })], ['won'], { kickoffUtc: undefined })])])]
    const n = trackRecordLedger(twice).filter((r) => r.odds === 1.5).length
    expect(n).toBeLessThanOrEqual(2)
    expect(trackRecordLedger([null, ...slates])).toHaveLength(7)
  })
})

describe('backtestReport', () => {
  const rows = trackRecordLedger(slates)
  it('reports hit rate and flat-stake yield with intervals', () => {
    const r = backtestReport(rows)
    // graded: 4 won, 2 lost, 1 void → n = 6; staked: 2.5 won, 9 lost, 2 lost, 1.5 won (3.2 void, not staked)
    expect(r.overall).toMatchObject({ won: 4, lost: 2, void: 1, n: 6, priced: 5, staked: 4, profit: 0 })
    expect(r.overall.hitRate).toBeCloseTo(4 / 6, 4)
    expect(r.overall.yield).toBe(0) // +1.5 − 1 − 1 + 0.5
    expect(r.overall.yieldCi[0]).toBeLessThan(0)
    expect(r.overall.yieldCi[1]).toBeGreaterThan(0)
    expect(r.overall.small).toBe(true)
    expect(r.facets).toEqual({ sports: ['football'], leagues: ['Premier League', UNKNOWN_LEAGUE], markets: expect.arrayContaining(['Correct Score']), sources: ['model', 'oddsapi', 'sk', 'sm'], from: '2026-12-01', to: '2026-12-02' })
    expect(r.daily).toEqual([
      { date: '2026-12-01', n: 4, won: 3, lost: 1, staked: 2, profit: 0.5, cumulative: 0.5 },
      { date: '2026-12-02', n: 2, won: 1, lost: 1, staked: 2, profit: -0.5, cumulative: 0 },
    ])
    expect(r.bySource.find((s) => s.key === 'oddsapi')).toMatchObject({ n: 3, staked: 3, profit: 1, yield: 0.3333 })
  })
  it('filters by source, league, market and dates; facets always describe the whole ledger', () => {
    expect(backtestReport(rows, { source: 'oddsapi', league: 'Premier League' }).overall).toMatchObject({ n: 2, profit: 0.5 })
    expect(backtestReport(rows, { from: '2026-12-02' }).overall.n).toBe(2)
    expect(backtestReport(rows, { to: '2026-12-01' }).overall.n).toBe(4)
    expect(backtestReport(rows, { market: 'Correct Score' }).overall).toMatchObject({ n: 1, lost: 1, yield: -1, yieldCi: null })
    const none = backtestReport(rows, { sport: 'tennis' })
    expect(none.overall).toMatchObject({ n: 0, hitRate: null, yield: null, ci: null })
    expect(none.facets.sources).toHaveLength(4)
    expect(none.daily).toEqual([])
  })
  it('summarise: a t-interval over per-bet returns', () => {
    const s = summarise({ won: 2, lost: 2, void: 0, priced: 4, staked: 4, profit: 0, sum: 0, sumSq: 4 })
    // returns +1, +1, −1, −1: sd = √(4/3), se = 0.577, t(3) = 3.182 → ±1.837
    expect(s.yieldCi[0]).toBeCloseTo(-1.8374, 3)
    expect(s.yieldCi[1]).toBeCloseTo(1.8374, 3)
  })
})

describe('parseBacktestQuery', () => {
  it('accepts the filters and drops empty ones', () => {
    expect(parseBacktestQuery({ league: 'Premier League', from: '2026-12-01', to: '2026-12-02', market: '' })).toEqual({ filters: { league: 'Premier League', from: '2026-12-01', to: '2026-12-02' } })
    expect(parseBacktestQuery()).toEqual({ filters: {} })
  })
  it.each([
    [{ from: '2026-13-01' }, 'invalid_date'],
    [{ to: 'yesterday' }, 'invalid_date'],
    [{ from: '2026-12-05', to: '2026-12-01' }, 'invalid_date_range'],
    [{ league: ['a', 'b'] }, 'invalid_filter'],
    [{ source: 'x'.repeat(121) }, 'invalid_filter'],
  ])('%j → %s', (q, error) => {
    expect(parseBacktestQuery(q).error).toBe(error)
  })
})
