// A2 slice 1: proper scoring rules, intervals and tests (TEST.md §3.11, ALG-SC-*, ALG-CI-01..06).
// Vectors from docs/research/ALGORITHMS_RESEARCH.md "Scoring rules", "Intervals and tests",
// "Beta-Binomial shrinkage".
import { describe, it, expect } from 'vitest'
import {
  rps, brier, logLoss, ignorance, skillScore, meanScore,
  wilson, jeffreys, clopperPearson, binomTestOneSided, betaShrink, benjaminiHochberg,
  dieboldMariano, sampleSizeOneProportion, normCdf, normInv, betaInc, betaInv, tCdf,
} from '../../shared/metrics.mjs'
import { Z95, wilson95 } from '../../shared/wilson.mjs'

const P = [0.5, 0.3, 0.2]
const H = 0
const D = 1
const A = 2

describe('scoring rules (ALG-SC-01..03)', () => {
  it('ALG-SC-01 forecast (0.5, 0.3, 0.2), outcome Draw', () => {
    expect(rps(P, D)).toBeCloseTo(0.145, 10)
    expect(brier(P, D)).toBeCloseTo(0.78, 10)
    expect(logLoss(P, D)).toBeCloseTo(1.204, 3)
    expect(ignorance(P, D)).toBeCloseTo(1.737, 3)
  })
  it('ALG-SC-02 uniform forecast, Draw: RPS 0.1111, and it beats (0.5, 0.3, 0.2) on that match', () => {
    const u = [1 / 3, 1 / 3, 1 / 3]
    expect(rps(u, D)).toBeCloseTo(0.1111, 4)
    expect(rps(u, D)).toBeLessThan(rps(P, D)) // why a single match's score is noise
  })
  it('ALG-SC-03 power probabilities (0.53744, 0.25842, 0.20415)', () => {
    const p = [0.53744, 0.25842, 0.20415]
    expect(rps(p, H)).toBeCloseTo(0.1278, 4)
    expect(rps(p, D)).toBeCloseTo(0.1653, 4)
    expect(rps(p, A)).toBeCloseTo(0.4611, 4)
  })
  it('scores a perfect forecast 0 and a certain miss at the maximum', () => {
    expect(rps([1, 0, 0], H)).toBe(0)
    expect(brier([1, 0, 0], H)).toBe(0)
    expect(logLoss([1, 0, 0], H)).toBe(0)
    expect(rps([1, 0, 0], A)).toBe(1)
    expect(brier([1, 0, 0], A)).toBe(2)
    expect(logLoss([1, 0, 0], A)).toBe(Infinity) // honest: a zero-probability outcome happened
  })
  it('works on two-way markets (RPS reduces to the binary Brier score)', () => {
    expect(rps([0.7, 0.3], 1)).toBeCloseTo(0.49, 10)
    expect(brier([0.7, 0.3], 1)).toBeCloseTo(0.98, 10)
  })
  it('rejects forecasts that are not probability vectors, and bad outcome indexes', () => {
    expect(() => rps([0.5, 0.6], 0)).toThrow(RangeError)
    expect(() => brier([0.5, -0.1, 0.6], 0)).toThrow(RangeError)
    expect(() => logLoss([1], 0)).toThrow(RangeError)
    expect(() => rps(P, 3)).toThrow(RangeError)
    expect(() => rps(P, 1.5)).toThrow(RangeError)
  })
  it('meanScore averages a rule over many forecasts', () => {
    expect(meanScore(rps, [[P, D], [[1 / 3, 1 / 3, 1 / 3], D]])).toBeCloseTo((0.145 + 1 / 9) / 2, 10)
    expect(meanScore(rps, [])).toBeNull()
  })
})

describe('skill score (ALG-SC-04)', () => {
  it('is 1 − S_model / S_market', () => {
    expect(skillScore(0.2, 0.2)).toBe(0)
    expect(skillScore(0.22, 0.2)).toBeCloseTo(-0.1, 10)
    expect(skillScore(0.18, 0.2)).toBeCloseTo(0.1, 10)
    expect(skillScore(0.1, 0)).toBeNull()
    expect(skillScore(null, 0.2)).toBeNull()
  })
})

describe('Diebold–Mariano with the Harvey–Leybourne–Newbold correction (ALG-SC-05)', () => {
  it('identical score series give statistic 0 and p = 1', () => {
    const s = [0.2, 0.3, 0.15, 0.4, 0.22]
    expect(dieboldMariano(s, s)).toMatchObject({ stat: 0, p: 1, n: 5 })
  })
  it('a series worse by a steady 0.1 is significant, in the right direction', () => {
    const base = Array.from({ length: 50 }, (_, i) => 0.2 + 0.05 * Math.sin(i))
    const worse = base.map((x, i) => x + 0.1 + (i % 2 ? 0.03 : -0.03))
    const r = dieboldMariano(worse, base)
    expect(r.stat).toBeGreaterThan(10)
    expect(r.p).toBeLessThan(1e-6)
    expect(dieboldMariano(base, worse).stat).toBeLessThan(-10)
  })
  it('pure noise around zero is not significant', () => {
    const a = Array.from({ length: 40 }, (_, i) => 0.25 + (i % 2 ? 0.01 : -0.01))
    const b = Array.from({ length: 40 }, (_, i) => 0.25 + (i % 2 ? -0.01 : 0.01))
    expect(dieboldMariano(a, b).p).toBeGreaterThan(0.5)
  })
  it('needs equal-length series of at least two scores', () => {
    expect(() => dieboldMariano([1], [1])).toThrow(RangeError)
    expect(() => dieboldMariano([1, 2], [1])).toThrow(RangeError)
  })
})

describe('binomial intervals and tests, 30 of 50 at 95 % (ALG-CI-01..04)', () => {
  const close4 = ([lo, hi], [a, b]) => { expect(lo).toBeCloseTo(a, 4); expect(hi).toBeCloseTo(b, 4) }
  it('the 95% figure the browser carries is the computed one, to the last digit (iteration 206)', () => {
    expect(Z95).toBe(normInv(1 - (1 - 0.95) / 2))
    for (const [k, n] of [[0, 1], [30, 50], [279, 517]]) expect(wilson95(k, n)).toEqual(wilson(k, n))
  })
  it('ALG-CI-01 Wilson [0.4618, 0.7239]', () => close4(wilson(30, 50), [0.4618, 0.7239]))
  it('ALG-CI-02 Clopper–Pearson [0.4518, 0.7359]', () => close4(clopperPearson(30, 50), [0.4518, 0.7359]))
  it('ALG-CI-03 Jeffreys [0.4617, 0.7270]', () => close4(jeffreys(30, 50), [0.4617, 0.727]))
  it('ALG-CI-04 one-sided binomial test P(X ≥ 30 | 50, 0.5) = 0.101', () => {
    expect(binomTestOneSided(30, 50, 0.5)).toBeCloseTo(0.101, 3)
    expect(binomTestOneSided(0, 50, 0.5)).toBe(1)
  })
  it('handles the edges: no trials, all wins, no wins', () => {
    expect(wilson(0, 0)).toBeNull()
    expect(jeffreys(0, 0)).toBeNull()
    expect(clopperPearson(0, 0)).toBeNull()
    expect(clopperPearson(10, 10)[1]).toBe(1)
    expect(clopperPearson(0, 10)[0]).toBe(0)
    expect(jeffreys(10, 10)[1]).toBe(1)
    expect(jeffreys(0, 10)[0]).toBe(0)
    const [lo, hi] = wilson(10, 10)
    expect(hi).toBeCloseTo(1, 12)
    expect(lo).toBeGreaterThan(0.69)
  })
  it('every interval contains the observed rate and narrows as n grows', () => {
    for (const f of [wilson, jeffreys, clopperPearson]) {
      const [a, b] = f(30, 50)
      const [c, d] = f(300, 500)
      expect(a).toBeLessThan(0.6); expect(b).toBeGreaterThan(0.6)
      expect(d - c).toBeLessThan(b - a)
    }
  })
  it('rejects impossible counts', () => {
    expect(() => wilson(6, 5)).toThrow(RangeError)
    expect(() => wilson(-1, 5)).toThrow(RangeError)
    expect(() => wilson(1.5, 5)).toThrow(RangeError)
  })
})

describe('shrinkage, multiple testing and power (ALG-CI-05, ALG-CI-06)', () => {
  it('ALG-CI-05 betaShrink toward μ = 0.5', () => {
    expect(betaShrink(7, 10, { mu: 0.5, kappa: 50 })).toBeCloseTo(0.5333, 4)
    expect(betaShrink(7, 10, { mu: 0.5, kappa: 200 })).toBeCloseTo(0.5095, 4)
    expect(betaShrink(60, 100, { mu: 0.5, kappa: 200 })).toBeCloseTo(0.5333, 4)
    expect(betaShrink(550, 1000, { mu: 0.5, kappa: 50 })).toBeCloseTo(0.5476, 4)
  })
  it('ALG-CI-06 Benjamini–Hochberg reproduces the 1995 paper example (4 of 15 rejected at q = 0.05)', () => {
    const p = [0.0001, 0.0004, 0.0019, 0.0095, 0.0201, 0.0278, 0.0298, 0.0344, 0.0459, 0.324, 0.4262, 0.5719, 0.6528, 0.759, 1]
    const shuffled = [9, 3, 14, 0, 7, 1, 12, 5, 2, 10, 4, 13, 6, 11, 8].map((i) => p[i])
    const rej = benjaminiHochberg(shuffled, 0.05)
    expect(rej.filter(Boolean)).toHaveLength(4)
    shuffled.forEach((x, i) => expect(rej[i]).toBe(x <= 0.0095)) // original order kept
    expect(benjaminiHochberg([], 0.05)).toEqual([])
  })
  it('sample size to tell 55 % from 50 % at 80 % power: 616 one-sided, 783 two-sided', () => {
    expect(sampleSizeOneProportion(0.5, 0.55, { sides: 1 })).toBe(617) // 616.16 rounds up
    expect(sampleSizeOneProportion(0.5, 0.55, { sides: 1, round: false })).toBeCloseTo(616.16, 1)
    expect(sampleSizeOneProportion(0.5, 0.55, { sides: 2, round: false })).toBeCloseTo(782.53, 1)
  })
})

describe('numerical building blocks', () => {
  it('normal CDF and its inverse', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 12)
    expect(normCdf(1.959964)).toBeCloseTo(0.975, 6)
    expect(normCdf(-3)).toBeCloseTo(0.0013499, 6)
    for (const p of [1e-6, 0.025, 0.2, 0.5, 0.8, 0.975, 1 - 1e-6]) expect(normCdf(normInv(p))).toBeCloseTo(p, 9)
    expect(normInv(0.975)).toBeCloseTo(1.959964, 6)
  })
  it('regularised incomplete beta and its inverse', () => {
    expect(betaInc(0.5, 2, 2)).toBeCloseTo(0.5, 12)
    expect(betaInc(0.3, 1, 1)).toBeCloseTo(0.3, 12)
    expect(betaInc(0.2, 2, 3)).toBeCloseTo(0.1808, 10) // 1 − (1−x)^4 − 4x(1−x)^3 at x = 0.2
    expect(betaInc(0, 2, 3)).toBe(0)
    expect(betaInc(1, 2, 3)).toBe(1)
    expect(betaInv(betaInc(0.37, 4.5, 7.25), 4.5, 7.25)).toBeCloseTo(0.37, 10)
  })
  it("Student's t CDF", () => {
    expect(tCdf(0, 5)).toBeCloseTo(0.5, 12)
    expect(tCdf(2.015048, 5)).toBeCloseTo(0.95, 5)
    expect(tCdf(-2.570582, 5)).toBeCloseTo(0.025, 5)
  })
})
