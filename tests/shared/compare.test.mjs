// B5: comparing accumulators (TEST.md ACC-CMP-01, ACC-CMP-02). Every expected number is
// worked by hand in the comments.
import { describe, it, expect } from 'vitest'
import { compareSlips, openMatches, pairStats, unionLegs } from '../../shared/compare.mjs'

const D = '2026-12-05'
const leg = (matchId, pick, prob, over = {}) => ({
  key: `${D}|football|${matchId}|Match Result|${pick}`, date: D, sport: 'football', matchId, home: `${matchId}H`, away: `${matchId}A`,
  market: 'Match Result', pick, odds: 2, oddsKind: 'bookmaker', prob, ...over,
})
// Match x: xH to win (0.5) or Draw (0.3). Matches y, z, w, q, r: one leg each.
const x = leg('x', 'xH to win', 0.5)
const xDraw = leg('x', 'Draw', 0.3)
const y = leg('y', 'yH to win', 0.6)
const z = leg('z', 'zH to win', 0.8)
const w = leg('w', 'wH to win', 0.5)

describe('pairStats', () => {
  it('joint, independent, at least one, φ and lift', () => {
    // PA 0.3, PB 0.4, PAB 0.24: independent 0.12; P(A∨B) = 0.3 + 0.4 − 0.24 = 0.46;
    // φ = 0.12 / √(0.3·0.7·0.4·0.6) = 0.12 / √0.0504 = 0.53452…; lift 0.24 / 0.12 = 2.
    expect(pairStats(0.3, 0.4, 0.24)).toEqual({ joint: 0.24, independent: 0.12, atLeastOne: 0.46, phi: 0.5345, lift: 2 })
    // Independent: PAB = PA·PB → φ 0, lift 1.
    expect(pairStats(0.5, 0.5, 0.25)).toMatchObject({ phi: 0, lift: 1, atLeastOne: 0.75 })
    // Certain loser: φ undefined (zero variance), lift undefined (0/0).
    expect(pairStats(0, 0.4, 0)).toMatchObject({ phi: null, lift: null, atLeastOne: 0.4 })
    expect(pairStats(null, 0.4, 0.1)).toEqual({ joint: 0.1, independent: null, atLeastOne: null, phi: null, lift: null })
    expect(pairStats(0.3, 0.4, null).joint).toBeNull()
  })
  it('the union counts a shared selection once', () => {
    expect(unionLegs([{ legs: [x, y] }, { legs: [x, z] }, {}]).map((l) => l.matchId)).toEqual(['x', 'y', 'z'])
  })
})

describe('compareSlips', () => {
  it('ACC-CMP-01 legs, odds, chance and shared matches', () => {
    const r = compareSlips([{ name: 'A', legs: [x, y] }, { name: 'B', legs: [x, z], stake: 10 }])
    expect(r.items.map((i) => [i.name, i.summary.legs, i.summary.combinedOdds, i.summary.chance])).toEqual([['A', 2, 4, 0.3], ['B', 2, 4, 0.4]])
    expect(r.items[1].summary.returns).toBe(40)
    expect(r.shared).toEqual([{
      key: `${D}|football|x`, date: D, sport: 'football', home: 'xH', away: 'xA',
      in: [{ index: 0, picks: [{ key: x.key, market: 'Match Result', pick: 'xH to win' }] }, { index: 1, picks: [{ key: x.key, market: 'Match Result', pick: 'xH to win' }] }],
      sameSelections: true, contradiction: false,
    }])
    // P(A ∧ B) = P(x)·P(y)·P(z) = 0.5·0.6·0.8 = 0.24, not 0.3·0.4 = 0.12: x is counted once.
    expect(r.pairs).toEqual([{ a: 0, b: 1, sharedMatches: 1, sharedLegs: 1, contradiction: false, joint: 0.24, independent: 0.12, atLeastOne: 0.46, phi: 0.5345, lift: 2 }])
    expect(r.all).toBeNull()
  })

  it('ACC-CMP-02 warns when accumulators share a match, and when they contradict', () => {
    const r = compareSlips([{ name: 'A', legs: [x, y] }, { name: 'B', legs: [x, z] }, { name: 'C', legs: [xDraw, w] }])
    expect(r.warnings.map((w) => w.code)).toEqual(['shared_match', 'contradiction', 'contradiction'])
    expect(r.warnings[0].text).toBe('1 match appears in more than one accumulator. These accumulators are not independent: one result can decide several of them, so do not treat them as separate chances.')
    expect(r.warnings[1].text).toBe('A and C back results that cannot both happen, so at most one of them can win.')
    expect(r.shared[0]).toMatchObject({ sameSelections: false, contradiction: true })
    // PC = 0.3·0.5 = 0.15. A ∧ C needs x to be a home win and a draw: 0.
    // independent 0.3·0.15 = 0.045; φ = −0.045 / √(0.21·0.1275) = −0.045 / 0.163631 = −0.27501.
    expect(r.pairs.find((p) => p.a === 0 && p.b === 2)).toMatchObject({ contradiction: true, joint: 0, independent: 0.045, atLeastOne: 0.45, phi: -0.275 })
    expect(r.pairs.find((p) => p.a === 0 && p.b === 1).contradiction).toBe(false)
    expect(r.all).toBe(0)

    const two = compareSlips([{ legs: [x, y] }, { legs: [x, y, z] }])
    expect(two.warnings[0].text).toMatch(/^2 matches appear/)
    expect(two.items[0].name).toBe('Accumulator 1')
    // B contains A: P(A ∧ B) = P(B) = 0.24, so P(A ∨ B) = P(A) = 0.3.
    expect(two.pairs[0]).toMatchObject({ sharedLegs: 2, joint: 0.24, atLeastOne: 0.3 })
  })

  it('independent accumulators: no warnings, φ 0, all three multiply', () => {
    const r = compareSlips([{ legs: [y] }, { legs: [z] }, { legs: [w] }])
    expect(r.warnings).toEqual([])
    expect(r.shared).toEqual([])
    expect(r.pairs[0]).toMatchObject({ sharedMatches: 0, sharedLegs: 0, joint: 0.48, phi: 0, lift: 1 })
    expect(r.all).toBe(0.24) // 0.6·0.8·0.5
  })

  it('a contradiction inside one accumulator is not blamed on the pair; missing chances stay null', () => {
    const r = compareSlips([{ name: 'F', legs: [x, xDraw] }, { name: 'G', legs: [x] }])
    expect(r.items[0].summary.chance).toBe(0)
    expect(r.pairs[0]).toMatchObject({ contradiction: false, joint: 0, phi: null, lift: null })
    expect(r.warnings.map((w) => w.code)).toEqual(['shared_match'])
    const unknown = compareSlips([{ legs: [leg('u', 'uH to win', null)] }, { legs: [y] }])
    expect(unknown.pairs[0]).toMatchObject({ joint: null, phi: null, atLeastOne: null })
  })

  it('takes 2 to 3 accumulators', () => {
    expect(() => compareSlips([{ legs: [] }])).toThrow(RangeError)
    expect(() => compareSlips(Array(4).fill({ legs: [] }))).toThrow(RangeError)
    expect(() => compareSlips(null)).toThrow(RangeError)
  })
})

describe('openMatches (iteration 196)', () => {
  const bet = (/** @type {string} */ name, /** @type {Array<typeof x>} */ legs, over = {}) => ({ id: name, name, status: 'pending', stake: /** @type {number | null} */ (50), currency: 'R', legs, grades: legs.map(() => 'pending'), ...over })

  it('lists each undecided match that several open bets hold, with their stakes and picks', () => {
    const r = openMatches([bet('A', [x, y]), bet('B', [x, z], { stake: 0.1 }), bet('C', [xDraw], { stake: 0.2 }), bet('D', [y, w]), bet('E', [x], { status: 'lost' }), bet('F', [x], { status: 'cashed' })])
    expect(r.open).toBe(4)
    expect(r.matches.map((m) => [m.home, m.bets])).toEqual([['xH', 3], ['yH', 2]])
    expect(r.matches[0]).toMatchObject({
      stakes: [{ currency: 'R', amount: 50.3 }], noStake: 0, clash: true,
      picks: [{ pick: 'xH to win', bets: ['A', 'B'] }, { pick: 'Draw', bets: ['C'] }],
    })
    expect(r.matches[1]?.clash).toBe(false)
  })

  it('leaves out a match already decided, one from days ago, and one that a single bet holds twice', () => {
    expect(openMatches([bet('A', [x, y], { grades: ['won', 'pending'] }), bet('B', [x, z], { grades: ['won', 'pending'] })]).matches).toEqual([])
    expect(openMatches([bet('A', [x]), bet('B', [x])], { since: '2026-12-06' }).matches).toEqual([])
    expect(openMatches([bet('A', [x]), bet('B', [x])], { since: D }).matches).toHaveLength(1)
    expect(openMatches([bet('A', [x, xDraw])]).matches).toEqual([])
    expect(openMatches([bet('A', [x], { grades: ['postponed'] }), bet('B', [x])]).matches).toHaveLength(1)
  })

  it('keeps currencies apart, counts bets without a stake, and sees a clash in saved bets that carry no key', () => {
    const bare = (/** @type {typeof x} */ l) => ({ ...l, key: undefined })
    const [m] = openMatches([bet('A', [x]), bet('B', [x], { currency: '£' }), bet('C', [x], { stake: null })]).matches
    expect(m).toMatchObject({ bets: 3, noStake: 1, stakes: [{ currency: 'R', amount: 50 }, { currency: '£', amount: 50 }], clash: false })
    expect(openMatches([bet('A', [bare(x)]), bet('B', [bare(xDraw)])]).matches[0]?.clash).toBe(true)
  })
})
