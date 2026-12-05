// A4 slice 1: Dixon–Coles score matrix (TEST.md ALG-DC-01..12). λ = 1.6, μ = 1.1, N = 10.
// Vectors from docs/research/ALGORITHMS_RESEARCH.md "Dixon–Coles score matrix".
import { describe, it, expect } from 'vitest'
import { poissonPmf, dcTau, rhoBounds, scoreMatrix, marketOutcome, marketProb, topScores, compatible } from '../../shared/models/score-matrix.mjs'

const M0 = scoreMatrix(1.6, 1.1, 0)
const M1 = scoreMatrix(1.6, 1.1, -0.1)
const c4 = (got, want) => expect(got).toBeCloseTo(want, 4)
const p = (m, spec) => marketProb(m, spec)
const o = (m, spec) => marketOutcome(m, spec)

describe('building blocks', () => {
  it('Poisson pmf', () => {
    expect(poissonPmf(0, 1.6)).toBeCloseTo(Math.exp(-1.6), 15)
    expect(poissonPmf(3, 1.6)).toBeCloseTo((Math.exp(-1.6) * 1.6 ** 3) / 6, 15)
    expect(poissonPmf(-1, 1.6)).toBe(0)
  })
  it('the τ correction adds zero net mass over its four cells', () => {
    const [l, m, r] = [1.6, 1.1, -0.1]
    const net = [[0, 0], [0, 1], [1, 0], [1, 1]].reduce((s, [i, j]) => s + poissonPmf(i, l) * poissonPmf(j, m) * (dcTau(i, j, l, m, r) - 1), 0)
    expect(Math.abs(net)).toBeLessThan(1e-15)
    expect(dcTau(2, 1, l, m, r)).toBe(1)
  })
})

describe('Dixon–Coles matrix (ALG-DC-01..05)', () => {
  it('ALG-DC-01 the truncated mass rounds to 0.999999 and cells are renormalised', () => {
    // The exact value is 0.99999895: the research's "0.999999" is that figure rounded to
    // 6 dp, so TEST.md's "≥ 0.999999" is corrected to "rounds to 0.999999".
    for (const m of [M0, M1]) {
      expect(m.truncatedMass).toBeCloseTo(0.999999, 6)
      expect(m.truncatedMass).toBeLessThan(1)
      expect(m.p.flat().reduce((a, b) => a + b, 0)).toBeCloseTo(1, 14)
    }
  })
  it('ALG-DC-02 low-score cells', () => {
    c4(M0.p[0][0], 0.0672); c4(M0.p[1][0], 0.1075); c4(M0.p[0][1], 0.0739); c4(M0.p[1][1], 0.1183)
    c4(M1.p[0][0], 0.0790); c4(M1.p[1][0], 0.0957); c4(M1.p[0][1], 0.0621); c4(M1.p[1][1], 0.1301)
    c4(M0.p[2][1], 0.0946); c4(M1.p[2][1], 0.0946)
  })
  it('ALG-DC-03 home / draw / away', () => {
    c4(p(M0, { market: '1x2', pick: 'home' }), 0.4896); c4(p(M0, { market: '1x2', pick: 'draw' }), 0.2489); c4(p(M0, { market: '1x2', pick: 'away' }), 0.2615)
    c4(p(M1, { market: '1x2', pick: 'home' }), 0.4777); c4(p(M1, { market: '1x2', pick: 'draw' }), 0.2726); c4(p(M1, { market: '1x2', pick: 'away' }), 0.2497)
  })
  it('ALG-DC-04 over / under 2.5 does not depend on ρ', () => {
    for (const m of [M0, M1]) {
      c4(p(m, { market: 'totals', pick: 'over', line: 2.5 }), 0.5064)
      c4(p(m, { market: 'totals', pick: 'under', line: 2.5 }), 0.4936)
    }
    expect(p(M0, { market: 'totals', pick: 'over', line: 2.5 })).toBeCloseTo(p(M1, { market: 'totals', pick: 'over', line: 2.5 }), 12)
  })
  it('ALG-DC-05 both teams to score', () => {
    c4(p(M0, { market: 'btts', pick: 'yes' }), 0.5324)
    c4(p(M1, { market: 'btts', pick: 'yes' }), 0.5443)
    c4(p(M1, { market: 'btts', pick: 'no' }), 1 - 0.5443)
  })
})

describe('derived markets (ALG-DC-06..11)', () => {
  it('ALG-DC-06 double chance', () => {
    c4(p(M0, { market: 'dc', pick: '1X' }), 0.7385); c4(p(M0, { market: 'dc', pick: 'X2' }), 0.5104); c4(p(M0, { market: 'dc', pick: '12' }), 0.7511)
    c4(p(M1, { market: 'dc', pick: '1X' }), 0.7503); c4(p(M1, { market: 'dc', pick: 'X2' }), 0.5223); c4(p(M1, { market: 'dc', pick: '12' }), 0.7274)
  })
  it('ALG-DC-07 draw no bet: a draw refunds the stake', () => {
    c4(p(M0, { market: 'dnb', pick: 'home' }), 0.6518)
    c4(p(M1, { market: 'dnb', pick: 'home' }), 0.6568)
    const r = o(M1, { market: 'dnb', pick: 'home' })
    c4(r.push, 0.2726)
    expect(r.fairOdds).toBeCloseTo(1 / 0.6568, 3)
  })
  it('ALG-DC-08 over / under 2.0 (whole line): win, push, lose', () => {
    const a = o(M0, { market: 'totals', pick: 'over', line: 2 })
    c4(a.win, 0.5064); c4(a.push, 0.2450); c4(a.lose, 0.2487)
    const b = o(M1, { market: 'totals', pick: 'over', line: 2 })
    c4(b.win, 0.5064); c4(b.push, 0.2568); c4(b.lose, 0.2368)
  })
  it('ALG-DC-09 Asian handicap home −1: win, push, lose', () => {
    const a = o(M0, { market: 'ah', pick: 'home', line: -1 })
    c4(a.win, 0.2552); c4(a.push, 0.2344); c4(a.lose, 0.5104)
    const b = o(M1, { market: 'ah', pick: 'home', line: -1 })
    c4(b.win, 0.2552); c4(b.push, 0.2225); c4(b.lose, 0.5223)
  })
  it('ALG-DC-10 fair odds on Asian handicap home 0, −0.25 (quarter) and −0.75 (quarter)', () => {
    const f = (m, line) => o(m, { market: 'ah', pick: 'home', line }).fairOdds
    c4(f(M0, 0), 1.5342); c4(f(M0, -0.25), 1.7884); c4(f(M0, -0.75), 2.3707)
    c4(f(M1, 0), 1.5226); c4(f(M1, -0.25), 1.8079); c4(f(M1, -0.75), 2.4251)
  })
  it('ALG-DC-11 home team over 1.5 is the Poisson marginal, unchanged by ρ', () => {
    c4(p(M0, { market: 'teamTotal', team: 'home', pick: 'over', line: 1.5 }), 0.4751)
    c4(p(M1, { market: 'teamTotal', team: 'home', pick: 'over', line: 1.5 }), 0.4751)
  })
  it('correct scores, ranked', () => {
    expect(topScores(M1, 3).map(([s, q]) => [s, Number(q.toFixed(4))])).toEqual([['1-1', 0.1301], ['1-0', 0.0957], ['2-1', 0.0946]])
    c4(p(M1, { market: 'cs', pick: '2-1' }), 0.0946)
    expect(p(M1, { market: 'cs', pick: '11-0' })).toBe(0) // beyond the grid
  })
})

describe('consistency', () => {
  it('every settlement splits the stake: win + push + lose = 1', () => {
    const specs = [
      { market: '1x2', pick: 'draw' }, { market: 'dnb', pick: 'away' }, { market: 'totals', pick: 'under', line: 2.25 },
      { market: 'totals', pick: 'over', line: 3.75 }, { market: 'ah', pick: 'away', line: 0.5 }, { market: 'ah', pick: 'away', line: 1.25 },
      { market: 'teamTotal', team: 'away', pick: 'under', line: 1 },
    ]
    for (const s of specs) {
      const r = o(M1, s)
      expect(r.win + r.push + r.lose).toBeCloseTo(1, 12)
      for (const x of [r.win, r.push, r.lose]) expect(x).toBeGreaterThanOrEqual(0)
    }
  })
  it('opposite sides mirror each other: home −0.5 wins exactly when away +0.5 loses', () => {
    const h = o(M1, { market: 'ah', pick: 'home', line: -0.5 })
    const a = o(M1, { market: 'ah', pick: 'away', line: 0.5 })
    expect(h.win).toBeCloseTo(a.lose, 12)
    expect(h.win).toBeCloseTo(p(M1, { market: '1x2', pick: 'home' }), 12)
  })
  it('a quarter line is the average of its two half-stake lines', () => {
    const q = o(M1, { market: 'totals', pick: 'over', line: 2.25 })
    const a = o(M1, { market: 'totals', pick: 'over', line: 2 })
    const b = o(M1, { market: 'totals', pick: 'over', line: 2.5 })
    expect(q.win).toBeCloseTo((a.win + b.win) / 2, 12)
    expect(q.push).toBeCloseTo((a.push + b.push) / 2, 12)
  })
})

describe('validation (ALG-DC-12)', () => {
  it('ρ must lie in [max(−1/λ, −1/μ), min(1/(λμ), 1)]: outside, scoreMatrix throws', () => {
    const [lo, hi] = rhoBounds(1.6, 1.1)
    expect(lo).toBeCloseTo(-1 / 1.6, 12)
    expect(hi).toBeCloseTo(1 / 1.76, 12)
    expect(() => scoreMatrix(1.6, 1.1, lo - 1e-6)).toThrow(RangeError)
    expect(() => scoreMatrix(1.6, 1.1, hi + 1e-6)).toThrow(RangeError)
    expect(() => scoreMatrix(1.6, 1.1, lo)).not.toThrow()
    expect(rhoBounds(0.5, 0.5)[1]).toBe(1) // 1/(λμ) = 4 is capped at 1
  })
  it('rejects bad rates, grid sizes and market specs', () => {
    expect(() => scoreMatrix(0, 1.1)).toThrow(RangeError)
    expect(() => scoreMatrix(1.6, NaN)).toThrow(RangeError)
    expect(() => scoreMatrix(1.6, 1.1, 0, 2)).toThrow(RangeError)
    expect(() => marketOutcome(M1, { market: 'nope', pick: 'home' })).toThrow(RangeError)
    expect(() => marketOutcome(M1, { market: '1x2', pick: 'nope' })).toThrow(RangeError)
    expect(() => marketOutcome(M1, { market: 'totals', pick: 'over', line: 2.1 })).toThrow(RangeError) // not a quarter line
    expect(() => marketOutcome(M1, { market: 'cs', pick: 'x' })).toThrow(RangeError)
    for (const market of ['btts', 'dnb', 'ah', 'totals']) expect(() => marketOutcome(M1, { market, pick: 'sideways', line: 0 })).toThrow(/unknown pick/)
    expect(() => marketOutcome(M1, { market: 'teamTotal', team: 'home', pick: 'sideways', line: 1 })).toThrow(/unknown pick/)
    expect(() => marketOutcome(M1, { market: 'teamTotal', team: 'both', pick: 'over', line: 1 })).toThrow(/team/)
    expect(marketOutcome(M1, { market: 'cs', pick: '11-0' })).toMatchObject({ win: 0, fairOdds: null }) // beyond the grid: cannot win
  })
  it('a large grid captures essentially all the mass', () => {
    expect(scoreMatrix(3.5, 2.8, 0, 20).truncatedMass).toBeGreaterThan(1 - 1e-9)
    expect(scoreMatrix(3.5, 2.8, 0, 10).truncatedMass).toBeLessThan(0.999) // high-scoring games lose mass at N = 10: callers can see it
  })
})

describe('compatible (logical, model-free)', () => {
  it('finds selections that cannot all win on any score', () => {
    const c = (...specs) => compatible(specs)
    expect(c({ market: '1x2', pick: 'home' }, { market: '1x2', pick: 'away' })).toBe(false)
    expect(c({ market: 'totals', pick: 'under', line: 1.5 }, { market: 'totals', pick: 'over', line: 2.5 })).toBe(false)
    expect(c({ market: 'cs', pick: '0-0' }, { market: 'btts', pick: 'yes' })).toBe(false)
    expect(c({ market: 'dc', pick: '1X' }, { market: '1x2', pick: 'away' })).toBe(false)
    expect(c({ market: '1x2', pick: 'home' }, { market: 'totals', pick: 'over', line: 2.5 })).toBe(true) // 3-0
    expect(c({ market: '1x2', pick: 'draw' }, { market: 'btts', pick: 'yes' }, { market: 'totals', pick: 'under', line: 2.5 })).toBe(true) // 1-1
    // A push is not a loss: home DNB with a draw-only correct score can both "not lose".
    expect(c({ market: 'dnb', pick: 'home' }, { market: 'cs', pick: '1-1' })).toBe(true)
    expect(c({ market: 'nope', pick: 'x' })).toBeNull()
  })
})
