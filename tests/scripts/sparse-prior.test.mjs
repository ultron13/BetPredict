// M-33: a prior instead of abstaining for teams with few matches. A synthetic league with
// promotion: from the second season on, the three weakest teams play under new names, as
// promoted sides would (TEST.md M33-1..2).
import { describe, it, expect } from 'vitest'
import { syntheticLeague, dcRates, outcomeProbs, fitDC } from '../../scripts/lib/models/dixon-coles.mjs'
import { scoreMatrix } from '../../shared/models/score-matrix.mjs'
import { dcForecaster, marketForecaster, seasonOf, newcomerPrior, SPARSE_RIDGE } from '../../scripts/lib/models/dc-walkforward.mjs'
import { walkForwardBacktest } from '../../scripts/lib/backtest.mjs'

/** @returns {import('../../scripts/lib/models/dc-walkforward.mjs').WfGame[]} */
function promotionLeague({ seed = 8, seasons = 4 } = {}) {
  const { matches, truth } = syntheticLeague({ seed, seasons })
  const weak = Object.keys(truth.attack).sort((a, b) => (truth.attack[a] - truth.defence[a]) - (truth.attack[b] - truth.defence[b])).slice(0, 3)
  const s0 = seasonOf(`${matches[0].date}T15:00:00Z`)
  const name = (t, s) => (weak.includes(t) && s > 0 ? `${t}-s${s}` : t)
  return matches.map((m) => {
    const s = seasonOf(`${m.date}T15:00:00Z`) - s0
    const { lambda, mu, rho } = dcRates(truth, m.home, m.away)
    const [h, d, a] = outcomeProbs(scoreMatrix(lambda, mu, rho)).map((p) => 1 / (p * 1.04))
    return { id: `${m.date} ${m.home} ${m.away}`, kickoff: `${m.date}T15:00:00Z`, home: name(m.home, s), away: name(m.away, s), hg: m.hg, ag: m.ag, closing: { home: h, draw: d, away: a }, closingSource: /** @type {const} */ ('pinnacle') }
  })
}

describe('the newcomer prior (M33-1)', () => {
  it('is the mean fitted strength of the teams new in the latest season, else the league average', () => {
    const games = promotionLeague({ seasons: 2 })
    const fit = fitDC(games.map((g) => ({ date: g.kickoff, home: g.home, away: g.away, hg: g.hg, ag: g.ag })), { ridge: SPARSE_RIDGE })
    const p = newcomerPrior(fit, games)
    expect(p.n).toBe(3)
    expect(p.attack - p.defence).toBeLessThan(0) // the promoted (weakest) sides: below average
    const one = games.filter((g) => seasonOf(g.kickoff) === seasonOf(games[0].kickoff))
    expect(newcomerPrior(fit, one)).toEqual({ attack: 0, defence: 0, n: 0 }) // one season: nobody is new
  })

  it('a team with no match gets the prior instead of no forecast; abstain mode still abstains', () => {
    const games = promotionLeague({ seasons: 2 })
    /** @type {import('../../scripts/lib/models/dc-walkforward.mjs').WfGame} */
    const g = { id: 'x', kickoff: '2025-08-20T15:00:00Z', home: 'Brand New FC', away: games[0].home, hg: 0, ag: 0, closing: null, closingSource: null }
    expect(dcForecaster({ sparse: 'prior' })(g, games).probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9)
    expect(dcForecaster()(g, games)).toBeNull()
  })
})

describe('coverage and accuracy on the promotion league (M33-2)', { timeout: 300_000 }, () => {
  const games = promotionLeague()
  const testFrom = games.filter((g) => seasonOf(g.kickoff) === seasonOf(games.at(-1).kickoff))[0].kickoff
  const abstain = walkForwardBacktest(games, { model: dcForecaster({ xi: 0.002 }), market: marketForecaster(), from: testFrom })
  const prior = walkForwardBacktest(games, { model: dcForecaster({ xi: 0.002, sparse: 'prior' }), market: marketForecaster(), from: testFrom })
  const paired = walkForwardBacktest(games, { model: dcForecaster({ xi: 0.002, sparse: 'prior' }), market: dcForecaster({ xi: 0.002 }), from: testFrom })

  it('coverage rises: the promoted sides\' early matches are forecast instead of skipped', () => {
    expect(abstain.skipped).toBeGreaterThan(0)
    expect(prior.n).toBeGreaterThan(abstain.n)
    expect(prior.skipped).toBe(0)
  })

  it('without significantly worse log loss: on the matches both score, and overall', () => {
    expect(paired.n).toBe(abstain.n)
    expect(paired.skill.logLoss > 0 || paired.dm.p >= 0.05).toBe(true) // the prior is not significantly worse
    expect(prior.model.logLoss).toBeLessThan(abstain.model.logLoss + 0.01)
  })
})
