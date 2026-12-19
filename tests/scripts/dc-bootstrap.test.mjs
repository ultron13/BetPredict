// Phase 3 (iteration 53): bootstrap ranges for the football model's probabilities
// (scripts/lib/models/dc-bootstrap.mjs) and where they reach: the model file, the forecast and
// a tip's EV. Synthetic league only; nothing is fetched.
import { describe, it, expect } from 'vitest'
import { syntheticLeague, fitDC, dcRates, outcomeProbs } from '../../scripts/lib/models/dixon-coles.mjs'
import { bootstrapFits, outcomeIntervals, MIN_DRAWS, BOOTSTRAP_DRAWS } from '../../scripts/lib/models/dc-bootstrap.mjs'
import { footballModelForecast } from '../../scripts/lib/models/football-model.mjs'
import { poolProbs } from '../../scripts/lib/models/dc-walkforward.mjs'
import { validateModelFile, MODEL_FILE_VERSION } from '../../shared/models/dc-file.mjs'
import { scoreMatrix, clampRho } from '../../shared/models/score-matrix.mjs'
import { tipValue } from '../../shared/value.mjs'

const { matches } = syntheticLeague({ seed: 3, seasons: 2 })
const point = fitDC(matches, { xi: 0.002 })
const refit = (sample) => fitDC(sample, { xi: 0.002, asOf: point.asOf, teams: point.teams })
const boot = bootstrapFits(matches, refit, point, { draws: 40 })
const [H, A] = [point.teams[0], point.teams[5]]
const pointProbs = () => {
  const { lambda, mu, rho } = dcRates(point, H, A)
  return outcomeProbs(scoreMatrix(lambda, mu, clampRho(rho, lambda, mu)))
}

describe('bootstrapFits', () => {
  it('refits on seeded resamples, one compact parameter set per refit in the point fit\'s team order', () => {
    expect(BOOTSTRAP_DRAWS).toBe(100)
    expect(boot).toMatchObject({ method: 'case resampling of the fitted matches', draws: 40, seed: 1 })
    expect(boot.params).toHaveLength(40)
    for (const p of boot.params) {
      expect(p.a).toHaveLength(point.teams.length)
      expect(p.d).toHaveLength(point.teams.length)
      expect([p.i, p.h, p.r, ...p.a, ...p.d].every(Number.isFinite)).toBe(true)
    }
    expect(bootstrapFits(matches, refit, point, { draws: 3 })).toEqual(bootstrapFits(matches, refit, point, { draws: 3 })) // reproducible
    expect(bootstrapFits(matches, refit, point, { draws: 3, seed: 2 }).params).not.toEqual(bootstrapFits(matches, refit, point, { draws: 3 }).params)
  })

  it('skips a refit the fit rejects, and keeps the point value for a team a refit lacks', () => {
    let n = 0
    const flaky = (s) => {
      n++
      if (n === 2) throw new RangeError('no')
      const f = refit(s)
      return { ...f, attack: { ...f.attack, [H]: undefined } }
    }
    const b = bootstrapFits(matches, flaky, point, { draws: 4 })
    expect(b.params).toHaveLength(3)
    expect(b.params.every((p) => p.a[0] === Math.round(point.attack[H] * 1e4) / 1e4)).toBe(true)
  })
})

describe('outcomeIntervals', () => {
  it('gives a 95 % range around the point forecast for each outcome', () => {
    const iv = outcomeIntervals(boot, point.teams, H, A)
    const pt = pointProbs()
    ;['home', 'draw', 'away'].forEach((k, i) => {
      const [lo, hi] = iv[k]
      expect(lo).toBeLessThan(hi)
      expect(lo).toBeGreaterThan(0)
      expect(hi).toBeLessThan(1)
      expect(pt[i]).toBeGreaterThan(lo - 0.02)
      expect(pt[i]).toBeLessThan(hi + 0.02)
    })
  })

  it('is half as wide for the 50/50 blend with the market', () => {
    const plain = outcomeIntervals(boot, point.teams, H, A)
    const market = [0.4, 0.3, 0.3]
    const blended = outcomeIntervals(boot, point.teams, H, A, { market })
    const w = (r) => r[1] - r[0]
    expect(w(blended.home)).toBeCloseTo(w(plain.home) / 2, 3)
    expect(blended.home[0]).toBeCloseTo(poolProbs([plain.home[0], 0, 0], market)[0], 3)
  })

  it('gives none with too few refits or an unknown team', () => {
    expect(outcomeIntervals({ ...boot, params: boot.params.slice(0, MIN_DRAWS - 1) }, point.teams, H, A)).toBeNull()
    expect(outcomeIntervals(boot, point.teams, H, 'Nowhere FC')).toBeNull()
    expect(outcomeIntervals(null, point.teams, H, A)).toBeNull()
  })
})

describe('the ranges in the model file, the forecast and EV', () => {
  const division = (extra = {}) => ({
    fitDate: point.asOf.slice(0, 10), xi: 0.002, matches: matches.length, teams: point.teams,
    intercept: point.intercept, home: point.home, rho: point.rho, attack: point.attack, defence: point.defence,
    verdict: { kind: 'model', text: 'model beats the market', testSeason: 2024, n: 380, skill: 0.01 },
    ...extra,
  })
  const file = (d) => ({ version: MODEL_FILE_VERSION, model: 'dixon-coles', createdAt: '2026-12-19T06:00:00Z', divisions: { E0: d } })

  it('validates the stored refits', () => {
    expect(validateModelFile(file(division({ bootstrap: boot })))).toEqual({ ok: true, errors: [] })
    expect(validateModelFile(file(division({ bootstrap: { ...boot, seed: 'x' } }))).errors).toEqual(['E0: bootstrap must give draws, seed and a list of params'])
    const short = { ...boot, params: [...boot.params.slice(0, 2), { ...boot.params[2], a: boot.params[2].a.slice(1) }] }
    expect(validateModelFile(file(division({ bootstrap: short }))).errors).toEqual(['E0: bootstrap params[2] needs finite i, h, r and one attack and defence value per team'])
  })

  it('puts the ranges and the number of refits in the forecast, and none without refits', () => {
    const fix = { league: 'Premier League', home: H, away: A }
    const resolve = { ...file(division({ bootstrap: boot })) }
    // The synthetic names resolve as the division's own team names; the league names E0.
    const f = footballModelForecast(fix, resolve, point.asOf.slice(0, 10))
    if (!f.probs) throw new Error(f.reason)
    expect(f.meta.draws).toBe(40)
    expect(f.meta.intervals).toEqual(outcomeIntervals(boot, point.teams, H, A))
    const none = footballModelForecast(fix, file(division()), point.asOf.slice(0, 10))
    expect(none.meta.intervals).toBeUndefined()
  })

  it('gives a model-led tip an EV interval and a verdict', () => {
    const intervals = outcomeIntervals(boot, point.teams, H, A)
    const [ph] = pointProbs()
    const m = { home: H, away: A, probs: { home: ph, draw: 0.3, away: 0.2 }, probsSource: 'model', modelInfo: { intervals } }
    const v = tipValue({ odds: 1.2 }, m, 'home')
    expect(v.probInterval).toEqual(intervals.home)
    expect(v.verdict).not.toBe('unrated')
    expect(tipValue({ odds: 1.2 }, { ...m, modelInfo: {} }, 'home').verdict).toBe('unrated')
    expect(tipValue({ odds: 1.2 }, { ...m, modelInfo: { intervals: { home: [0.9, 0.1] } } }, 'home').verdict).toBe('unrated')
  })
})
