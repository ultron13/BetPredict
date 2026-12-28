// Iteration 157: same-match combos from the season's results.
import { describe, it, expect } from 'vitest'
import { seasonRates, bestCombo, comboMenu, buildCombos, refillCombos, MIN_GAMES } from '../../shared/match-combos.mjs'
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
const NAMES = [['Arsenal', 'Hull'], ['Chelsea', 'Leeds'], ['Everton', 'Fulham'], ['Wolves', 'Burnley'], ['Brentford', 'Sunderland'], ...Array.from({ length: 25 }, (_, i) => [`Home ${i}`, `Away ${i}`])]
const day = (n, patch = (_i) => ({})) => slate(D, [{ key: 'football', name: 'Football', matches: NAMES.slice(0, n).map(([home, away], i) => match({
  id: `m${i}`, home, away, tips: [], kickoffUtc: `${D}T15:00:00.000Z`, stats: { competition: { name: 'Premier League' }, rates: { ...RATES, lambda: 2.1 + (i % 9) / 10 } }, ...patch(i),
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
  // [matches of the day, tickets of two, tickets of three]: no match in two tickets, and eight or more
  // tickets from the 16 matches they then need (owner, 2026-12-28).
  it.each([[1, 0, 0], [2, 1, 0], [3, 1, 0], [4, 2, 0], [9, 4, 0], [15, 7, 0], [16, 8, 0], [17, 7, 1], [20, 4, 4], [21, 4, 4], [22, 5, 4], [24, 5, 4], [25, 5, 5], [30, 5, 5]])('%i matches make %i of two and %i of three', (n, two, three) => {
    const t = buildCombos(day(n), { now: NOW })
    expect(t.map((x) => x.id)).toEqual([[2, two], [3, three]].flatMap(([size, count]) => Array.from({ length: count }, (_, i) => `${D}-combo${size}-${i + 1}`)))
    for (const x of t) expect(x.parts).toHaveLength(x.size)
    const ids = t.flatMap((x) => x.parts.map((p) => p.matchId))
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('take the likeliest matches first, each estimated as a whole', () => {
    const t = buildCombos(day(10), { now: NOW })
    for (const x of t) {
      expect(x.legs).toHaveLength(x.size * 3)
      expect(x.combinedProb).toBeCloseTo(x.parts.reduce((p, m) => p * m.prob, 1), 10)
    }
    expect(t.slice(0, 5).map((x) => x.combinedProb)).toEqual(t.slice(0, 5).map((x) => x.combinedProb).sort((a, b) => b - a))
  })
  it('leave out matches that started, are postponed or settled, have no stated start or no season behind them', () => {
    const bad = [{ kickoffUtc: `${D}T05:00:00Z` }, { postponed: { source: 'sa' } }, { result: { score: '1-0' } }, { kickoffUtc: null }]
    for (const b of [...bad, { stats: { rates: null } }, { stats: null }]) expect(buildCombos(day(2, (i) => (i ? b : {})), { now: NOW }), JSON.stringify(b)).toEqual([])
    expect(buildCombos(slate(D, []), { now: NOW })).toEqual([])
  })
  describe('after a match is taken off or postponed (iteration 176)', () => {
    const LATER = new Date(`${D}T12:00:00Z`)
    const posted = (/** @type {number} */ n) => ({ builtAt: NOW.toISOString(), tickets: buildCombos(day(n), { now: NOW }) })
    /** The day's slate later on: `gone` matches are off it, others changed by `patch`. */
    const later = (/** @type {number} */ n, /** @type {number[]} */ gone, patch = (/** @type {number} */ _i) => ({})) => {
      const s = day(n, patch)
      const [f] = s.sports
      return { ...s, sports: [{ ...f, matches: f.matches.filter((_, i) => !gone.includes(i)) }] }
    }
    const has = (/** @type {{ parts: { matchId: string }[] }} */ t, /** @type {string} */ id) => t.parts.some((p) => p.matchId === id)

    /** @param {{ parts: { matchId: string }[] }[]} tickets */
    const once = (tickets) => { const ids = tickets.flatMap((t) => t.parts.map((p) => p.matchId)); expect(new Set(ids).size).toBe(ids.length) }

    it('pairs the matches left over anew; the tickets that stand are untouched, and no number or match is used twice', () => {
      const before = posted(5) // two pairs, one match spare
      const gone = Number(before.tickets[0]?.parts[0]?.matchId.slice(1))
      const after = refillCombos(before, later(5, [gone]), { now: LATER })
      expect(after.tickets.map((t) => [t.id, t.addedAt])).toEqual([[`${D}-combo2-2`, undefined], [`${D}-combo2-3`, LATER.toISOString()]])
      expect(after.tickets[0]).toEqual(before.tickets[1])
      expect(after.builtAt).toBe(before.builtAt)
      once(after.tickets)
      expect(refillCombos(after, later(5, [gone]), { now: LATER })).toBe(after) // the next run has nothing to do
    })
    it('fills up to eight, no further', () => {
      const before = posted(30) // ten tickets
      const lose = before.tickets.slice(0, 3).map((t) => Number(t.parts[0]?.matchId.slice(1)))
      const after = refillCombos(before, later(30, lose), { now: LATER })
      expect(after.tickets).toHaveLength(8)
      expect(after.tickets.filter((t) => t.addedAt).map((t) => t.id)).toEqual([`${D}-combo2-6`])
      once(after.tickets)
      const nine = refillCombos(before, later(30, lose.slice(0, 1)), { now: LATER })
      expect(nine.tickets).toEqual(before.tickets.slice(1))
    })
    it('a ticket holding a postponed match stays as posted, with another added beside it when matches are spare', () => {
      const before = posted(4)
      const s = later(7, [], (i) => (i ? {} : { postponed: { source: 'sa' } }))
      const after = refillCombos(before, s, { now: LATER })
      for (const t of before.tickets) expect(after.tickets).toContainEqual(t)
      expect(after.tickets).toHaveLength(3)
      once(after.tickets)
      expect(refillCombos(after, s, { now: LATER })).toBe(after)
    })
    it('adds only matches still to start', () => {
      const before = posted(2)
      const s = later(5, [0], (i) => (i === 1 ? { kickoffUtc: `${D}T11:00:00.000Z` } : {}))
      const after = refillCombos(before, s, { now: LATER })
      expect(after.tickets).toHaveLength(1)
      expect(has(after.tickets[0] ?? { parts: [] }, 'm1')).toBe(false)
    })
    it('changes nothing when nothing was lost, and adds nothing when no match is left', () => {
      const quiet = posted(3)
      expect(refillCombos(quiet, later(8, []), { now: LATER })).toBe(quiet)
      const over = refillCombos(posted(5), later(5, [0, 1, 2]), { now: new Date(`${D}T23:00:00Z`) })
      expect(over.tickets.some((t) => t.addedAt)).toBe(false)
    })
    it('all lost: new ones still take new numbers, and a match under a former id is the same match', () => {
      const before = posted(2)
      expect(refillCombos(before, later(5, [0]), { now: LATER }).tickets.map((t) => t.id)).toEqual([`${D}-combo2-2`, `${D}-combo2-3`])
      const renamed = later(4, [], (i) => (i ? {} : { id: 'new-id', formerIds: ['m0'] }))
      expect(refillCombos(before, renamed, { now: LATER })).toBe(before)
    })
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
