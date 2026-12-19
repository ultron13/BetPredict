import { describe, it, expect } from 'vitest'
import { lookup, gradeTips, settleMatch, settleSlate, pickHeadline } from '../../scripts/lib/settlement.mjs'
import { computeStats, summariseSlate, withAcc, withinDays } from '../../scripts/lib/stats.mjs'
import { wilson, SMALL_SAMPLE } from '../../shared/metrics.mjs'
import { tip, match, slate, clone } from '../fixtures.mjs'

const NOW = '2026-12-02T08:00:00.000Z'

describe('lookup', () => {
  const results = new Map([['arsenal|chelsea', { hg: 2, ag: 1 }]])
  it('finds scores in either orientation', () => {
    expect(lookup(results, 'Arsenal', 'Chelsea')).toEqual({ hg: 2, ag: 1 })
    expect(lookup(results, 'Chelsea', 'Arsenal')).toEqual({ hg: 1, ag: 2 })
    expect(lookup(results, 'Spurs', 'Chelsea')).toBeNull()
  })
  // Live 2026-12-13: "Brest v Troyes" stayed pending because football-data.org and Statarea
  // both listed the game (as Stade Brestois 29 v ESTAC Troyes), and two hits were refused.
  it('takes a score that every source naming the fixture agrees on, and none when they differ', () => {
    const date = '2026-12-12'
    const fd = { home: 'Stade Brestois 29', away: 'ESTAC Troyes', hg: 0, ag: 1, date, source: 'football-data.org' }
    const sa = { home: 'Stade Brestois 29', away: 'Estac Troyes', hg: 0, ag: 1, date, source: 'Statarea' }
    expect(lookup(new Map(), 'Brest', 'Troyes', { list: [fd, sa], date })).toEqual({ hg: 0, ag: 1, source: 'football-data.org' })
    expect(lookup(new Map(), 'Troyes', 'Brest', { list: [fd, sa], date })).toEqual({ hg: 1, ag: 0, source: 'football-data.org' })
    expect(lookup(new Map(), 'Brest', 'Troyes', { list: [fd, { ...sa, hg: 1, ag: 1 }], date })).toBeNull()
    // Two hits from one source are two games matching a loose name: still ambiguous.
    expect(lookup(new Map(), 'Brest', 'Troyes', { list: [fd, { ...fd, away: 'Troyes AC' }], date })).toBeNull()
  })
})

describe('settleMatch', () => {
  it('grades the headline and every tip of a pending match', () => {
    const m = match({ tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('sm', 'Total Goals', 'Over 2.5'), tip('model', 'Match Result', 'Chelsea to win', { confidence: 3, modelVersion: undefined })] })
    expect(settleMatch(m, { hg: 2, ag: 0 }, NOW)).toBe(true)
    expect(m.result).toEqual({
      status: 'won',
      score: '2-0',
      tip: { source: 'sm', market: 'Match Result', pick: 'Arsenal to win' },
      tipResults: ['won', 'lost', null], // the retired placeholder model tip is not graded
      settledAt: NOW,
    })
    const fitted = match({ tips: [tip('model', 'Match Result', 'Chelsea to win', { modelVersion: 'dc-1' })] })
    settleMatch(fitted, { hg: 2, ag: 0 }, NOW)
    expect(fitted.result.tipResults).toEqual(['lost']) // a fitted model is graded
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
  // Each id its own fixture: one slate listing the same teams twice is one match (identity.mjs).
  const settled = (id, status, extra = {}) => match({
    id,
    away: `Chelsea ${id}`,
    result: { status, score: '1-0', tip: { source: 'sm', market: 'Match Result', pick: 'Arsenal to win' }, ...extra },
  })

  it('summarises a slate for the dates index', () => {
    const s = slate('2026-12-01', [{ key: 'football', matches: [settled('a', 'won'), settled('b', 'lost'), settled('c', 'void'), match({ id: 'd' }), match({ id: 'e', tips: [] })] }])
    // FRESH: a match with no tip can never settle, so it is untipped, not pending
    expect(summariseSlate(s)).toEqual({ date: '2026-12-01', total: 5, settled: 2, won: 1, lost: 1, void: 1, pending: 1, postponed: 0, untipped: 1, noSource: 0 })
  })

  it('computes match-level and prediction-level accuracy without double counting', () => {
    const dup = settled('a', 'won', { tipResults: ['won', 'won', 'lost'] })
    dup.tips = [tip('sm', 'Match Result', 'Arsenal to win'), tip('sm', 'Match Result', 'Arsenal to win'), tip('model', 'Total Goals', 'Over 2.5')]
    const s1 = slate('2026-12-01', [
      { key: 'football', matches: [dup, dup, settled('b', 'lost', { tipResults: ['lost', 'void'] }), match({ id: 'p', away: 'Chelsea p' })] },
      { key: 'tennis', matches: [match({ id: 't', result: { status: 'won', score: '2-0' } })] },
    ])
    const s2 = slate('2026-11-30', [{ key: 'football', matches: [{ ...settled('x', 'void'), home: 'Leeds', away: 'Everton' }, match({ id: 'y', home: 'Fulham', away: 'Brentford', result: { status: 'odd' } })] }])
    const st = computeStats([s1, s2], new Date(NOW))

    expect(st.totalMatches).toBe(6) // duplicate "a" counted once
    expect(st.pending).toBe(1)
    expect(st.overall).toMatchObject({ won: 2, lost: 1, void: 1, settled: 3, accuracy: 66.7 })
    expect(st.bySource.sm).toMatchObject({ won: 1, lost: 1, void: 1 })
    expect(st.bySource.unknown).toMatchObject({ won: 1 })
    expect(st.byMarket.Unknown.won).toBe(1)
    expect(st.bySport.tennis.accuracy).toBe(100)
    // prediction level: duplicate identical sm tip counted once → sm won 1; model: lost (a) + lost, void (b)
    expect(st.predictions.overall).toMatchObject({ won: 1, lost: 2, void: 1, settled: 3, accuracy: 33.3 })
    expect(st.predictions.bySource.model).toMatchObject({ lost: 2, void: 1 })
    expect(st.daily.map((d) => d.date)).toEqual(['2026-11-30', '2026-12-01'])
    expect(st.daily[1]).toMatchObject({ won: 2, lost: 1, pending: 1 })
    expect(st.untipped).toBe(0)
    expect(st.updatedAt).toBe(NOW)
    expect(st.windowDays).toBe(31)
  })

  it('ALG-CI-07: every rate carries n, the unrounded rate, a 95 % Wilson interval and a small-sample flag', () => {
    const s1 = slate('2026-12-01', [
      { key: 'football', matches: [settled('a', 'won', { tipResults: ['won'] }), settled('b', 'lost', { tipResults: ['lost'] }), settled('c', 'void'), match({ id: 'p', away: 'Chelsea p' })] },
    ])
    const st = computeStats([s1], new Date(NOW))
    const rates = [
      st.overall, ...Object.values(st.bySource), ...Object.values(st.bySport), ...Object.values(st.byMarket),
      st.predictions.overall, ...Object.values(st.predictions.bySource), ...Object.values(st.predictions.byMarket),
      ...Object.values(st.predictions.bySport), ...st.daily,
    ]
    expect(rates.length).toBeGreaterThan(5)
    for (const r of rates) {
      expect(r.n).toBe(r.won + r.lost) // voids and pending never enter n
      expect(r.small).toBe(r.n < SMALL_SAMPLE)
      if (r.n) {
        expect(r.rate).toBe(r.won / r.n)
        expect(r.ci).toEqual(wilson(r.won, r.n))
        expect(r.ci[0]).toBeLessThanOrEqual(r.rate)
        expect(r.ci[1]).toBeGreaterThanOrEqual(r.rate)
      } else {
        expect(r).toMatchObject({ rate: null, ci: null })
      }
    }
    expect(st.overall).toMatchObject({ won: 1, lost: 1, void: 1, n: 2, small: true })
  })

  it('30 of 50 is reported with the interval that shows it is consistent with a coin flip', () => {
    const r = withAcc({ won: 30, lost: 20, void: 4 })
    expect(r).toMatchObject({ n: 50, settled: 50, accuracy: 60, rate: 0.6, small: false })
    expect(r.ci[0]).toBeCloseTo(0.4618, 4)
    expect(r.ci[1]).toBeCloseTo(0.7239, 4)
    expect(r.ci[0]).toBeLessThan(0.5)
  })

  it('accumulator records carry intervals at accumulator and leg level', () => {
    const a = withAcc({ won: 0, lost: 3, void: 0 })
    expect(a.ci[0]).toBe(0)
    expect(a.ci[1]).toBeGreaterThan(0.5) // 0 of 3 rules out very little
  })

  it('reports null accuracy when nothing is graded', () => {
    expect(withAcc({ won: 0, lost: 0, void: 2 })).toMatchObject({ settled: 0, accuracy: null, n: 0, rate: null, ci: null, small: true })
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
  it('says on how many days of the window a pick was graded (live 2026-12-15: 5 of 31)', () => {
    const won = (d) => ({ slateDate: d, sports: [{ key: 'football', matches: [{ id: `a${d}`, home: `A${d}`, away: `B${d}`, tips: [{ source: 'sa', market: 'Match Result', pick: `A${d} to win` }], result: { status: 'won', score: '1-0', tipResults: ['won'] } }] }] })
    const st = computeStats([won('2026-12-04'), won('2026-12-03'), at('2026-12-05')])
    expect(st).toMatchObject({ windowDays: 31, settledDays: 2 })
    expect(computeStats(slates).settledDays).toBe(0)
  })
})

describe('TRK-01 hit rate for 7, 14 and 31 days against a hand count', () => {
  // Five days of settled headline picks. Hand count (won / lost / void / pending):
  //   12-04: W W L V P    12-01: W L L    11-25: W W W V    11-20: L P    11-08: W L
  // 7 days (11-28 … 12-04):  won 3, lost 3, void 1, pending 1 → 3 / 6 = 50 %
  // 14 days (11-21 … 12-04): + 11-25 → won 6, lost 3, void 2, pending 1 → 6 / 9 = 66.7 %
  // 31 days (all):            + 11-20, 11-08 → won 7, lost 5, void 2, pending 2 → 7 / 12 = 58.3 %
  // A pending match has a tip to grade; one without any is `untipped`, never pending.
  const m = (id, status) => ({ id, home: `H${id}`, away: `A${id}`, tips: status === 'P' ? [{ source: 'sm', market: 'Match Result', pick: `H${id} to win` }] : [], ...(status === 'P' ? {} : { result: { status: { W: 'won', L: 'lost', V: 'void' }[status], score: '1-0', tip: { source: 'sm', market: 'Match Result', pick: 'x' } } }) })
  const day = (slateDate, codes) => ({ slateDate, sports: [{ key: 'football', matches: codes.split(' ').map((c, i) => m(`${slateDate}-${i}`, c)) }] })
  const slates = [day('2026-12-04', 'W W L V P'), day('2026-12-01', 'W L L'), day('2026-11-25', 'W W W V'), day('2026-11-20', 'L P'), day('2026-11-08', 'W L')]
  it.each([
    [7, { won: 3, lost: 3, void: 1, settled: 6, accuracy: 50 }, 1],
    [14, { won: 6, lost: 3, void: 2, settled: 9, accuracy: 66.7 }, 1],
    [31, { won: 7, lost: 5, void: 2, settled: 12, accuracy: 58.3 }, 2],
  ])('%i days', (days, overall, pending) => {
    const st = computeStats(slates, new Date('2026-12-05T00:00:00Z'), { days })
    expect(st.overall).toMatchObject({ ...overall, small: true })
    // Voids and pending are not in the rate; they are reported separately.
    expect(st.pending).toBe(pending)
    expect(st.overall.won / (st.overall.won + st.overall.lost)).toBeCloseTo(overall.accuracy / 100, 3)
  })
})

describe('proper scores of frozen forecasts (A2 slice 3b)', () => {
  const T0 = '2026-12-01T06:00:00.000Z'
  const KO = '2026-12-01T15:00:00.000Z'
  const fm = (id, score, market, model, extra = {}) => match({
    id,
    away: `Chelsea ${id}`,
    result: { status: 'won', score, tip: { source: 'model', market: 'Match Result', pick: 'x' } },
    forecasts: {
      ...(market ? { market: { probs: market, createdAt: T0, snapshotAt: T0, commenceAt: KO, ...extra.market } } : {}),
      ...(model ? { model: { probs: model, createdAt: extra.modelAt ?? T0 } } : {}),
    },
  })
  const U = [1 / 3, 1 / 3, 1 / 3]
  const build = () => slate('2026-12-01', [
    { key: 'football', matches: [
      fm('m1', '2-0', [0.5, 0.3, 0.2], [0.4, 0.3, 0.3]),
      fm('m2', '1-1', [0.5, 0.3, 0.2], U),
      // In-play: the snapshot was taken at kickoff. Excluded for both forecasters.
      fm('m3', '0-1', [0.1, 0.1, 0.8], [0.3, 0.3, 0.4], { market: { snapshotAt: KO }, modelAt: '2026-12-01T16:00:00.000Z' }),
      fm('m4', 'abandoned', [0.5, 0.3, 0.2], U), // no usable score
      match({ id: 'm5', away: 'Chelsea m5', forecasts: { market: { probs: [0.5, 0.3, 0.2], createdAt: T0 } } }), // pending
    ] },
    { key: 'basketball', matches: [
      // A tie cannot be scored against a two-way vector; a win can. No start time: kept, counted as unverified.
      match({ id: 'b1', sport: 'basketball', result: { status: 'won', score: '100-100' }, forecasts: { market: { probs: [0.6, 0.4], createdAt: T0 } } }),
      match({ id: 'b2', sport: 'basketball', result: { status: 'won', score: '90-101' }, forecasts: { market: { probs: [0.6, 0.4], createdAt: T0 } } }),
    ] },
  ])

  it('averages log loss, RPS and Brier per forecaster over scorable matches', () => {
    /** @type {{ scores: Record<string, any> }} */
    const { scores } = computeStats([build()], new Date(NOW))
    // market: m1 (home), m2 (draw), b2 (away, two-way)
    expect(scores.market.n).toBe(3)
    expect(scores.market.logLoss).toBeCloseTo((-Math.log(0.5) - Math.log(0.3) - Math.log(0.4)) / 3, 12)
    expect(scores.market.rps).toBeCloseTo((0.145 + 0.145 + 0.36) / 3, 12)
    expect(scores.market.brier).toBeCloseTo((0.38 + 0.78 + 0.72) / 3, 12)
    // model: m1, m2
    expect(scores.model.n).toBe(2)
    expect(scores.model.logLoss).toBeCloseTo((-Math.log(0.4) + Math.log(3)) / 2, 12)
    expect(scores.model.rps).toBeCloseTo((0.225 + 1 / 9) / 2, 12)
    expect(scores.model.brier).toBeCloseTo((0.54 + 2 / 3) / 2, 12)
  })

  it('compares the model with the market only on matches both forecast, with skill and Diebold–Mariano', () => {
    /** @type {{ scores: Record<string, any> }} */
    const { scores } = computeStats([build()], new Date(NOW))
    const p = scores.paired
    expect(p.n).toBe(2)
    expect(p.market.logLoss).toBeCloseTo((-Math.log(0.5) - Math.log(0.3)) / 2, 12)
    expect(p.model.logLoss).toBeCloseTo((-Math.log(0.4) + Math.log(3)) / 2, 12)
    expect(p.skill.logLoss).toBeCloseTo(1 - p.model.logLoss / p.market.logLoss, 12)
    expect(p.skill.logLoss).toBeLessThan(0) // the model was worse here
    expect(p.dm).toMatchObject({ n: 2, stat: expect.any(Number), p: expect.any(Number) })
  })

  it('reports what it left out and why', () => {
    /** @type {{ scores: Record<string, any> }} */
    const { scores } = computeStats([build()], new Date(NOW))
    expect(scores.excluded).toEqual({ inPlay: 2, unscorable: 3, unverifiedTiming: 1 })
    // unscorable: m4 (both forecasters, no score) and b1 (tie in a two-way market);
    // unverified: b2 was scored but its odds carry no start time
  })

  it('a stored vector that is not a distribution is counted as unscorable, never scored', () => {
    const s = slate('2026-12-01', [{ key: 'football', matches: [fm('bad', '1-0', [0.9, 0.9, 0.9], null)] }])
    /** @type {{ scores: Record<string, any> }} */
    const { scores } = computeStats([s], new Date(NOW))
    expect(scores.market.n).toBe(0)
    expect(scores.excluded.unscorable).toBe(1)
  })

  it('is empty, not zero, without settled forecasts', () => {
    /** @type {{ scores: Record<string, any> }} */
    const { scores } = computeStats([slate()], new Date(NOW))
    expect(scores.market).toEqual({ n: 0, logLoss: null, rps: null, brier: null })
    expect(scores.paired).toBeNull()
  })

  it('a certain forecast that misses gets a large finite log loss, not Infinity', () => {
    const s = slate('2026-12-01', [{ key: 'football', matches: [fm('z', '0-1', [1, 0, 0], null)] }])
    /** @type {{ scores: Record<string, any> }} */
    const { scores } = computeStats([s], new Date(NOW))
    expect(Number.isFinite(scores.market.logLoss)).toBe(true)
    expect(scores.market.logLoss).toBeGreaterThan(30)
  })
})

// Live 2026-12-13: Performance showed "Pending 1,496 of 1,856 matches" over 31 days. The
// window counted every unsettled match, about 1,000 of them with no tip to grade, while each
// day's summary (summariseSlate) already kept those apart as `untipped`.
describe('computeStats counts untipped matches apart from pending', () => {
  it('pending = unsettled with a gradable tip; untipped = unsettled with none, per day and overall', () => {
    const tipped = (id) => match({ id, home: `T${id}`, away: `U${id}`, tips: [tip('sm', 'Match Result', `T${id} to win`)] })
    const bare = (id) => match({ id, home: `B${id}`, away: `C${id}`, tips: [] })
    const s = slate('2026-12-04', [{ key: 'football', matches: [tipped('1'), tipped('2'), bare('3'), bare('4'), bare('5')] }])
    const st = computeStats([s], new Date('2026-12-04T12:00:00Z'))
    expect(st.totalMatches).toBe(5)
    expect(st.pending).toBe(2)
    expect(st.untipped).toBe(3)
    expect(st.daily[0]).toMatchObject({ pending: 2, untipped: 3 })
    expect(summariseSlate(s)).toMatchObject({ pending: 2, untipped: 3 })
  })
})

// 2026-12-13: the "Hit rate by market" table had 17 rows, one per wording ("Over 2.5 goals",
// "Both sides to score", "Gent to score", "St. Truiden to score", …).
describe('statistics group tips by the app\'s markets', () => {
  it('counts question tips, team tips and side markets under one name each', () => {
    const m = match({
      id: 'g', home: 'Gent', away: 'St. Truiden', hasExpert: true,
      tips: [
        tip('sk', 'Over 2.5 goals', 'Yes'), tip('sk', 'Both sides to score', 'No'), tip('sk', 'Gent to score', 'Yes'),
        tip('sk', 'St. Truiden to score', 'No'), tip('sk', 'Over 10.5 corners', 'No'), tip('sk', 'Over 4.5 cards', 'Yes'),
        tip('sk', 'First-half winners', 'Gent'), tip('sk', 'First to score', 'Gent'),
      ],
      result: { status: 'won', score: '3-0', tip: { source: 'sk', market: 'Gent to score', pick: 'Yes' }, tipResults: ['won', 'won', 'won', 'won', 'void', 'void', 'lost', 'won'] },
    })
    const st = computeStats([slate('2026-12-12', [{ key: 'football', matches: [m] }])], new Date('2026-12-13T00:00:00Z'))
    expect(Object.keys(st.predictions.byMarket).sort()).toEqual(['Both Teams To Score', 'Cards', 'Corners', 'First Goal', 'Other', 'Team To Score', 'Total Goals'])
    expect(st.predictions.byMarket['Team To Score']).toMatchObject({ won: 2 })
    expect(Object.keys(st.byMarket)).toEqual(['Team To Score'])
  })
})

// 2026-12-13: the 11 Dec slate (built before other days' games were taken off it) listed games
// settled on the 10 Dec slate and games kicking off on the 13th; their tickets stayed pending.
describe('settleFixtureTwins', async () => {
  const { settleFixtureTwins } = await import('../../scripts/lib/settlement.mjs')
  const fx = (id, home, away, extra = {}) => match({ id, home, away, hasExpert: true, tips: [tip('sk', 'Match Result', `${home} to win`), tip('sk', 'Total Goals', 'Over 2.5')], probs: null, ...extra })
  const day = (date, matches, key = 'football') => slate(date, [{ key, name: key, matches }])

  it('settles an unsettled copy from the settled one on another slate, and only that', () => {
    const played = fx('jag-v-cp', 'Jagiellonia Bialystok', 'Crystal Palace', { result: { status: 'lost', score: '2-2', tipResults: ['lost', 'won'], source: 'football-data.org' } })
    const copy = fx('jagielloniabialystok-vs-crystalpalace', 'Jagiellonia Bialystok', 'Crystal Palace')
    const other = fx('lazio-vs-roma', 'Lazio', 'Roma', { kickoffUtc: '2026-12-13T11:30:00.000Z' })
    const s10 = day('2026-12-10', [played])
    const s11 = day('2026-12-11', [copy, other])
    const changed = settleFixtureTwins([s10, s11], '2026-12-13T09:00:00Z')
    expect(changed).toEqual([s11])
    expect(copy.result).toMatchObject({ score: '2-2', status: 'lost', tipResults: ['lost', 'won'], source: 'football-data.org', twinOf: '2026-12-10', settledAt: '2026-12-13T09:00:00Z' })
    expect(other.result).toBeUndefined()
    expect(played.result.twinOf).toBeUndefined()
    // a second run changes nothing
    expect(settleFixtureTwins([s10, s11])).toEqual([])
  })

  it('takes a later day\'s result for a game listed early, by kick-off date', () => {
    const early = fx('lazio-vs-roma', 'Lazio', 'Roma', { kickoffUtc: '2026-12-13T11:30:00.000Z' })
    const onDay = fx('lazio-vs-roma', 'Lazio', 'Roma', { kickoffUtc: '2026-12-13T11:30:00.000Z', result: { status: 'won', score: '1-0', tipResults: ['won', 'lost'] } })
    settleFixtureTwins([day('2026-12-11', [early]), day('2026-12-13', [onDay])])
    expect(early.result).toMatchObject({ score: '1-0', status: 'won', twinOf: '2026-12-13' })
  })

  it('leaves reversed fixtures, other kick-off dates, far-apart undated copies and other sports alone', () => {
    const settled = (id, h, a, extra = {}) => fx(id, h, a, { ...extra, result: { status: 'won', score: '1-0', tipResults: ['won', 'lost'] } })
    const rev = fx('roma-vs-lazio', 'Roma', 'Lazio')
    const otherDate = fx('a-v-b', 'Arsenal', 'Burnley', { kickoffUtc: '2026-12-20T15:00:00.000Z' })
    const far = fx('c-v-d', 'Celtic', 'Dundee')
    const hoops = fx('k-v-c', 'Knicks', 'Celtics')
    const slates = [
      day('2026-12-01', [settled('c-v-d', 'Celtic', 'Dundee')]),
      day('2026-12-10', [settled('lazio-vs-roma', 'Lazio', 'Roma'), settled('a-v-b', 'Arsenal', 'Burnley', { kickoffUtc: '2026-12-10T15:00:00.000Z' })]),
      day('2026-12-11', [rev, otherDate, far]),
      day('2026-12-10', [settled('k-v-c', 'Knicks', 'Celtics')], 'basketball'),
      { ...day('2026-12-11', [hoops], 'basketball'), slateDate: '2026-12-11' },
    ]
    expect(settleFixtureTwins(slates)).toEqual([])
    for (const m of [rev, otherDate, far, hoops]) expect(m.result).toBeUndefined()
  })
})

describe('settleFixtureTwins by team names, not exact keys', async () => {
  const { settleFixtureTwins } = await import('../../scripts/lib/settlement.mjs')
  const fx = (id, home, away, extra = {}) => match({ id, home, away, hasExpert: true, tips: [tip('sk', 'Match Result', `${home} to win`)], probs: null, ...extra })
  const day = (date, matches) => slate(date, [{ key: 'football', name: 'Football', matches }])
  it('joins "Leeds United" to "Leeds" on the same kick-off date (2026-12-13)', () => {
    const early = fx('liverpool-vs-leedsunited', 'Liverpool', 'Leeds United', { kickoffUtc: '2026-12-12T15:00:00.000Z' })
    const onDay = fx('liverpool-vs-leeds', 'Liverpool', 'Leeds', { kickoffUtc: '2026-12-12T15:00:00.000Z', result: { status: 'lost', score: '0-0', tipResults: ['lost'] } })
    settleFixtureTwins([day('2026-12-10', [early]), day('2026-12-12', [onDay])])
    expect(early.result).toMatchObject({ score: '0-0', status: 'lost', twinOf: '2026-12-12' })
  })
  it('skips when the copies disagree on the score, or kick-off times differ', () => {
    const m1 = fx('a', 'Lazio', 'Roma')
    const t1 = fx('b', 'Lazio', 'Roma', { result: { status: 'won', score: '1-0', tipResults: ['won'] } })
    const t2 = fx('c', 'Lazio', 'Roma', { result: { status: 'lost', score: '0-1', tipResults: ['lost'] } })
    settleFixtureTwins([day('2026-12-11', [m1]), day('2026-12-10', [t1]), day('2026-12-12', [t2])])
    expect(m1.result).toBeUndefined()
    const m2 = fx('d', 'Arsenal', 'Burnley', { kickoffUtc: '2026-12-12T12:30:00.000Z' })
    const t3 = fx('e', 'Arsenal', 'Burnley', { kickoffUtc: '2026-12-12T20:00:00.000Z', result: { status: 'won', score: '1-0', tipResults: ['won'] } })
    settleFixtureTwins([day('2026-12-11', [m2]), day('2026-12-12', [t3])])
    expect(m2.result).toBeUndefined()
  })
})
