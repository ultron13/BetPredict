// M-31: the 50/50 model–market pool as a backtest candidate, its verdict and its gate.
// Synthetic league only (TEST.md M31-1..3).
import { describe, it, expect } from 'vitest'
import { syntheticLeague, dcRates, outcomeProbs } from '../../scripts/lib/models/dixon-coles.mjs'
import { scoreMatrix } from '../../shared/models/score-matrix.mjs'
import { toGames, backtestDivision, poolForecaster, poolProbs, POOL_WEIGHT } from '../../scripts/lib/models/dc-walkforward.mjs'
import { footballModelForecast } from '../../scripts/lib/models/football-model.mjs'
import { buildSlate } from '../../scripts/lib/slate.mjs'
import { validateModelFile, MODEL_FILE_VERSION } from '../../shared/models/dc-file.mjs'

/** Rows with closing odds from the true model, noise of size `noise`, and a 4 % margin. */
function rows({ seed = 3, seasons = 3, noise = 0 } = {}) {
  const { matches, truth } = syntheticLeague({ seed, seasons })
  let s = seed * 7919 + 1
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  return matches.map((m) => {
    const { lambda, mu, rho } = dcRates(truth, m.home, m.away)
    const q = outcomeProbs(scoreMatrix(lambda, mu, rho)).map((x) => x * Math.exp(noise * (rnd() - 0.5)))
    const z = q.reduce((a, b) => a + b, 0)
    const [home, draw, away] = q.map((x) => 1 / ((x / z) * 1.04))
    return { div: 'E0', date: m.date, time: '15:00', home: m.home, away: m.away, hg: m.hg, ag: m.ag, closing: { home, draw, away } }
  })
}

// The stand-in forecasters below ignore the game, so an empty one stands for any.
const GAME = /** @type {import('../../scripts/lib/models/dc-walkforward.mjs').WfGame} */ ({})

describe('the pool forecaster (M31-1)', () => {
  it('is the equal-weight average, needs both forecasts, and is known when the later one is', () => {
    expect(POOL_WEIGHT).toBe(0.5)
    expect(poolProbs([0.6, 0.2, 0.2], [0.4, 0.4, 0.2])).toEqual([0.5, 0.30000000000000004, 0.2])
    const a = () => ({ probs: [0.6, 0.2, 0.2], asOf: '2026-01-01T00:00:00Z' })
    const b = () => ({ probs: [0.2, 0.2, 0.6], asOf: '2026-01-02T00:00:00Z' })
    expect(poolForecaster(a, b)(GAME, [])).toEqual({ probs: [0.4, 0.2, 0.4], asOf: '2026-01-02T00:00:00Z' })
    expect(poolForecaster(() => null, b)(GAME, [])).toBeNull()
    expect(poolForecaster(a, () => null)(GAME, [])).toBeNull()
  })
})

describe('the pool in the backtest (M31-2)', { timeout: 180_000 }, () => {
  const runs = Object.fromEntries([0, 0.4, 2.5].map((noise) => [noise, backtestDivision(toGames(rows({ noise })), { grid: [0.002] })]))

  it('is scored on exactly the matches the model is, against the same market', () => {
    for (const r of Object.values(runs)) {
      expect(r.pool.n).toBe(r.test.n)
      expect(r.pool.market.logLoss).toBeCloseTo(r.test.market.logLoss, 12)
    }
  })

  it('is never worse than the worse of its parts (log loss is convex)', () => {
    for (const r of Object.values(runs)) {
      expect(r.pool.model.logLoss).toBeLessThanOrEqual(Math.max(r.test.model.logLoss, r.test.market.logLoss))
      expect(r.pool.model.logLoss).toBeLessThanOrEqual((r.test.model.logLoss + r.test.market.logLoss) / 2 + 1e-12)
    }
  })

  it('beats both parts when the market is a little noisy (errors of similar size)', () => {
    const r = runs[0.4]
    expect(r.pool.model.logLoss).toBeLessThan(r.test.model.logLoss)
    expect(r.pool.model.logLoss).toBeLessThan(r.test.market.logLoss)
  })
})

// ---------------------------------------------------------------------------
const division = (kind, poolKind) => ({
  fitDate: '2026-12-07', xi: 0.002, matches: 1100, teams: ['Arsenal', 'Man United'], intercept: 0.1, home: 0.25, rho: -0.08,
  attack: { Arsenal: 0.3, 'Man United': 0 }, defence: { Arsenal: -0.2, 'Man United': 0.05 },
  verdict: { kind, text: `${kind}…`, testSeason: 2025, n: 380, skill: 0.004, ...(poolKind ? { pool: { kind: poolKind, text: 'the 50/50 model–market blend beats the market…', n: 380, skill: 0.011 } } : {}) },
})
const fileWith = (d) => ({ version: MODEL_FILE_VERSION, model: 'dixon-coles', createdAt: '2026-12-08T00:00:00Z', source: 'Results and closing odds: football-data.co.uk', divisions: { E0: d } })
const fix = { slug: 'arsenal-vs-manchester-united', home: 'Arsenal', away: 'Manchester United', kickoff: '17:30', league: 'Premier League', link: 'https://example.test/a' }
const market = { home: 0.4, draw: 0.3, away: 0.3 }

describe('the pool\'s verdict and gate (M31-3)', () => {
  it('the model file may carry the pool verdict; a bad one is rejected', () => {
    expect(validateModelFile(fileWith(division('market', 'model'))).ok).toBe(true)
    const bad = fileWith(division('market', 'model'))
    bad.divisions.E0.verdict.pool.kind = 'great'
    expect(validateModelFile(bad).errors.join()).toMatch(/pool verdict kind/)
  })

  it('a "model" pool verdict publishes the 50/50 blend, only for a match with a market price', () => {
    const f = fileWith(division('market', 'model'))
    const dc = footballModelForecast(fix, fileWith(division('model')), '2026-12-11').probs
    const r = footballModelForecast(fix, f, '2026-12-11', { marketProbs: market })
    expect(r.probs.home).toBeCloseTo((dc.home + market.home) / 2, 12)
    expect(r.probs.away).toBeCloseTo((dc.away + market.away) / 2, 12)
    expect(r.meta).toMatchObject({ blend: 0.5, skill: 0.011, n: 380 })
    expect(footballModelForecast(fix, f, '2026-12-11').reason).toMatch(/only its 50\/50 blend with the market beat the market, and this match has no market price/)
  })

  it('the model\'s own "model" verdict wins over the pool; a pool that did not win keeps the model off', () => {
    const own = footballModelForecast(fix, fileWith(division('model', 'model')), '2026-12-11', { marketProbs: market })
    expect(own.meta.blend).toBeUndefined()
    expect(footballModelForecast(fix, fileWith(division('market', 'none')), '2026-12-11', { marketProbs: market }).probs).toBeNull()
  })

  it('on the slate the market keeps the headline and the blend is the stored model forecast', () => {
    const now = new Date('2026-12-11T06:01:00Z')
    const ex = { probs: market, market: { method: 'power' }, tips: [], home: 'Arsenal', away: 'Manchester United', league: 'Premier League' }
    const s = buildSlate({ dateISO: '2026-12-11', fixturesBySport: { football: [fix] }, extras: { football: new Map([['k', ex]]) }, providers: {}, startedAt: now.toISOString(), now, model: fileWith(division('market', 'model')) })
    const m = s.sports[0].matches[0]
    expect(m.probsSource).toBe('market')
    expect(m.probs).toEqual(market)
    expect(m.modelInfo.blend).toBe(0.5)
    expect(m.forecasts.model.probs[0]).toBeGreaterThan(market.home) // halfway to the model's stronger Arsenal
  })
})
