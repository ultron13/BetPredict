// A9: calibration. Expected values are worked by hand in the comments.
import { describe, it, expect } from 'vitest'
import {
  pav, fitPlatt, fitBeta, fitIsotonic, powerMap, fitPowerMap, reliabilityBins, ece, murphy,
  walkForward, calibrationMethodFor, oneVsRest, logisticFit, MIN_ISOTONIC, MIN_CALIBRATION,
} from '../../shared/calibration.mjs'
import { partial } from '../fixtures.mjs'

// "Perfectly calibrated" data without randomness: at each forecast p, weight p on y = 1 and
// 1 − p on y = 0, i.e. the outcome frequency equals the forecast exactly.
const GRID = [0.05, 0.15, 0.3, 0.45, 0.5, 0.6, 0.75, 0.9]
const calibrated = (f = (p) => p) => {
  const ps = []; const ys = []; const ws = []
  for (const p of GRID) { ps.push(p, p); ys.push(1, 0); ws.push(f(p), 1 - f(p)) }
  return { ps, ys, ws }
}

describe('ALG-CAL-01 pool-adjacent-violators', () => {
  it('the textbook sequence 1 3 2 4 3 5 → 1, 2.5, 2.5, 3.5, 3.5, 5', () => {
    expect(pav([1, 3, 2, 4, 3, 5])).toEqual([1, 2.5, 2.5, 3.5, 3.5, 5])
  })
  it('monotone input is unchanged; decreasing input pools to its mean; weights count', () => {
    expect(pav([0, 0, 1, 1])).toEqual([0, 0, 1, 1])
    expect(pav([4, 3, 2, 1])).toEqual([2.5, 2.5, 2.5, 2.5])
    // 3 (weight 3) then 1 (weight 1) violate: pooled (9 + 1) / 4 = 2.5.
    expect(pav([3, 1], [3, 1])).toEqual([2.5, 2.5])
  })
  it('isotonic calibration only from MIN_ISOTONIC points', () => {
    expect(MIN_ISOTONIC).toBe(1000)
    const ps = Array.from({ length: 999 }, (_, i) => i / 999)
    expect(fitIsotonic(ps, ps.map((p) => (p > 0.5 ? 1 : 0)))).toBeNull()
    const ps2 = [...ps, 0.9995]
    const iso = fitIsotonic(ps2, ps2.map((p) => (p > 0.5 ? 1 : 0)))
    expect([iso.map(0), iso.map(0.2), iso.map(0.8), iso.map(1)]).toEqual([0, 0, 1, 1])
    expect(iso.map(-1)).toBe(0)
  })
})

describe('ALG-CAL-02 Platt and beta calibration', () => {
  it('Platt on perfectly calibrated data: slope ≈ 1, intercept ≈ 0', () => {
    const { ps, ys, ws } = calibrated()
    const pl = fitPlatt(ps, ys, ws)
    expect(pl.a).toBeCloseTo(1, 6)
    expect(pl.b).toBeCloseTo(0, 6)
    expect(pl.map(0.3)).toBeCloseTo(0.3, 6)
  })
  it('Platt recovers a known distortion: outcomes follow σ(2 · logit p − 0.5)', () => {
    const truth = (p) => 1 / (1 + Math.exp(-(2 * Math.log(p / (1 - p)) - 0.5)))
    const { ps, ys, ws } = calibrated(truth)
    const pl = fitPlatt(ps, ys, ws)
    expect(pl.a).toBeCloseTo(2, 6)
    expect(pl.b).toBeCloseTo(-0.5, 6)
  })
  it('beta calibration on calibrated data: a = b = 1, c = 0', () => {
    const { ps, ys, ws } = calibrated()
    const bc = fitBeta(ps, ys, ws)
    expect([bc.a, bc.b, bc.c].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([1, 1, 0])
    expect(bc.map(0.75)).toBeCloseTo(0.75, 6)
  })
  it('a fit the data cannot identify is refused, not guessed', () => {
    expect(() => logisticFit([{ x: [0, 1], y: 1 }, { x: [0, 1], y: 0 }])).not.toThrow() // ridge keeps it solvable
    expect(() => logisticFit([])).toThrow(RangeError)
  })
})

describe('ALG-CAL-03 reliability, ECE and the Murphy decomposition', () => {
  it('ECE of perfectly calibrated bins is 0', () => {
    expect(ece([{ n: 10, meanP: 0.2, rate: 0.2 }, { n: 30, meanP: 0.7, rate: 0.7 }])).toBe(0)
    // Off by 0.1 in a quarter of the mass and 0.2 in the rest: 0.25 · 0.1 + 0.75 · 0.2 = 0.175.
    expect(ece([{ n: 10, meanP: 0.2, rate: 0.3 }, { n: 30, meanP: 0.7, rate: 0.5 }])).toBeCloseTo(0.175, 12)
    expect(ece([])).toBeNull()
  })
  it('equal-mass bins with Wilson intervals', () => {
    const ps = Array.from({ length: 20 }, (_, i) => (i + 0.5) / 20)
    const ys = ps.map((p) => (p > 0.5 ? 1 : 0))
    const bins = reliabilityBins(ps, ys, { bins: 4 })
    expect(bins.map((b) => b.n)).toEqual([5, 5, 5, 5])
    expect(bins.map((b) => b.rate)).toEqual([0, 0, 1, 1])
    expect(bins[0].meanP).toBeCloseTo(0.125, 12) // (0.025 + … + 0.225) / 5
    expect(bins[0].lo).toBeCloseTo(0, 12)
    expect(bins[0].hi).toBeGreaterThan(0.4) // 0 of 5 is compatible with a lot
    expect(reliabilityBins(ps, ys, { bins: 2, mode: 'width' }).map((b) => b.n)).toEqual([10, 10])
    // Order must not matter: the same pairs shuffled give the same bins.
    const rev = reliabilityBins([...ps].reverse(), [...ys].reverse(), { bins: 4 })
    expect(rev).toEqual(bins)
  })
  it('Brier = reliability − resolution + uncertainty, exactly', () => {
    // Forecast 0.8 four times (3 happen), 0.2 four times (1 happens).
    const ps = [0.8, 0.8, 0.8, 0.8, 0.2, 0.2, 0.2, 0.2]
    const ys = [1, 1, 1, 0, 1, 0, 0, 0]
    const m = murphy(ps, ys)
    const brier = ps.reduce((s, p, i) => s + (p - ys[i]) ** 2, 0) / ps.length
    expect(m.reliability).toBeCloseTo(0.0025, 12) // (0.8 − 0.75)² = 0.0025 in both groups
    expect(m.resolution).toBeCloseTo(0.0625, 12) // (0.75 − 0.5)² = 0.0625
    expect(m.uncertainty).toBe(0.25)
    expect(m.brier).toBeCloseTo(brier, 12) // 0.19
    expect(brier).toBeCloseTo(0.19, 12)
    expect(murphy([], [])).toBeNull()
  })
})

describe('power map', () => {
  it('k = 1 is the identity; k > 1 sharpens; the fitted k on calibrated vectors is ≈ 1', () => {
    expect(powerMap([0.5, 0.3, 0.2], 1).map((x) => Math.round(x * 1e12) / 1e12)).toEqual([0.5, 0.3, 0.2])
    // k = 2: 0.25, 0.09, 0.04 / 0.38.
    expect(powerMap([0.5, 0.3, 0.2], 2)[0]).toBeCloseTo(0.25 / 0.38, 12)
    expect(() => powerMap([0.5, 0.5], 0)).toThrow(RangeError)
    // Outcomes exactly in proportion to a fixed vector (5 : 3 : 2): the log-loss optimum is k = 1.
    const v = [0.5, 0.3, 0.2]
    const outcomes = [0, 0, 0, 0, 0, 1, 1, 1, 2, 2]
    expect(fitPowerMap(outcomes.map(() => v), outcomes).k).toBeCloseTo(1, 4)
  })
})

describe('walk-forward recalibration (no leakage)', () => {
  it('chooses none / Platt / isotonic by sample size', () => {
    expect([0, MIN_CALIBRATION - 1, MIN_CALIBRATION, MIN_ISOTONIC - 1, MIN_ISOTONIC].map(calibrationMethodFor)).toEqual(['none', 'none', 'platt', 'platt', 'isotonic'])
  })
  it('each forecast is mapped only with forecasts settled strictly before it', () => {
    // 150 overconfident forecasts: says 0.9 but happens 60 % of the time, at times 0..149.
    const items = Array.from({ length: 150 }, (_, i) => ({ t: i, p: i % 2 ? 0.9 : 0.1, y: i % 2 ? (i % 10 < 6 ? 1 : 0) : (i % 10 < 4 ? 1 : 0) }))
    const out = walkForward(items)
    expect(out.slice(0, MIN_CALIBRATION).every((x) => x.method === 'none' && x.calibrated === x.p)).toBe(true)
    expect(out[MIN_CALIBRATION].method).toBe('platt')
    expect(out.at(-1).calibrated).toBeLessThan(0.9) // pulled in toward what happened
    // Changing a later outcome cannot change an earlier calibrated value.
    const changed = walkForward(items.map((x) => (x.t === 149 ? { ...x, y: 1 - x.y } : x)))
    expect(changed.slice(0, 149).map((x) => x.calibrated)).toEqual(out.slice(0, 149).map((x) => x.calibrated))
    // Ties are not "earlier": two items at the same time do not train each other.
    const tie = walkForward([{ t: 1, p: 0.5, y: 1 }, { t: 1, p: 0.5, y: 0 }], { minTrain: 1 })
    expect(tie.every((x) => x.method === 'none')).toBe(true)
  })
  it('one-vs-rest pairs from 1X2 vectors', () => {
    expect(oneVsRest([[0.5, 0.3, 0.2], [0.6, 0.4]], [1, 0])).toEqual({ ps: [0.5, 0.3, 0.2, 0.6, 0.4], ys: [0, 1, 0, 1, 0] })
  })
})

describe('stats: calibration report of the frozen forecasts', () => {
  it('counts always; bins, ECE and Murphy only from 30 outcome probabilities', async () => {
    const { calibrationReport, MIN_RELIABILITY_POINTS } = await import('../../scripts/lib/stats.mjs')
    expect(MIN_RELIABILITY_POINTS).toBe(30)
    expect(calibrationReport([[0.5, 0.3, 0.2]], [0])).toEqual({ forecasts: 1, points: 3, bins: null, ece: null, murphy: null, recalibration: 'none' })
    // Ten identical forecasts (0.5, 0.3, 0.2) with outcomes 5 : 3 : 2: perfectly calibrated.
    const v = [0.5, 0.3, 0.2]
    const outcomes = [0, 0, 0, 0, 0, 1, 1, 1, 2, 2]
    const r = calibrationReport(outcomes.map(() => v), outcomes)
    expect(r).toMatchObject({ forecasts: 10, points: 30, recalibration: 'none' })
    expect(r.ece).toBeCloseTo(0, 12)
    expect(r.murphy.reliability).toBeCloseTo(0, 12)
    expect(r.bins.reduce((s, b) => s + b.n, 0)).toBe(30)
    const r12 = (x) => Math.round(x * 1e12) / 1e12
    expect(r.bins.map((b) => [b.n, r12(b.meanP), r12(b.rate)])).toEqual([[10, 0.2, 0.2], [10, 0.3, 0.3], [10, 0.5, 0.5]]) // ties kept together
  })
  it('forecastScores reports calibration per forecaster', async () => {
    const { forecastScores } = await import('../../scripts/lib/stats.mjs')
    const m = (score, probs) => ({ result: { score }, forecasts: { market: { probs, commenceAt: '2026-12-04T15:00:00Z', createdAt: '2026-12-04T10:00:00Z' } } })
    const out = forecastScores([m('2-0', [0.5, 0.3, 0.2]), m('1-1', [0.5, 0.3, 0.2])].map((x) => partial(x)))
    expect(out).toMatchObject({ calibration: { market: { forecasts: 2, points: 6, bins: null }, model: { forecasts: 0, points: 0 } } })
  })
})
