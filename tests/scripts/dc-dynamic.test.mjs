// M-32: dynamic (score-driven) team strengths as a challenger to time-decayed Dixon–Coles.
// Synthetic leagues only (TEST.md M32-1..3).
import { describe, it, expect } from 'vitest'
import { syntheticLeague } from '../../scripts/lib/models/dixon-coles.mjs'
import { filterStrengths, dynamicForecaster, compareDynamic, adoptDynamic, dynamicFit, KAPPA_GRID, poissonDraw, simulateScores } from '../../scripts/lib/models/dc-dynamic.mjs'
import { mulberry32 } from '../../scripts/lib/models/dixon-coles.mjs'
import { clampRho, rhoBounds } from '../../shared/models/score-matrix.mjs'
import { partial } from '../fixtures.mjs'

/** @type {(opts: Parameters<typeof syntheticLeague>[0]) => import('../../scripts/lib/models/dc-walkforward.mjs').WfGame[]} */
const games = (opts) => syntheticLeague(opts).matches.map((m) => ({ id: `${m.date} ${m.home} ${m.away}`, kickoff: `${m.date}T15:00:00Z`, closing: null, closingSource: null, ...m }))

describe('the filter (M32-1)', () => {
  it('moves strengths by κ times the goal surprise, in the right direction', () => {
    const g = [{ home: 'A', away: 'B', hg: 4, ag: 0, kickoff: '2025-01-01T15:00:00Z' }]
    const s = filterStrengths(g, { intercept: 0, home: 0 }, 0.1) // λ = μ = 1 at the start
    expect(s.attack.A).toBeCloseTo(0.3, 12) // 0.1 × (4 − 1)
    expect(s.defence.B).toBeCloseTo(0.3, 12) // B conceded more than expected
    expect(s.attack.B).toBeCloseTo(-0.1, 12)
    expect(s.defence.A).toBeCloseTo(-0.1, 12)
    expect(KAPPA_GRID.every((k) => k > 0)).toBe(true)
  })

  it('forecasts from matches before the game\'s day only, and abstains with too little history', () => {
    const gs = games({ seed: 4, seasons: 2 })
    const f = dynamicForecaster({ kappa: 0.02 })
    const target = gs[600]
    const history = gs.filter((g) => g.kickoff < target.kickoff)
    const out = f(target, history)
    expect(out.probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9)
    expect(out.asOf < target.kickoff.slice(0, 10)).toBe(true)
    // Adding later results to the history does not change the forecast.
    expect(dynamicForecaster({ kappa: 0.02 })(target, gs.filter((g) => g.kickoff.slice(0, 10) < target.kickoff.slice(0, 10)))).toEqual(out)
    expect(dynamicForecaster()(gs[5], gs.slice(0, 5))).toBeNull()
  })

  it('a publishable fit has globals and filtered strengths for every team', () => {
    const fit = dynamicFit(games({ seed: 4, seasons: 1 }), 0.02)
    expect(fit.teams).toHaveLength(20)
    expect(Object.keys(fit.attack)).toHaveLength(20)
    expect(Number.isFinite(fit.home)).toBe(true)
  })

  it('ρ is clamped into its admissible range only at forecast time', () => {
    const [lo] = rhoBounds(5.4, 1.3)
    expect(clampRho(-0.2, 5.4, 1.3)).toBe(lo)
    expect(clampRho(-0.05, 1.4, 1.1)).toBe(-0.05)
  })
})

describe('the challenger against tuned ξ (M32-2)', { timeout: 300_000 }, () => {
  const change = compareDynamic(games({ seed: 21, seasons: 3, change: { team: 'T00', from: 2, attack: 0.6 } }), { xi: 0 })
  const changeTuned = compareDynamic(games({ seed: 21, seasons: 3, change: { team: 'T00', from: 2, attack: 0.6 } }), { xi: 0.002 })
  const stable = compareDynamic(games({ seed: 21, seasons: 3 }), { xi: 0.002 })

  it('after a team\'s strength changes, the dynamic model beats static ξ = 0 and the tuned ξ', () => {
    expect(change.test.model.logLoss).toBeLessThan(change.test.market.logLoss) // "market" = the static model here
    expect(changeTuned.test.model.logLoss).toBeLessThan(changeTuned.test.market.logLoss)
    expect(KAPPA_GRID).toContain(change.kappa)
  })

  it('is adopted only when it wins significantly: here neither run is significant over one season', () => {
    expect(change.adopt).toBe(false)
    expect(stable.adopt).toBe(false)
    expect(stable.test.model.logLoss).toBeGreaterThan(stable.test.market.logLoss) // nothing to track: static is better
    expect(adoptDynamic(partial({ dm: { p: 0.01 }, skill: { logLoss: 0.01 } }))).toBe(true)
    expect(adoptDynamic(partial({ dm: { p: 0.01 }, skill: { logLoss: -0.01 } }))).toBe(false)
    expect(adoptDynamic(partial({ dm: { p: 0.2 }, skill: { logLoss: 0.01 } }))).toBe(false)
    expect(adoptDynamic(partial({ dm: null, skill: { logLoss: 0.01 } }))).toBe(false)
  })

  it('needs two seasons', () => {
    expect(() => compareDynamic(games({ seed: 2, seasons: 1 }), { xi: 0 })).toThrow(/two seasons/)
  })
})

// Iteration 66: the dynamic challenger's bootstrap simulates seasons instead of resampling matches.
describe('parametric bootstrap samples', () => {
  it('poissonDraw has the asked mean', () => {
    const rng = mulberry32(7)
    const n = 20_000
    let sum = 0
    for (let i = 0; i < n; i++) sum += poissonDraw(1.4, rng)
    expect(sum / n).toBeCloseTo(1.4, 1)
    expect(poissonDraw(0, rng)).toBe(0)
  })

  it('keeps every fixture once, in kickoff order, with drawn scores; seeded, so reproducible', () => {
    const games = [
      { kickoff: '2026-01-03T15:00:00Z', home: 'B', away: 'A', hg: 0, ag: 0, extra: 1 },
      { kickoff: '2026-01-01T15:00:00Z', home: 'A', away: 'B', hg: 9, ag: 9, extra: 2 },
      { kickoff: '2026-01-02T15:00:00Z', home: 'C', away: 'A', hg: 0, ag: 0, extra: 3 },
    ]
    const g = { intercept: 0.2, home: 0.25 }
    const sim = simulateScores(games, g, 0.04, mulberry32(1))
    expect(sim.map((x) => [x.kickoff, x.home, x.away, x.extra])).toEqual([...games].sort((a, b) => a.kickoff.localeCompare(b.kickoff)).map((x) => [x.kickoff, x.home, x.away, x.extra]))
    for (const x of sim) for (const k of [x.hg, x.ag]) expect(Number.isInteger(k) && k >= 0).toBe(true)
    expect(simulateScores(games, g, 0.04, mulberry32(1))).toEqual(sim)
    expect(games[1].hg).toBe(9) // the input is not changed
  })

  it('a simulated league scores about as the globals say', () => {
    const { matches } = syntheticLeague({ seed: 3 })
    const games = matches.map((m) => ({ kickoff: m.date, home: m.home, away: m.away, hg: m.hg, ag: m.ag }))
    const sim = simulateScores(games, { intercept: 0.1, home: 0.3 }, 0.02, mulberry32(2))
    const meanHome = sim.reduce((a, x) => a + x.hg, 0) / sim.length
    const meanAway = sim.reduce((a, x) => a + x.ag, 0) / sim.length
    expect(meanHome).toBeGreaterThan(meanAway) // home advantage
    expect(meanHome).toBeCloseTo(Math.exp(0.4), 0)
  })
})
