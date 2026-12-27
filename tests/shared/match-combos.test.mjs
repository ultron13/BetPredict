// Iteration 157: same-match combos from the season's results.
import { describe, it, expect } from 'vitest'
import { seasonRates, bestCombo, comboMenu, buildCombos, MIN_GAMES } from '../../shared/match-combos.mjs'
import { settleScore, scoreMatrix, jointProb } from '../../shared/models/score-matrix.mjs'
import { settleTip } from '../../shared/predictions.mjs'
import { gradeAccumulator } from '../../shared/accumulators.mjs'
import { slate, match } from '../fixtures.mjs'

const D = '2026-12-27'
const NOW = new Date(`${D}T06:00:00Z`)
/** Team 1 always wins 3-0; teams 2 to 5 draw 1-1 among themselves. */
const season = () => {
  const out = []
  for (let r = 0; r < 3; r++) {
    for (const o of [2, 3, 4, 5]) out.push(r % 2 ? { home: o, away: 1, hg: 0, ag: 3 } : { home: 1, away: o, hg: 3, ag: 0 })
    for (const [a, b] of [[2, 3], [4, 5], [2, 4], [3, 5]]) out.push({ home: a, away: b, hg: 1, ag: 1 })
  }
  return out
}
const RATES = { lambda: 2.1, mu: 0.8, avgHome: 1.5, avgAway: 1.2, home: { games: 16, scored: 34, conceded: 12 }, away: { games: 16, scored: 14, conceded: 26 } }
const NAMES = [['Arsenal', 'Hull'], ['Chelsea', 'Leeds'], ['Everton', 'Fulham'], ['Wolves', 'Burnley'], ['Brentford', 'Sunderland']]
const day = (n, patch = (_i) => ({})) => slate(D, [{ key: 'football', name: 'Football', matches: NAMES.slice(0, n).map(([home, away], i) => match({
  id: `m${i}`, home, away, tips: [], kickoffUtc: `${D}T15:00:00.000Z`, stats: { competition: { name: 'Premier League' }, rates: { ...RATES, lambda: 2.1 + i / 10 } }, ...patch(i),
})) }])

describe('season rates', () => {
  it('expect more goals from the side that scored more, drawn towards the average', () => {
    const r = seasonRates(season(), 1, 2)
    expect(r).toMatchObject({ home: { games: 12, scored: 36, conceded: 0 } })
    expect(r.lambda).toBeGreaterThan(r.mu * 2)
    expect(r.mu).toBeGreaterThan(0) // twelve clean sheets are not proof of a thirteenth
  })
  it('need enough games, and goals', () => {
    expect(MIN_GAMES).toBe(6)
    expect(seasonRates(season().slice(0, 8), 1, 5)).toBeNull()
    expect(seasonRates([], 1, 2)).toBeNull()
  })
})

describe('a combo', () => {
  it('has a result and two on goals, each likely, with the chance that all three win', () => {
    const c = bestCombo('Arsenal', 'Hull', RATES)
    expect(c.picks).toHaveLength(3)
    expect(['Match Result', 'Double Chance']).toContain(c.picks[0].market)
    for (const p of c.picks) expect(p.prob).toBeGreaterThanOrEqual(0.5)
    expect(c.prob).toBeCloseTo(jointProb(scoreMatrix(2.1, 0.8, 0), c.specs), 10)
    expect(c.prob).not.toBeCloseTo(c.picks.reduce((p, x) => p * x.prob, 1), 3) // linked, so not the product
    // No selection comes free with the other two.
    for (const [k] of c.specs.entries()) expect(jointProb(scoreMatrix(2.1, 0.8, 0), c.specs.filter((_, i) => i !== k))).toBeGreaterThan(c.prob * 1.049)
  })
  it('follows the teams: a strong home side and a strong away side get different ones', () => {
    expect(bestCombo('A', 'B', { ...RATES, lambda: 2.6, mu: 0.6 })?.picks[0].pick).toBe('A to win')
    expect(bestCombo('A', 'B', { ...RATES, lambda: 0.8, mu: 2.4 })?.picks[0].pick).toBe('B to win')
  })
  it('is graded from the final score exactly as it was estimated, for every selection and score', () => {
    const { result, goals } = comboMenu('Man City', 'Man Utd')
    for (const o of [...result, ...goals]) {
      for (let h = 0; h < 6; h++) for (let a = 0; a < 6; a++) {
        expect(settleTip(o, h, a, 'Man City', 'Man Utd'), `${o.market} ${o.pick} at ${h}-${a}`).toBe(settleScore(o.spec, h, a).win === 1 ? 'won' : 'lost')
      }
    }
  })
})

describe('combo tickets', () => {
  it('take two and three matches, likeliest first, none twice in a size', () => {
    const t = buildCombos(day(5), { now: NOW })
    expect(t.map((x) => x.id)).toEqual([`${D}-combo2-1`, `${D}-combo2-2`, `${D}-combo3-1`])
    for (const x of t) {
      expect(x.legs).toHaveLength(x.size * 3)
      expect(x.combinedProb).toBeCloseTo(x.parts.reduce((p, m) => p * m.prob, 1), 10)
    }
    expect(new Set(t.slice(0, 2).flatMap((x) => x.parts.map((p) => p.matchId))).size).toBe(4)
  })
  it('leave out matches that started, are postponed or settled, have no stated start or no season behind them', () => {
    const bad = [{ kickoffUtc: `${D}T05:00:00Z` }, { postponed: { source: 'sa' } }, { result: { score: '1-0' } }, { kickoffUtc: null }]
    for (const b of [...bad, { stats: { rates: null } }, { stats: null }]) expect(buildCombos(day(2, (i) => (i ? b : {})), { now: NOW }), JSON.stringify(b)).toEqual([])
    expect(buildCombos(slate(D, []), { now: NOW })).toEqual([])
  })
  it('win only when every selection does, and are open until every match is settled', () => {
    const s = day(2)
    const [t] = buildCombos(s, { now: NOW })
    expect(gradeAccumulator(t, s).status).toBe('pending')
    const settle = (/** @type {string[]} */ ...scores) => {
      const d = day(2, (i) => (scores[i] ? { result: { status: 'won', score: scores[i], tipResults: [] } } : {}))
      return gradeAccumulator(t, d)
    }
    expect(settle('2-0').won).toBe(3)
    expect(settle('2-0').status).toBe('pending')
    expect(settle('2-0', '3-0').status).toBe('won')
    expect(settle('2-0', '0-0').status).toBe('lost')
  })
})
