import { describe, it, expect } from 'vitest'
import { betHighlights, expectedWins, betsInPeriod, BET_PERIODS, profitSeries, summaryBySize } from '../../shared/bet-history.mjs'
import { settleSlip, settleTracked, isValidCashOut, trackerSummary, cleanResults, gradeWithStored, selectionKey } from '../../shared/slip.mjs'
import { accumulatorHistory } from '../../scripts/lib/stats.mjs'
import { buildAccumulators } from '../../shared/accumulators.mjs'
import { tip, match, slate } from '../fixtures.mjs'

const leg = (odds, extra = {}) => ({ date: '2026-12-04', sport: 'football', matchId: `m${odds}`, market: 'Match Result', pick: 'A to win', odds, ...extra })

describe('settleSlip', () => {
  const slip = { stake: 100, legs: [leg(1.5), leg(2), leg(1.8)] }
  it('pays stake × combined odds when every leg wins', () => {
    expect(settleSlip(slip, ['won', 'won', 'won'])).toEqual({ status: 'won', returns: 540, profit: 440 })
  })
  it('counts a void leg at 1.00', () => {
    expect(settleSlip(slip, ['won', 'void', 'won'])).toEqual({ status: 'won', returns: 270, profit: 170 })
    expect(settleSlip(slip, ['void', 'void', 'void'])).toEqual({ status: 'void', returns: 100, profit: 0 })
  })
  it('loses the stake when any leg loses, even with legs pending', () => {
    expect(settleSlip(slip, ['won', 'lost', 'pending'])).toEqual({ status: 'lost', returns: 0, profit: -100 })
  })
  it('has no money figures while pending, without a stake, or with an unpriced winning leg', () => {
    expect(settleSlip(slip, ['won', 'pending', 'won'])).toEqual({ status: 'pending', returns: null, profit: null })
    expect(settleSlip({ ...slip, stake: null }, ['won', 'won', 'won'])).toEqual({ status: 'won', returns: null, profit: null })
    expect(settleSlip({ stake: 10, legs: [leg(null), leg(2)] }, ['won', 'won']).returns).toBeNull()
    expect(settleSlip(undefined, []).status).toBe('pending')
  })
  it('uses the user’s own price', () => {
    expect(settleSlip({ stake: 10, legs: [leg(1.5, { userOdds: 3 })] }, ['won']).returns).toBe(30)
  })
})

describe('trackerSummary', () => {
  it('totals settled bets, hit rate, profit and ROI; pending and voids counted apart', () => {
    const s = trackerSummary([
      { status: 'won', stake: 100, returns: 540, profit: 440 },
      { status: 'lost', stake: 50, returns: 0, profit: -50 },
      { status: 'lost', stake: 50, returns: 0, profit: -50 },
      { status: 'void', stake: 20, returns: 20, profit: 0 },
      { status: 'pending', stake: 10, returns: null, profit: null },
      { status: 'won', stake: null, returns: null, profit: null },
    ])
    expect(s).toMatchObject({ bets: 6, won: 2, lost: 2, void: 1, pending: 1, hitRate: 50, settledWithStake: 4, staked: 220, returned: 560, profit: 340, roi: 154.5 })
    expect(s.bestWin.profit).toBe(440)
  })
  it('is empty-safe', () => {
    expect(trackerSummary([])).toMatchObject({ bets: 0, hitRate: null, staked: 0, profit: 0, roi: null, bestWin: null })
  })
})

describe('accumulatorHistory', () => {
  /** @param {string} date @param {'won' | 'lost'} [settle] */
  function day(date, settle) {
    const ms = Array.from({ length: 6 }, (_, i) => match({
      id: `m${i}`, home: `H${i}`, away: `A${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('model', 'Match Result', `H${i} to win`, { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
    }))
    const s = slate(date, [{ key: 'football', name: 'Football', matches: ms }])
    s.accumulators = [...buildAccumulators(s, { sizes: [6] }), { id: 'acca-8', size: 8, status: 'insufficient', legs: [] }]
    if (settle) ms.forEach((m) => { m.result = { status: settle, score: '3-0', tipResults: [settle, settle] } })
    return s
  }
  it('lists built accumulators newest first with leg results, filtered by status', () => {
    const won = day('2026-12-02', 'won')
    const lost = day('2026-12-03', 'lost')
    const open = day('2026-12-04')
    const all = accumulatorHistory([won, lost, open, won])
    expect(all.map((a) => [a.date, a.status])).toEqual([['2026-12-04', 'pending'], ['2026-12-03', 'lost'], ['2026-12-02', 'won']])
    expect(all[2]).toMatchObject({ size: 6, won: 6, lost: 0, fairOdds: won.accumulators[0].fairOdds })
    expect(all[2].legs[0]).toMatchObject({ home: expect.any(String), result: 'won' })
    expect(accumulatorHistory([won, lost, open], { status: 'won' }).map((a) => a.date)).toEqual(['2026-12-02'])
    expect(accumulatorHistory([slate()])).toEqual([])
  })
  it('withholds the chance and fair odds of accumulators built with the retired placeholder model', () => {
    const old = day('2026-12-01', 'won')
    old.accumulators = old.accumulators.map((a) => (a.status === 'built' ? { ...a, legacy: true } : a))
    const [row] = accumulatorHistory([old])
    expect(row).toMatchObject({ legacy: true, combinedProb: null, fairOdds: null, status: 'won', won: 6 })
  })
})

describe('profitSeries', () => {
  it('runs a cumulative total over settled staked bets in the order placed', () => {
    const s = profitSeries([
      { id: 'c', name: 'C', status: 'won', profit: 25.1, placedAt: '2026-12-03' },
      { id: 'a', name: 'A', status: 'lost', profit: -10, placedAt: '2026-12-01' },
      { id: 'p', name: 'P', status: 'pending', profit: null, placedAt: '2026-12-02' },
      { id: 'n', name: 'No stake', status: 'won', profit: null, placedAt: '2026-12-02' },
      { id: 'v', name: 'V', status: 'void', profit: 0, placedAt: '2026-12-02' },
      { id: 'd', name: 'D', status: 'lost', profit: -0.2, placedAt: '2026-12-04' },
    ])
    expect(s.map((p) => [p.id, p.cumulative])).toEqual([['a', -10], ['v', -10], ['c', 15.1], ['d', 14.9]])
    expect(profitSeries([])).toEqual([])
  })
})

describe('summaryBySize', () => {
  const bet = (n, status, profit, stake = 10) => ({ legs: Array(n).fill({}), status, profit, stake, returns: profit == null ? null : stake + profit })
  it('groups singles, 2–4, 5–9 and 10+ legs, leaving out empty bands', () => {
    const rows = summaryBySize([bet(1, 'won', 8), bet(1, 'lost', -10), bet(3, 'lost', -10), bet(12, 'won', 990), bet(12, 'pending', null)])
    expect(rows.map((r) => [r.key, r.bets, r.won, r.lost, r.pending, r.profit])).toEqual([
      ['single', 2, 1, 1, 0, -2], ['2-4', 1, 0, 1, 0, -10], ['10+', 2, 1, 0, 1, 990],
    ])
    expect(rows[0].hitRate).toBe(50)
    expect(summaryBySize([])).toEqual([])
  })
})

describe('stored leg results', () => {
  const D = '2026-12-04'
  const sl = (id, result) => match({ id, home: 'A', away: 'B', result, tips: [] })
  const slip = (legs, results) => ({ legs: legs.map((l) => ({ ...l, key: selectionKey(l) })), results })
  const L = (matchId, extra = {}) => ({ date: D, sport: 'football', matchId, home: 'A', away: 'B', market: 'Match Result', pick: 'A to win', odds: 2, ...extra })
  const slates = (ms) => new Map([[D, slate(D, [{ key: 'football', name: 'Football', matches: ms }])]])

  it('cleanResults keeps final results for legs still on the slip', () => {
    const s = slip([L('x'), L('y')])
    const [kx, ky] = s.legs.map((l) => l.key)
    expect(cleanResults({ [kx]: 'won', [ky]: 'pending', gone: 'lost' }, s.legs)).toEqual({ [kx]: 'won' })
    expect(cleanResults(null, s.legs)).toEqual({})
    expect(cleanResults(['won'], s.legs)).toEqual({})
  })

  it('stores newly settled legs and reports no change once stored', () => {
    const s = slip([L('x'), L('y')], {})
    const live = slates([sl('x', { status: 'won', score: '2-0' }), sl('y', null)])
    const first = gradeWithStored(s, live)
    expect(first.grades).toEqual(['won', 'pending'])
    expect(first.results).toEqual({ [s.legs[0].key]: 'won' })
    expect(gradeWithStored({ ...s, results: first.results }, live).results).toBeNull()
  })

  it('falls back to stored results when the slate has aged out', () => {
    const s = slip([L('x'), L('y')])
    const [kx, ky] = s.legs.map((l) => l.key)
    const out = gradeWithStored({ ...s, results: { [kx]: 'won', [ky]: 'void' } }, new Map())
    expect(out.grades).toEqual(['won', 'void'])
    expect(out.results).toBeNull()
    expect(settleSlip({ ...s, stake: 10 }, out.grades)).toEqual({ status: 'won', returns: 20, profit: 10 })
  })

  it('prefers a live grade over a stored one (a corrected result wins)', () => {
    const s = slip([L('x')])
    const k = s.legs[0].key
    const out = gradeWithStored({ ...s, results: { [k]: 'won' } }, slates([sl('x', { status: 'lost', score: '0-1' })]))
    expect(out.grades).toEqual(['lost'])
    expect(out.results).toEqual({ [k]: 'lost' })
  })
})

describe('cash-out', () => {
  const s = { legs: [leg(2), leg(3)], stake: 100 }
  it('settles at the amount received, whatever the legs did', () => {
    expect(settleTracked({ ...s, cashOut: 140.456 }, ['pending', 'pending'])).toEqual({ status: 'cashed', returns: 140.46, profit: 40.46 })
    expect(settleTracked({ ...s, cashOut: 0 }, ['won', 'won'])).toEqual({ status: 'cashed', returns: 0, profit: -100 })
  })
  it('is ignored without a stake or with an invalid amount', () => {
    expect(settleTracked({ ...s, stake: null, cashOut: 50 }, ['won', 'won']).status).toBe('won')
    expect(settleTracked({ ...s, cashOut: -1 }, ['lost', 'won']).status).toBe('lost')
    expect([5, 0, 1e9].every(isValidCashOut)).toBe(true)
    expect([-1, NaN, Infinity, '5', null, 1e10].some(isValidCashOut)).toBe(false)
  })
  it('counts in money totals and the profit line, not in the hit rate', () => {
    const bets = [
      { id: 'a', status: 'won', stake: 100, returns: 300, profit: 200, placedAt: '1', legs: [1] },
      { id: 'b', status: 'cashed', stake: 100, returns: 80, profit: -20, placedAt: '2', legs: [1, 2] },
    ]
    const sum = trackerSummary(bets)
    expect(sum).toMatchObject({ cashed: 1, won: 1, lost: 0, hitRate: 100, staked: 200, returned: 380, profit: 180, roi: 90, settledWithStake: 2 })
    expect(profitSeries(bets).map((p) => p.cumulative)).toEqual([200, 180])
  })
})

describe('betsInPeriod', () => {
  const now = Date.parse('2026-12-04T12:00:00Z')
  const at = (d) => ({ placedAt: new Date(now - d * 86400000).toISOString() })
  const bets = [at(0), at(6.9), at(7.1), at(29), at(89), at(91), { placedAt: 'junk' }, { placedAt: new Date(now + 86400000).toISOString() }]
  it('keeps bets placed within the window, dropping bad and future dates', () => {
    expect(betsInPeriod(bets, 7, now)).toHaveLength(2)
    expect(betsInPeriod(bets, 30, now)).toHaveLength(4)
    expect(betsInPeriod(bets, 90, now)).toHaveLength(5)
    expect(betsInPeriod(bets, null, now)).toBe(bets)
    expect(BET_PERIODS.map((p) => p.key)).toEqual(['all', '7', '30', '90'])
  })
})

describe('expectedWins (iteration 192)', () => {
  const bet = (/** @type {string} */ status, /** @type {ReturnType<typeof leg>[]} */ legs, /** @type {string[]} */ grades, extra = {}) => ({ status, legs, grades, ...extra })
  const two = (/** @type {string} */ status, extra = {}) => bet(status, [leg(2, extra)], [status])

  it('adds up the chances the prices imply, with the range luck alone gives', () => {
    const x = expectedWins([two('won'), two('won'), two('lost'), bet('lost', [leg(4), leg(2)], ['lost', 'won'])])
    expect(x).toMatchObject({ bets: 4, won: 2, leftOut: 0 })
    expect(x.expected).toBeCloseTo(0.5 * 3 + 0.125, 10)
    // Ten even chances: P(0 or 1 win) = 11/1024 = 1.07 %, P(up to 2) = 5.5 %, so 2 to 8.
    expect(expectedWins(Array.from({ length: 10 }, () => two('lost')))).toMatchObject({ expected: 5, won: 0, range: { low: 2, high: 8 } })
  })
  it('a void selection counts at its other prices, never with one price for the whole bet', () => {
    expect(expectedWins([bet('won', [leg(2), leg(4)], ['won', 'void'])])).toMatchObject({ bets: 1, expected: 0.5 })
    expect(expectedWins([bet('won', [leg(2), leg(4)], ['won', 'void'], { totalOdds: 7 })])).toMatchObject({ bets: 0, leftOut: 1 })
    expect(expectedWins([bet('won', [leg(null), leg(4)], ['won', 'won'], { totalOdds: 8 })])).toMatchObject({ bets: 1, expected: 0.125 })
  })
  it('what is left out does not depend on how the bet ended', () => {
    const out = (/** @type {ReturnType<typeof bet>} */ b) => expect(expectedWins([b])).toEqual({ bets: 0, won: 0, expected: 0, range: null, leftOut: 1 })
    out(bet('lost', [leg(2), leg(3)], ['lost', 'pending'])) // already lost; the same bet winning would still be open
    out(bet('lost', [leg(2), leg(3)], ['lost', 'no_source']))
    for (const pick of ['Over 2.75', 'Inter -0.5, -1', 'Inter +0.25']) for (const g of ['won', 'lost']) out(bet(g, [leg(2, { pick })], [g]))
    out(bet('won', [leg(2)], ['half-won']))
    out(bet('won', [leg(null)], ['won']))
    out(two('won', { oddsKind: 'model-fair' })) // our own price: not something a bookmaker implied
    out(bet('won', [leg(2, { matchId: 'same' }), leg(3, { matchId: 'same' })], ['won', 'won'])) // linked
    expect(expectedWins([two('won', { pick: 'Over 2.5' })]).bets).toBe(1)
  })
  it('open, void and cashed-out bets are neither counted nor left out', () => {
    expect(expectedWins([bet('pending', [leg(2)], ['pending']), bet('void', [leg(2)], ['void']), bet('cashed', [leg(2)], ['won'])])).toMatchObject({ bets: 0, leftOut: 0, range: null })
  })
})

describe('betHighlights', () => {
  const b = (id, status, placedAt, profit, odds, legs = 2) => ({ id, status, placedAt, profit, summary: { combinedOdds: odds }, legs: Array(legs).fill({}) })
  it('finds the biggest win, longest odds won, best streak and the current run', () => {
    const bets = [
      b('1', 'won', '2026-11-01', 50, 3),
      b('2', 'won', '2026-11-02', 400, 5),
      b('3', 'void', '2026-11-03', 0, 2), // skipped: does not break the streak
      b('4', 'won', '2026-11-04', 20, 12),
      b('5', 'lost', '2026-11-05', -10, 40),
      b('6', 'cashed', '2026-11-06', 30, 9), // skipped
      b('7', 'lost', '2026-11-07', -10, 2),
      b('8', 'pending', '2026-11-08', null, 99),
    ]
    const h = betHighlights(bets)
    expect(h.biggestWin.id).toBe('2')
    expect(h.longestOdds.id).toBe('4') // the 40.00 and 99.00 did not win
    expect(h.bestStreak).toBe(3)
    // Iteration 168: the losses are given as the wins are.
    expect([h.biggestLoss?.status, h.worstStreak]).toEqual(['lost', 2])
    expect(h.biggestLoss?.profit).toBe(Math.min(...bets.filter((x) => x.status === 'lost' && x.profit != null).map((x) => x.profit)))
    expect(h.current).toEqual({ status: 'lost', length: 2 })
  })
  it('has no run until a bet has won or lost', () => {
    expect(betHighlights([b('1', 'pending', 'x', null, 3), b('2', 'void', 'y', 0, 2)])).toEqual({ biggestWin: null, biggestLoss: null, longestOdds: null, bestStreak: 0, worstStreak: 0, current: null })
    expect(betHighlights([b('1', 'lost', 'x', -5, 3)])).toMatchObject({ biggestWin: null, biggestLoss: { id: '1' }, bestStreak: 0, worstStreak: 1, current: { status: 'lost', length: 1 } })
  })
})
