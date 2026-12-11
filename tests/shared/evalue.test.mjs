// M-30: the live e-value monitor (Henzi & Ziegel) and the gate that reads it.
import { describe, it, expect } from 'vitest'
import { brierLoss, eProcess, THRESHOLD, LAMBDA_MAX } from '../../shared/models/evalue.mjs'
import { monitorModel } from '../../scripts/lib/models/model-monitor.mjs'
import { footballModelForecast } from '../../scripts/lib/models/football-model.mjs'
import { MODEL_FILE_VERSION } from '../../shared/models/dc-file.mjs'

/** Deterministic uniform numbers (mulberry32). */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** A plausible 1X2 truth: home 0.25–0.65, draw 0.2–0.3, the rest away. */
function truth(r) {
  const h = 0.25 + 0.4 * r()
  const d = 0.2 + 0.1 * r()
  return [h, d, 1 - h - d]
}
const draw = (p, r) => { const u = r(); return u < p[0] ? 0 : u < p[0] + p[1] ? 1 : 2 }

/** Share of `runs` sequences of `n` matches on which the e-process reaches 20. */
function rejectionRate(runs, n, make) {
  let hits = 0
  for (let k = 0; k < runs; k++) {
    const r = rng(1000 + k)
    const diffs = []
    for (let t = 0; t < n; t++) {
      const p = truth(r)
      const { model, market } = make(p, r)
      const o = draw(p, r)
      diffs.push(brierLoss(model, o) - brierLoss(market, o))
    }
    if (eProcess(diffs).rejected) hits++
  }
  return hits / runs
}

describe('e-process (M30-1)', () => {
  it('Brier loss and the bounds that keep every e-value positive', () => {
    expect(brierLoss([1, 0, 0], 0)).toBe(0)
    expect(brierLoss([0, 0, 1], 0)).toBe(2)
    expect(brierLoss([0.5, 0.3, 0.2], 1)).toBeCloseTo(0.25 + 0.49 + 0.04, 12)
    expect(THRESHOLD).toBe(20)
    expect(LAMBDA_MAX).toBeLessThan(0.5)
    expect(eProcess([2, 2, 2]).e).toBeGreaterThan(0)
    expect(eProcess(Array(50).fill(-2)).e).toBeGreaterThan(0)
    expect(() => eProcess([2.5])).toThrow(/\[-2, 2\]/)
    expect(eProcess([])).toEqual({ e: 1, max: 1, n: 0, rejectedAt: null, rejected: false })
  })

  it('bets nothing on the first match and only on evidence after it (predictable)', () => {
    expect(eProcess([2]).e).toBe(1) // the first fraction comes from the prior alone: mean 0
    const a = eProcess([0.5, 0.5, 2]).e
    const b = eProcess([0.5, 0.5, -2]).e
    expect(eProcess([0.5, 0.5]).e).toBeGreaterThan(1)
    expect(a).toBeGreaterThan(b)
  })

  it('false-alarm rate ≤ α at the H0 boundary: model and market equally good, 1000 runs of 300 matches', () => {
    // model = truth shifted one way, market the same amount the other way: equal expected Brier.
    const rate = rejectionRate(1000, 300, (p) => {
      const s = 0.06
      return { model: [p[0] + s, p[1], p[2] - s], market: [p[0] - s, p[1], p[2] + s] }
    })
    expect(rate).toBeLessThanOrEqual(0.05)
  })

  it('never alarms when the model is the better forecaster (inside H0)', () => {
    const rate = rejectionRate(300, 300, (p, r) => {
      const e = 0.08 * (r() - 0.5)
      return { model: p, market: [p[0] + e, p[1], p[2] - e] }
    })
    expect(rate).toBeLessThanOrEqual(0.01)
  })

  it('catches a clearly worse model: market = truth, model = flat 1/3s, in 9 of 10 runs within 400 matches', () => {
    const rate = rejectionRate(200, 400, (p) => ({ model: [1 / 3, 1 / 3, 1 / 3], market: p }))
    expect(rate).toBeGreaterThanOrEqual(0.9)
  })
})

// ---------------------------------------------------------------------------
const divE0 = { fitDate: '2026-12-07', xi: 0.002, matches: 1100, teams: ['Arsenal', 'Chelsea'], intercept: 0.1, home: 0.25, rho: -0.08, attack: { Arsenal: 0.3, Chelsea: 0 }, defence: { Arsenal: -0.2, Chelsea: 0.05 }, verdict: { kind: 'model', text: 'model beats the market', testSeason: 2025, n: 380, skill: 0.01 } }
const fileE0 = () => ({ version: MODEL_FILE_VERSION, model: 'dixon-coles', createdAt: '2026-12-08T00:00:00Z', source: 'football-data.co.uk', divisions: { E0: { ...divE0 } } })
const settled = (i, { model = [0.6, 0.25, 0.15], market = [0.2, 0.3, 0.5], score = '0-2', fitDate = '2026-12-07', made = '2026-12-09T06:00:00Z', kick = `2026-12-09T${String(10 + (i % 10)).padStart(2, '0')}:00:00Z` } = {}) => ({
  id: `m${i}`, home: `H${i}`, away: `A${i}`, kickoffUtc: kick,
  modelInfo: { div: 'E0', fitDate },
  forecasts: { model: { probs: model, createdAt: made }, market: { probs: market, createdAt: made, commenceAt: kick } },
  result: { score },
})
const slateOf = (date, matches) => ({ slateDate: date, sports: [{ key: 'football', matches }] })

describe('monitorModel and the gate (M30-2)', () => {
  it('counts settled matches with both forecasts made before kick-off, under the current fit, each once', () => {
    const ok = Array.from({ length: 5 }, (_, i) => settled(i))
    const skipped = [
      settled(10, { fitDate: '2026-11-30' }), // an earlier fit
      settled(11, { score: null }), // not settled
      settled(12, { made: '2026-12-09T23:00:00Z' }), // made after kick-off
      { ...settled(13), forecasts: { model: { probs: [0.5, 0.3, 0.2] } } }, // no market
      { ...settled(14), modelInfo: undefined }, // no model provenance
    ]
    const mon = monitorModel([slateOf('2026-12-09', [...ok, ...skipped]), slateOf('2026-12-10', ok)], fileE0())
    expect(mon.E0.n).toBe(5)
    expect(mon.E0.e).toBeGreaterThan(1) // the model put 15 % on what happened, the market 50 %
    expect(monitorModel([], null)).toEqual({})
  })

  it('trips once the market has clearly beaten the model, and the gate then stays off with the reason', () => {
    const many = Array.from({ length: 120 }, (_, i) => settled(i, { kick: `2026-12-${String(8 + Math.floor(i / 20)).padStart(2, '0')}T${String(10 + (i % 10)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00Z` }))
    const model = fileE0()
    model.monitor = monitorModel([slateOf('2026-12-09', many)], model)
    expect(model.monitor.E0.tripped).toBe(true)
    expect(model.monitor.E0.rejectedAt).toBeLessThan(120)
    const fix = { home: 'Arsenal', away: 'Chelsea', league: 'Premier League' }
    const r = footballModelForecast(fix, model, '2026-12-11')
    expect(r.probs).toBeNull()
    expect(r.reason).toMatch(/closing market beat it \(live e-value \d+\.\d ≥ 20, α = 5 %\); it returns with the next fit/)
    delete model.monitor
    expect(footballModelForecast(fix, model, '2026-12-11').probs).not.toBeNull()
    model.monitor = { E0: { unavailable: true } }
    expect(footballModelForecast(fix, model, '2026-12-11').reason).toMatch(/live monitor could not be read/)
    model.monitor = { E0: { n: 3, e: 2, max: 2.5, tripped: false } }
    expect(footballModelForecast(fix, model, '2026-12-11').probs).not.toBeNull()
  })
})
