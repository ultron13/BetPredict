// Phase 3: the backtesting ledger and report (scripts/lib/track-record.mjs).
import { describe, it, expect } from 'vitest'
import { trackRecordLedger, backtestReport, parseBacktestQuery, summarise, UNKNOWN_LEAGUE, isLedgerRow, withArchive, rowsByDate, recentPicks, chanceReport, sourceReport, runsReport } from '../../scripts/lib/track-record.mjs'
import { losingRuns } from '../../shared/metrics.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'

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

describe('losing runs (iteration 193)', () => {
  const row = (/** @type {string} */ date, /** @type {string} */ grade, extra = {}) => partial({ date, grade, source: 'sa', market: 'Match Result', fixture: `f${date}`, ...extra })
  it('counts wrong picks in a row: half losses too, voids skipped, a half win ends it', () => {
    expect(losingRuns(['lost', 'void', 'half-lost', 'lost', 'half-won', 'lost', 'pending'])).toEqual({ longest: 3, current: 1 })
    expect(losingRuns(['lost', 'won'])).toEqual({ longest: 1, current: 0 })
    expect(losingRuns([])).toEqual({ longest: 0, current: 0 })
  })
  it('goes by day and kick-off, whatever order the rows come in', () => {
    const at = (/** @type {string} */ h, /** @type {string} */ grade) => row('2026-12-02', grade, { kickoff: `2026-12-02T${h}:00:00Z` })
    const rows = [at('20', 'lost'), at('12', 'lost'), at('15', 'won'), row('2026-12-01', 'lost'), row('2026-12-03', 'lost')]
    expect(runsReport(rows)).toEqual({ longest: 2, current: 2 }) // 1st: lost; 2nd: lost, won, lost; 3rd: lost
    expect(runsReport([...rows].reverse())).toEqual({ longest: 2, current: 2 })
  })
  it('orders picks that start together by match and market, never by result', () => {
    const same = (/** @type {string[]} */ grades) => grades.map((g, i) => row('2026-12-01', g, { fixture: `f${i}`, kickoff: '2026-12-01T15:00:00Z' }))
    expect(runsReport(same(['lost', 'won', 'lost']).reverse())).toEqual({ longest: 1, current: 1 })
    expect(runsReport(same(['won', 'lost', 'lost']).reverse())).toEqual({ longest: 2, current: 2 })
  })
  it('the record keeps the kick-off, accepts archived rows without one, and reports one source', () => {
    const rows = trackRecordLedger([slate('2026-12-01', [football([graded('k', 'Leeds', 'Hull', [tip('sa', 'Match Result', 'Leeds to win'), tip('sk', 'Match Result', 'Hull to win')], ['lost', 'won'], { kickoffUtc: '2026-12-01T15:00:00Z' })])])])
    expect(rows[0].kickoff).toBe('2026-12-01T15:00:00Z')
    expect([isLedgerRow(rows[0]), isLedgerRow({ ...rows[0], kickoff: undefined }), isLedgerRow({ ...rows[0], kickoff: 5 })]).toEqual([true, true, false])
    expect([sourceReport(rows, 'sa').runs, sourceReport(rows, 'sk').runs]).toEqual([{ longest: 1, current: 1 }, { longest: 0, current: 0 }])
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
    const s = summarise({ won: 2, lost: 2, void: 0, priced: 4, staked: 4, profit: 0, sum: 0, sumSq: 4, clvN: 0, clvSum: 0, clvBeat: 0 })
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

describe('the graded-prediction archive (iteration 50)', () => {
  const rows = trackRecordLedger(slates)
  const row = (extra = {}) => ({ date: '2026-11-01', sport: 'football', league: 'Premier League', source: 'oddsapi', market: 'Match Result', grade: 'won', odds: 2, fixture: 'football|x|y|2026-11-01', ...extra })

  it('gives every row its fixture identity, shared by the picks on one match', () => {
    expect(rows.every((r) => typeof r.fixture === 'string' && r.fixture)).toBe(true)
    const onA = new Set(rows.filter((r) => r.date === '2026-12-01').map((r) => r.fixture))
    expect(onA.size).toBe(1)
    expect(new Set(rows.map((r) => r.fixture)).size).toBe(3) // a, b, c
  })

  it('checks a stored row before it counts', () => {
    for (const r of rows) expect(isLedgerRow(r)).toBe(true)
    expect(isLedgerRow(row({ odds: null, grade: 'half-won' }))).toBe(true)
    for (const bad of [null, 'row', row({ date: '1 Nov' }), row({ grade: 'maybe' }), row({ odds: 0.5 }), row({ fixture: '' }), row({ source: 3 })]) {
      expect(isLedgerRow(bad), JSON.stringify(bad)).toBe(false)
    }
  })

  it('lists every slate date for the archive, with no rows when nothing on it is graded', () => {
    const by = rowsByDate(rows, ['2026-12-01', '2026-12-02', '2026-12-05'])
    expect([...by.keys()]).toEqual(['2026-12-01', '2026-12-02', '2026-12-05'])
    expect(by.get('2026-12-01')).toHaveLength(4)
    expect(by.get('2026-12-02')).toHaveLength(3)
    expect(by.get('2026-12-05')).toEqual([])
  })

  it('adds archived days before the window and counts each fixture once', () => {
    const shared = rows.find((r) => r.date === '2026-12-01').fixture
    const archived = [
      { date: '2026-11-01', rows: [row(), row({ source: 'sm', odds: null }), { broken: true }] },
      { date: '2026-11-30', rows: [row({ date: '2026-11-30', fixture: shared })] }, // also listed in the window
      { date: '2026-12-01', rows: [row({ date: '2026-12-01' })] }, // inside the window: graded afresh
      { date: '2026-11-15', rows: [row({ date: '2026-11-16' })] }, // a row filed under the wrong day
    ]
    const out = withArchive(archived, rows, '2026-12-01')
    expect(out.archivedDays).toBe(2)
    expect(out.dropped).toBe(2)
    expect(out.rows.filter((r) => r.fixture === shared)).toEqual([archived[1].rows[0]])
    expect(out.rows).toHaveLength(3 + rows.length - 4)
    const report = backtestReport(out.rows)
    expect(report.facets.from).toBe('2026-11-01')
    expect(report.daily[0]).toMatchObject({ date: '2026-11-01', won: 2 })
  })

  it('is the window alone without an archive, and the archive alone without a window', () => {
    expect(withArchive([], rows, '2026-12-01')).toEqual({ rows, archivedDays: 0, dropped: 0 })
    expect(withArchive([{ date: '2026-12-05', rows: [row({ date: '2026-12-05' })] }], [], null).rows).toHaveLength(1)
  })
})

describe('closing-line value in the backtest (iteration 51)', () => {
  const closing = { probs: { home: 0.5, draw: 0.3, away: 0.2 }, snapshotAt: '2026-12-01T14:00:00Z', commenceAt: '2026-12-01T15:00:00Z' }
  const day = slate('2026-12-01', [football([
    graded('x', 'Arsenal', 'Chelsea', [
      tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 2.2, oddsKind: 'bookmaker' }), // +10 %
      tip('sm', 'Match Result', 'Draw', { odds: 3, oddsKind: 'quoted' }), // −10 %
      tip('sk', 'Match Result', 'Arsenal to win', { odds: 2.4, oddsKind: 'quoted' }), // +20 %
      tip('model', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'model-fair' }), // no real price
      tip('sm', 'Total Goals', 'Over 2.5', { odds: 1.9, oddsKind: 'quoted' }), // not a result pick
    ], ['won', 'lost', 'void', 'won', 'won'], { closing }),
    graded('y', 'Lyon', 'Nice', [tip('oddsapi', 'Match Result', 'Lyon to win', { odds: 2, oddsKind: 'bookmaker' })], ['won']), // no close
  ])])
  const rows = trackRecordLedger([day])

  it('gives each priced result pick its closing-line value', () => {
    expect(rows.map((r) => [r.source, r.market, r.clv])).toEqual([
      ['oddsapi', 'Match Result', 0.1], ['sm', 'Match Result', -0.1], ['sk', 'Match Result', 0.2],
      ['model', 'Match Result', null], ['sm', 'Total Goals', null], ['oddsapi', 'Match Result', null],
    ])
  })

  it('reports the mean and the share that beat the close, voids included', () => {
    const r = backtestReport(rows)
    expect(r.overall).toMatchObject({ clvN: 3, clv: 0.0667, beatClose: 0.6667 })
    expect(r.bySource.find((s) => s.key === 'sk')).toMatchObject({ clvN: 1, clv: 0.2, beatClose: 1 })
    expect(r.bySource.find((s) => s.key === 'model')).toMatchObject({ clvN: 0, clv: null, beatClose: null })
  })

  it('accepts archived rows from before it existed, and refuses a malformed value', () => {
    const { clv, ...old } = rows[0]
    expect(clv).toBe(0.1)
    expect(isLedgerRow(old)).toBe(true)
    expect(isLedgerRow({ ...old, clv: null })).toBe(true)
    expect(isLedgerRow({ ...old, clv: '0.1' })).toBe(false)
    expect(isLedgerRow({ ...old, clv: Infinity })).toBe(false)
  })
})

describe('recentPicks (iteration 131)', () => {
  it('lists each source’s graded picks, newest first, with the match and when the pick was first seen', () => {
    const at = '2026-12-01T06:00:00Z'
    const seen = slate('2026-12-03', [football([
      graded('d', 'Leeds', 'Hull', [tip('sm', 'Match Result', 'Leeds to win', { firstSeenAt: at, retrievedAt: '2026-12-02T06:00:00Z' })], ['won'], { kickoffUtc: '2026-12-03T15:00:00Z' }),
    ])])
    const recent = recentPicks([...slates, seen])
    const sm = recent.get('sm') ?? []
    expect(sm.map((p) => [p.date, p.home, p.pick, p.grade])).toEqual([
      ['2026-12-03', 'Leeds', 'Leeds to win', 'won'],
      ['2026-12-02', 'Fulham', 'Draw', 'void'],
      ['2026-12-01', 'Arsenal', 'Arsenal to win', 'won'],
    ])
    expect(sm[0]).toMatchObject({ id: 'd', sport: 'football', away: 'Hull', market: 'Match Result', score: '1-0', firstSeenAt: at, kickoffUtc: '2026-12-03T15:00:00Z', odds: null })
    expect(sm[1].odds).toBe(3.2)
    expect(recent.get('model')?.map((p) => p.date)).toEqual(['2026-12-01']) // the retired pick is not listed
    expect(recent.get('model')?.[0].odds).toBeNull() // never the model's own fair price
    expect(recentPicks([...slates, seen], 1).get('sm')).toHaveLength(1)
  })
  it('counts the same picks as the ledger', () => {
    const n = [...recentPicks(slates, 1000).values()].reduce((s, l) => s + l.length, 0)
    expect(n).toBe(trackRecordLedger(slates).length)
  })
})

describe('chances a source states for its picks (iteration 147)', () => {
  /** @param {import('../../scripts/lib/track-record.mjs').LedgerRow['grade']} grade @param {number} [chance] @param {string} [source] @returns {import('../../scripts/lib/track-record.mjs').LedgerRow} */
  const row = (grade, chance, source = 'sa') => ({ date: '2026-12-01', sport: 'football', league: 'L', source, market: 'Match Result', grade, odds: null, fixture: 'f', ...(chance === undefined ? {} : { chance }) })

  it('counts won and lost picks in bands, leaving out voids and picks without a chance', () => {
    const r = chanceReport([row('won', 0.49), row('lost', 0.4), row('lost', 0.29), row('won', 0.5), row('void', 0.45), row('won')])
    expect(r.overall).toMatchObject({ n: 4, won: 2, rate: 0.5, stated: 0.42, small: true })
    expect(r.bands.map((b) => [b.from, b.n, b.won])).toEqual([[20, 1, 0], [40, 2, 1], [50, 1, 1]])
    expect(r.bands[1].stated).toBe(0.445)
    expect(r.overall?.ci[0]).toBeLessThan(0.5)
    expect(chanceReport([row('won'), row('void', 0.5)])).toEqual({ overall: null, bands: [] })
  })

  it('is not small from thirty picks', () => {
    expect(chanceReport(Array.from({ length: 30 }, () => row('won', 0.6))).overall?.small).toBe(false)
  })

  it('reports one source only, and whether it states chances at all', () => {
    const rows = [row('won', 0.6), row('lost', undefined, 'sk')]
    expect(sourceReport(rows, 'sa')).toMatchObject({ overall: { n: 1 }, chances: { statesChance: true, overall: { n: 1 } } })
    expect(sourceReport(rows, 'sk')).toMatchObject({ overall: { n: 1 }, chances: { statesChance: false, overall: null, bands: [] } })
  })

  it('archives a sound chance and reads rows from before it was kept', () => {
    expect(isLedgerRow(row('won'))).toBe(true)
    expect(isLedgerRow(row('won', 0.49))).toBe(true)
    expect(isLedgerRow(row('won', 49))).toBe(false)
    expect(isLedgerRow({ ...row('won'), chance: '0.49' })).toBe(false)
  })
})
