// I-06 (PROMPT_IMPROVE.md): the open algorithm tests that need no download. A synthetic
// league from a seeded generator stands in for football-data.co.uk (A6 waits on the user).
import { describe, it, expect } from 'vitest'
import { fitDC, dcRates, outcomeProbs, mulberry32, poissonSample, syntheticLeague } from '../../scripts/lib/models/dixon-coles.mjs'
import { walkForwardBacktest, LeakageError } from '../../scripts/lib/backtest.mjs'
import { scoreMatrix, rhoBounds } from '../../shared/models/score-matrix.mjs'

const sum = (xs) => xs.reduce((s, x) => s + x, 0)

describe('the seeded generator', () => {
  it('is reproducible and draws Poisson counts with the right mean', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    const r = mulberry32(1)
    const xs = Array.from({ length: 20000 }, () => poissonSample(1.4, r))
    expect(sum(xs) / xs.length).toBeCloseTo(1.4, 1)
    expect(xs.every((x) => Number.isInteger(x) && x >= 0)).toBe(true)
  })

  it('builds 20 teams × 3 seasons of double round-robins with known parameters', () => {
    const lg = syntheticLeague({ seed: 11, teams: 20, seasons: 3, home: 0.25 })
    expect(lg.matches).toHaveLength(20 * 19 * 3)
    expect(lg.truth.home).toBe(0.25)
    expect(Math.abs(sum(Object.values(lg.truth.attack)))).toBeLessThan(1e-12)
    expect(lg.matches[0]).toMatchObject({ home: expect.any(String), away: expect.any(String), date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })
})

describe('ALG-FIT fitted Dixon–Coles', () => {
  it('ALG-FIT-01 ★ recovers home advantage 0.25 within ±0.06 on a synthetic league; Σα = 0; under 2 s', () => {
    // Several seeds, so the bound is not a lucky draw (standard error of γ here ≈ 0.04).
    for (const seed of [11, 12, 13]) {
      const lg = syntheticLeague({ seed, teams: 20, seasons: 3, home: 0.25, rho: -0.08 })
      const t0 = performance.now()
      const fit = fitDC(lg.matches)
      const ms = performance.now() - t0
      expect(fit.converged).toBe(true)
      expect(Math.abs(fit.home - 0.25)).toBeLessThanOrEqual(0.06)
      expect(Math.abs(sum(Object.values(fit.attack)))).toBeLessThan(1e-9)
      expect(ms).toBeLessThan(2000)
      // the team strengths are recovered, not just γ
      const err = Object.keys(lg.truth.attack).map((t) => Math.abs(fit.attack[t] - lg.truth.attack[t]))
      expect(sum(err) / err.length).toBeLessThan(0.12)
      // ρ stays inside its valid range and has the sign of the generating value
      expect(fit.rho).toBeLessThan(0.02)
      expect(fit.rho).toBeGreaterThanOrEqual(-0.2)
    }
  })

  it('ALG-FIT-01 the fit prices a match through the shared score matrix', () => {
    const lg = syntheticLeague({ seed: 11 })
    const fit = fitDC(lg.matches)
    const [h, a] = Object.keys(fit.attack)
    const { lambda, mu, rho } = dcRates(fit, h, a)
    expect(lambda).toBeGreaterThan(0)
    expect(mu).toBeGreaterThan(0)
    const [lo, hi] = rhoBounds(lambda, mu)
    expect(rho).toBeGreaterThanOrEqual(lo)
    expect(rho).toBeLessThanOrEqual(hi)
    const probs = outcomeProbs(scoreMatrix(lambda, mu, rho))
    expect(sum(probs)).toBeCloseTo(1, 9)
    expect(probs[0]).toBeGreaterThan(0)
    expect(() => dcRates(fit, h, 'Nobody FC')).toThrow(/Nobody FC/)
  })

  it('ALG-FIT-02 ξ = 0 is the unweighted fit; a larger ξ moves a team toward its recent form', () => {
    // Team T00's attack jumps from 0 to +0.6 in the last season.
    const lg = syntheticLeague({ seed: 21, teams: 20, seasons: 3, change: { team: 'T00', from: 2, attack: 0.6 } })
    const asOf = lg.matches.at(-1).date
    const flat = fitDC(lg.matches)
    const xi0 = fitDC(lg.matches, { xi: 0, asOf })
    expect(xi0.home).toBeCloseTo(flat.home, 12)
    for (const t of Object.keys(flat.attack)) expect(xi0.attack[t]).toBeCloseTo(flat.attack[t], 12)
    expect(xi0.rho).toBeCloseTo(flat.rho, 10)
    const recent = fitDC(lg.matches, { xi: 0.005, asOf })
    expect(recent.attack.T00).toBeGreaterThan(xi0.attack.T00)
    expect(Math.abs(recent.attack.T00 - 0.6)).toBeLessThan(Math.abs(xi0.attack.T00 - 0.6))
    // a weight never comes from a match after the fit date
    expect(() => fitDC(lg.matches, { xi: 0.005, asOf: lg.matches[10].date })).toThrow(/after/)
  })

  it('M33-3 a ridge fit converges in as few sweeps as a plain one, to the same rates', () => {
    const lg = syntheticLeague({ seed: 5, seasons: 3 })
    const plain = fitDC(lg.matches, { xi: 0.002 })
    const ridged = fitDC(lg.matches, { xi: 0.002, ridge: 2 })
    expect(ridged.iterations).toBeLessThan(plain.iterations * 2)
    expect(Math.abs(ridged.home - plain.home)).toBeLessThan(0.01)
  })

  it('ALG-FIT-03 a promoted team with no history gets finite, shrunk ratings from the ridge prior', () => {
    const lg = syntheticLeague({ seed: 31 })
    // Promoted: no match at all, and one with two heavy defeats only.
    const two = [
      { date: lg.matches.at(-1).date, home: 'Promoted B', away: 'T01', hg: 0, ag: 4 },
      { date: lg.matches.at(-1).date, home: 'T02', away: 'Promoted B', hg: 3, ag: 0 },
    ]
    const prior = { 'Promoted A': { attack: -0.2, defence: 0.2 }, 'Promoted B': { attack: -0.2, defence: 0.2 } }
    const fit = fitDC([...lg.matches, ...two], { ridge: 2, teams: ['Promoted A'], prior })
    // no history: exactly the prior, moved only by the sum-to-zero shift
    expect(Number.isFinite(fit.attack['Promoted A'])).toBe(true)
    expect(fit.attack['Promoted A'] - fit.shift.attack).toBeCloseTo(-0.2, 6)
    expect(fit.defence['Promoted A'] - fit.shift.defence).toBeCloseTo(0.2, 6)
    // two goalless matches: the unpenalised attack runs off to −∞; the ridge keeps it finite
    expect(Number.isFinite(fit.attack['Promoted B'])).toBe(true)
    expect(fit.attack['Promoted B']).toBeLessThan(fit.attack['Promoted A'])
    expect(fit.attack['Promoted B']).toBeGreaterThan(-3)
    const bare = fitDC([...lg.matches, ...two], { ridge: 0, maxIter: 200 })
    expect(bare.attack['Promoted B'] < -5 || bare.converged === false).toBe(true)
    // the established teams barely move
    expect(Math.abs(fit.home - fitDC(lg.matches).home)).toBeLessThan(0.02)
  })

  it('rejects input it cannot use', () => {
    expect(() => fitDC([])).toThrow(/no matches/)
    expect(() => fitDC([{ date: '2026-01-01', home: 'A', away: 'B', hg: -1, ag: 0 }])).toThrow(/goals/)
    expect(() => fitDC([{ date: 'soon', home: 'A', away: 'B', hg: 1, ag: 0 }])).toThrow(/date/)
    expect(() => fitDC([{ date: '2026-01-01', home: 'A', away: 'A', hg: 1, ag: 0 }])).toThrow(/itself/)
  })
})

describe('ALG-BT backtest harness', () => {
  const lg = syntheticLeague({ seed: 41, seasons: 1 })
  // Kick-offs at 15:00 UTC on the match date; the outcome 0 home, 1 draw, 2 away.
  const games = lg.matches.map((m, i) => ({ id: `g${i}`, kickoff: `${m.date}T15:00:00.000Z`, ...m }))
  const marketOf = (g) => {
    const t = lg.truth
    const m = scoreMatrix(Math.exp(t.home + t.attack[g.home] + t.defence[g.away]), Math.exp(t.attack[g.away] + t.defence[g.home]), t.rho)
    return { probs: outcomeProbs(m), asOf: `${g.date}T14:00:00.000Z` }
  }

  it('ALG-BT-01 ★ an input timestamped after kick-off makes the harness throw', () => {
    const late = (g) => ({ ...marketOf(g), asOf: `${g.date}T15:00:01.000Z` })
    expect(() => walkForwardBacktest(games, { model: late, market: marketOf })).toThrow(LeakageError)
    expect(() => walkForwardBacktest(games, { model: marketOf, market: late })).toThrow(/after kick-off/)
    // an input without a timestamp cannot be checked, so it is refused too
    // @ts-expect-error: a forecast without its as-of time, on purpose
    expect(() => walkForwardBacktest(games, { model: (g) => ({ probs: marketOf(g).probs }), market: marketOf })).toThrow(LeakageError)
    // the model only ever sees results from before the match
    const seen = []
    walkForwardBacktest(games.slice(0, 40), {
      model: (g, history) => { seen.push(history.every((h) => h.kickoff < g.kickoff)); return marketOf(g) },
      market: marketOf,
    })
    expect(seen.every(Boolean)).toBe(true)
  })

  it('ALG-BT-02 the market against itself: skill 0, Diebold–Mariano not significant', () => {
    const r = walkForwardBacktest(games, { model: marketOf, market: marketOf })
    expect(r.n).toBe(games.length)
    expect(r.skill).toEqual({ logLoss: 0, rps: 0, brier: 0 })
    expect(r.dm.p).toBeGreaterThan(0.05)
    expect(r.model.logLoss).toBeCloseTo(r.market.logLoss, 12)
    // a noisier copy of the market is worse, and the test sees it
    const rng = mulberry32(5)
    const noisy = (g) => {
      const p = marketOf(g).probs.map((x) => x * Math.exp(0.8 * (rng() - 0.5)))
      const s = sum(p)
      return { probs: p.map((x) => x / s), asOf: marketOf(g).asOf }
    }
    const worse = walkForwardBacktest(games, { model: noisy, market: marketOf })
    expect(worse.skill.logLoss).toBeLessThan(0)
    expect(worse.dm.stat).toBeGreaterThan(0) // positive: the model scored worse
  })

  it('a fitted model can run through the harness walk-forward', () => {
    // Refit when 40 more results are known; before 150 results the model abstains.
    let fit = null
    let fittedOn = 0
    const fitted = (g, history) => {
      if (history.length < 150) return null // burn-in: skipped, not scored
      if (!fit || history.length - fittedOn >= 40) { fit = fitDC(history, { asOf: history.at(-1).date }); fittedOn = history.length }
      try {
        const { lambda, mu, rho } = dcRates(fit, g.home, g.away)
        return { probs: outcomeProbs(scoreMatrix(lambda, mu, rho)), asOf: history.at(-1).kickoff }
      } catch { return null }
    }
    const r = walkForwardBacktest(games.slice(0, 260), { model: fitted, market: marketOf })
    expect(r.skipped).toBeGreaterThanOrEqual(150)
    expect(r.n + r.skipped).toBe(260)
    expect(Number.isFinite(r.model.logLoss)).toBe(true)
  })
})
