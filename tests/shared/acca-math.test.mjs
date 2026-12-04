// A5: accumulator mathematics (TEST.md ALG-AC-01..05).
import { describe, it, expect } from 'vitest'
import { compoundedMargin, impliedChance, kOfN, riskBand, RISK_BANDS, oneInN } from '../../shared/acca-math.mjs'
import { scoreMatrix, jointProb, marketProb } from '../../shared/models/score-matrix.mjs'

describe('compounded margin', () => {
  it('ALG-AC-01 the margin compounds as 1 − (1 − m)^N', () => {
    expect(compoundedMargin(0.05, 5)).toBeCloseTo(0.2262, 4)
    expect(compoundedMargin(0.05, 6)).toBeCloseTo(0.2649, 4)
    expect(compoundedMargin(0.05, 10)).toBeCloseTo(0.4013, 4)
    expect(compoundedMargin(0.05, 30)).toBeCloseTo(0.7854, 4)
    expect(compoundedMargin(0.05, 0)).toBe(0)
  })
  it('ALG-AC-02 the overround convention gives 1 − (1 + m)^−N', () => {
    expect(compoundedMargin(0.05, 5, { convention: 'overround' })).toBeCloseTo(0.2165, 4)
  })
  it('rejects nonsense', () => {
    expect(() => compoundedMargin(-0.1, 5)).toThrow(RangeError)
    expect(() => compoundedMargin(0.05, 2.5)).toThrow(RangeError)
    expect(() => compoundedMargin(0.05, 5, { convention: 'x' })).toThrow(RangeError)
  })
})

describe('implied chance', () => {
  it('is the product of 1 / price, or null if any price is unusable', () => {
    expect(impliedChance([2, 4])).toBeCloseTo(0.125, 12)
    expect(impliedChance([])).toBeNull()
    expect(impliedChance([2, 1])).toBeNull()
    expect(impliedChance([2, null])).toBeNull()
  })
})

describe('kOfN (Poisson-binomial)', () => {
  it('ALG-AC-04 five legs of 0.85: P(all 5) = 0.4437 and the distribution sums to 1', () => {
    const d = kOfN([0.85, 0.85, 0.85, 0.85, 0.85])
    expect(d).toHaveLength(6)
    expect(d[5]).toBeCloseTo(0.4437, 4)
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(d[4]).toBeCloseTo(5 * 0.85 ** 4 * 0.15, 12) // binomial when the legs are equal
  })
  it('handles unequal legs and the empty slip', () => {
    const d = kOfN([0.5, 0.2])
    expect(d).toEqual([0.4, expect.any(Number), 0.1])
    expect(d[1]).toBeCloseTo(0.5, 12)
    expect(kOfN([])).toEqual([1])
    expect(() => kOfN([1.2])).toThrow(RangeError)
  })
})

describe('risk bands', () => {
  it('ALG-AC-05 bands by combined probability, and "1 in N" = round(1 / p)', () => {
    expect(riskBand(0.3).label).toBe('25–50 %')
    expect(riskBand(0.015).label).toBe('< 2 %')
    expect(riskBand(0.5).label).toBe('≥ 50 %')
    expect(riskBand(0.25).label).toBe('25–50 %')
    expect(riskBand(0.1).label).toBe('10–25 %')
    expect(riskBand(0.05).label).toBe('2–10 %')
    expect(riskBand(null)).toBeNull()
    expect(RISK_BANDS.map((b) => b.label)).toEqual(['≥ 50 %', '25–50 %', '10–25 %', '2–10 %', '< 2 %'])
    expect(oneInN(0.3)).toBe(3)
    expect(oneInN(0.015)).toBe(67)
    expect(oneInN(0)).toBeNull()
  })
})

describe('joint probability on the score matrix', () => {
  const m = scoreMatrix(1.6, 1.1, -0.1)
  it('ALG-AC-03 Home win and Over 2.5 in the same match: 0.2960, not 0.2419', () => {
    const j = jointProb(m, [{ market: '1x2', pick: 'home' }, { market: 'totals', pick: 'over', line: 2.5 }])
    expect(j).toBeCloseTo(0.2960, 4)
    const indep = marketProb(m, { market: '1x2', pick: 'home' }) * marketProb(m, { market: 'totals', pick: 'over', line: 2.5 })
    expect(indep).toBeCloseTo(0.2419, 4)
  })
  it('one spec is its own probability; contradictory specs give 0; push-able lines are refused', () => {
    expect(jointProb(m, [{ market: 'btts', pick: 'yes' }])).toBeCloseTo(0.5443, 4)
    expect(jointProb(m, [{ market: '1x2', pick: 'home' }, { market: '1x2', pick: 'away' }])).toBe(0)
    expect(() => jointProb(m, [{ market: 'totals', pick: 'over', line: 2 }])).toThrow(RangeError)
  })
})
