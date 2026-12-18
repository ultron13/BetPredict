// Grading handicap, draw-no-bet and double-chance tips in the track record (user request
// 2026-12-18, after bettingexpert's tipsters added those markets): `gradeTip` settles them from
// the final score, quarter lines in halves; the ledger, the backtest and the statistics read
// the half grades.
import { describe, it, expect } from 'vitest'
import { gradeTip, settleTip, marketGroup } from '../../shared/predictions.mjs'
import { gradeTips, settleMatch } from '../../scripts/lib/settlement.mjs'
import { trackRecordLedger, backtestReport } from '../../scripts/lib/track-record.mjs'
import { computeStats } from '../../scripts/lib/stats.mjs'
import { gradeAccumulator } from '../../shared/accumulators.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const g = (market, pick, hg, ag, home = 'Arsenal', away = 'Chelsea') => gradeTip({ market, pick }, hg, ag, home, away)

describe('gradeTip', () => {
  it('grades Asian handicaps on whole, half and quarter lines, for either side', () => {
    expect(g('Asian Handicap', 'Arsenal -1', 2, 0)).toBe('won')
    expect(g('Asian Handicap', 'Arsenal -1', 1, 0)).toBe('void') // push
    expect(g('Asian Handicap', 'Arsenal -1.5', 1, 0)).toBe('lost')
    expect(g('Asian Handicap', 'Arsenal -0.75', 1, 0)).toBe('half-won') // -0.5 wins, -1 pushes
    expect(g('Asian Handicap', 'Arsenal -1.75', 2, 0)).toBe('half-won')
    expect(g('Asian Handicap', 'Arsenal -0.25', 0, 0)).toBe('half-lost') // 0 pushes, -0.5 loses
    expect(g('Asian Handicap', 'Chelsea +0.25', 0, 0)).toBe('half-won')
    expect(g('Asian Handicap', 'Chelsea +0.5', 1, 0)).toBe('lost')
    expect(g('Asian Handicap', 'Arsenal -0.5, -1', 1, 0)).toBe('half-won') // split notation = -0.75
  })

  it('grades other sports\' spreads, beyond football\'s lines', () => {
    expect(g('Asian Handicap', 'Jelenia Gora +35.50', 60, 90, 'Jelenia Gora', 'Legia')).toBe('won')
    expect(g('Asian Handicap', 'Kansas City Chiefs -3.50', 20, 22, 'Denver Broncos', 'Kansas City Chiefs')).toBe('lost')
    expect(g('Asian Handicap', 'Kansas City Chiefs +3.50', 24, 21, 'Denver Broncos', 'Kansas City Chiefs')).toBe('won')
  })

  it('matches team names loosely and voids what it cannot read', () => {
    expect(g('Asian Handicap', 'Arsenal FC -1', 2, 0)).toBe('won')
    expect(g('Asian Handicap', 'Spurs -1', 2, 0)).toBe('void')
    expect(g('Asian Handicap', 'Arsenal -0.3', 2, 0)).toBe('void')
    expect(g('Asian Handicap', 'Arsenal', 2, 0)).toBe('void')
  })

  it('grades European handicaps as three-way: a draw after the handicap loses', () => {
    expect(g('European Handicap', 'Chelsea (+2)', 2, 1)).toBe('won')
    expect(g('European Handicap', 'Chelsea (+2)', 2, 0)).toBe('lost') // 2-2 after the handicap
    expect(g('European Handicap', 'Arsenal (-1)', 3, 1)).toBe('won')
    expect(g('European Handicap', 'Arsenal (-1)', 2, 1)).toBe('lost')
    expect(g('European Handicap', 'Arsenal (-1.5)', 3, 1)).toBe('void') // not a European line
  })

  it('grades draw no bet: a draw is void', () => {
    expect(g('Draw No Bet', 'Arsenal', 2, 1)).toBe('won')
    expect(g('Draw No Bet', 'Arsenal', 1, 1)).toBe('void')
    expect(g('Draw No Bet', 'Chelsea', 2, 1)).toBe('lost')
    expect(g('Draw No Bet', 'Arsenal draw no bet', 2, 1)).toBe('won')
  })

  it('grades double chance written as names or codes', () => {
    expect(g('Double Chance', 'Arsenal or Draw', 1, 1)).toBe('won')
    expect(g('Double Chance', 'Arsenal or draw', 0, 1)).toBe('lost')
    expect(g('Double Chance', 'Draw/Chelsea', 0, 1)).toBe('won')
    expect(g('Double Chance', 'Arsenal or Chelsea', 1, 1)).toBe('lost')
    expect(g('Double Chance', 'X2', 2, 1)).toBe('lost')
    expect(g('Double Chance', '1X', 2, 1)).toBe('won')
    expect(g('Double Chance', 'Arsenal or Spurs', 2, 1)).toBe('void')
  })

  it('grades quarter-line totals in halves and leaves every other market to settleTip', () => {
    expect(g('Total Goals', 'Over 4.75', 5, 0)).toBe('half-won')
    expect(g('Total Goals', 'Under 4.75', 5, 0)).toBe('half-lost')
    expect(g('Total Goals', 'Over 2.5', 2, 1)).toBe('won')
    for (const [market, pick] of [['Match Result', 'Arsenal to win'], ['Both Teams To Score', 'Yes'], ['Correct Score', '1-0'], ['Total Points', 'Under 48']]) {
      expect(g(market, pick, 1, 0)).toBe(settleTip({ market, pick }, 1, 0, 'Arsenal', 'Chelsea'))
    }
    expect(g('Other', 'Saka anytime scorer', 1, 0)).toBe('void')
    expect(gradeTip(null, 1, 0, 'Arsenal', 'Chelsea')).toBe('void')
    expect(g('Asian Handicap', 'Arsenal -1', null, 0)).toBe('void')
  })

  it('counts handicaps under their own market in the statistics', () => {
    expect(marketGroup({ market: 'Asian Handicap', pick: 'Arsenal -1' }, 'Arsenal', 'Chelsea')).toBe('Asian Handicap')
    expect(marketGroup({ market: 'European Handicap', pick: 'Arsenal (-1)' }, 'Arsenal', 'Chelsea')).toBe('European Handicap')
  })
})

const football = (matches) => ({ key: 'football', name: 'Football', icon: '⚽', count: matches.length, matches })

describe('settlement, track record and statistics', () => {
  const tips = [
    tip('bet', 'Asian Handicap', 'Arsenal -0.75', { odds: 2, oddsKind: 'quoted' }),
    tip('bet', 'Draw No Bet', 'Chelsea', { odds: 3, oddsKind: 'quoted' }),
    tip('bet', 'Double Chance', 'Arsenal or Draw', { odds: 1.25, oddsKind: 'quoted' }),
    tip('bet', 'Asian Handicap', 'Chelsea +0.25', { odds: 1.9, oddsKind: 'quoted' }),
  ]

  it('stores the half grades in the ledger of a settled match', () => {
    const m = match({ tips })
    expect(gradeTips(m, 1, 0)).toEqual(['half-won', 'lost', 'won', 'lost'])
    settleMatch(m, { hg: 1, ag: 0 })
    expect(m.result.tipResults).toEqual(['half-won', 'lost', 'won', 'lost'])
  })

  it('prices half wins and losses exactly in the backtest and counts them by side in the hit rate', () => {
    const m = match({ tips, result: { status: 'won', score: '0-0', tip: tips[0], tipResults: ['lost', 'void', 'won', 'half-won'] } })
    const m2 = match({ id: 'b-vs-c', home: 'Leeds', away: 'Hull', tips: [tip('bet', 'Asian Handicap', 'Leeds -0.25', { odds: 2, oddsKind: 'quoted' })],
      result: { status: 'lost', score: '0-0', tip: null, tipResults: ['half-lost'] } })
    const rows = trackRecordLedger([slate('2026-12-01', [football([m, m2])])])
    expect(rows.map((r) => r.grade)).toEqual(['lost', 'void', 'won', 'half-won', 'half-lost'])
    const { overall, byMarket } = backtestReport(rows)
    // −1 + 0.25 + (1.9 − 1) / 2 − 0.5 over 4 staked
    expect(overall).toMatchObject({ won: 2, lost: 2, void: 1, staked: 4, profit: -0.8 })
    expect(byMarket.find((r) => r.key === 'Asian Handicap')).toMatchObject({ won: 1, lost: 2, staked: 3 })
  })

  it('counts half grades as won or lost in the prediction statistics', () => {
    const m = match({ tips, result: { status: 'won', score: '1-0', tip: tips[0], tipResults: ['half-won', 'lost', 'won', 'half-lost'] } })
    const stats = computeStats([slate('2026-12-01', [football([m])])], new Date('2026-12-02T12:00:00Z'))
    expect(stats.predictions.bySource.bet).toMatchObject({ won: 2, lost: 2 })
    expect(stats.predictions.byMarket['Asian Handicap']).toMatchObject({ won: 1, lost: 1 })
  })

  it('grades a ticket leg on a quarter line whole, from the score, as before', () => {
    const t = tip('sm', 'Total Goals', 'Over 4.75')
    const m = match({ tips: [t], result: { status: 'won', score: '5-0', tip: t, tipResults: ['half-won'] } })
    const s = slate('2026-12-01', [football([m])])
    const leg = { sport: 'football', matchId: m.id, market: 'Total Goals', pick: 'Over 4.75' }
    expect(gradeAccumulator({ legs: [leg] }, s).legResults).toEqual(['won'])
  })
})
