// A7/A8 on football-data.co.uk-shaped data: Dixon–Coles forecasts refitted walk-forward, the
// closing market as the reference, ξ tuned out of sample (TEST.md ALG-BT-03, ALG-BT-04, ALG-FIT-04). Synthetic league only.
import { describe, it, expect } from 'vitest'
import { syntheticLeague, dcRates, outcomeProbs } from '../../scripts/lib/models/dixon-coles.mjs'
import { scoreMatrix } from '../../shared/models/score-matrix.mjs'
import { walkForwardBacktest } from '../../scripts/lib/backtest.mjs'
import { toGames, dcForecaster, marketForecaster, tuneXi, backtestDivision, verdict, verdictKind } from '../../scripts/lib/models/dc-walkforward.mjs'
import { partial } from '../fixtures.mjs'

/** Rows as parseFootballDataCsv gives them, with closing odds from the true model plus a 4 % margin. */
function syntheticRows({ seed = 3, seasons = 3, noise = 0 } = {}) {
  const { matches, truth } = syntheticLeague({ seed, seasons })
  let s = seed
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  return matches.map((m) => {
    const { lambda, mu, rho } = dcRates(truth, m.home, m.away)
    const p = outcomeProbs(scoreMatrix(lambda, mu, rho))
    const q = p.map((x) => x * Math.exp(noise * (rnd() - 0.5)))
    const z = q.reduce((a, b) => a + b, 0)
    const [home, draw, away] = q.map((x) => 1 / ((x / z) * 1.04))
    return { div: 'E0', date: m.date, time: '15:00', home: m.home, away: m.away, hg: m.hg, ag: m.ag, closing: { home, draw, away }, avgClosing: null }
  })
}

describe('toGames', () => {
  it('gives each row an id and a kick-off, 15:00 when the file has no time', () => {
    const g = toGames([partial({ div: 'E0', date: '2024-08-16', time: '20:00', home: 'A', away: 'B', hg: 1, ag: 0, closing: null }), partial({ div: 'E0', date: '2004-08-14', time: null, home: 'C', away: 'D', hg: 0, ag: 0, closing: null })])
    expect(g[0]).toMatchObject({ id: '2024-08-16 A v B', kickoff: '2024-08-16T20:00:00Z', home: 'A', away: 'B', hg: 1, ag: 0 })
    expect(g[1].kickoff).toBe('2004-08-14T15:00:00Z')
  })
  // football-data.co.uk has no Pinnacle odds after January 2026 (found 2026-12-12): the
  // de-margined market-average closing odds stand in, and each game says which it has.
  it('uses Pinnacle closing odds, else the market-average closing odds, and says which', () => {
    const ps = { home: 2, draw: 3.4, away: 4 }
    const avg = { home: 2.1, draw: 3.3, away: 3.8 }
    const base = { div: 'E0', date: '2026-08-16', time: '15:00', home: 'A', away: 'B', hg: 1, ag: 0 }
    const [both, onlyAvg, none] = toGames([{ ...base, closing: ps, avgClosing: avg }, { ...base, closing: null, avgClosing: avg }, { ...base, closing: null, avgClosing: null }])
    expect([both.closing, both.closingSource]).toEqual([ps, 'pinnacle'])
    expect([onlyAvg.closing, onlyAvg.closingSource]).toEqual([avg, 'average'])
    expect([none.closing, none.closingSource]).toEqual([null, null])
    expect(marketForecaster()(onlyAvg, []).probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
  })
})

describe('forecasters (ALG-BT-03)', { timeout: 60_000 }, () => {
  const games = toGames(syntheticRows({ seasons: 2 }))
  it('the market de-margins the closing odds, timestamped just before kick-off, and abstains without them', () => {
    const f = marketForecaster()
    const out = f(games[0], [])
    expect(out.probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(Date.parse(out.asOf)).toBeLessThan(Date.parse(games[0].kickoff))
    expect(f({ ...games[0], closing: null }, [])).toBeNull()
  })
  it('the model uses only results from before the match day, refits weekly, and abstains with too little history', () => {
    let fits = 0
    const f = dcForecaster({ minMatches: 150, onFit: () => { fits++ } })
    const r = walkForwardBacktest(games, { model: f, market: marketForecaster() })
    expect(r.n).toBeGreaterThan(400)
    expect(r.skipped).toBeGreaterThan(0) // the first weeks have under 150 results
    expect(fits).toBeGreaterThan(30)
    expect(fits).toBeLessThan(80) // weekly, not once per match
    // A forecast never sees its own day's results: asOf is before the match day starts.
    const target = games[500]
    const out = dcForecaster({ minMatches: 150 })(target, games.filter((g) => g.kickoff < target.kickoff))
    expect(out.asOf < `${target.kickoff.slice(0, 10)}T00:00:00Z`).toBe(true)
  })
  it('abstains for a team with too few matches in the window', () => {
    const hist = games.slice(0, 300)
    const g = { ...games[300], home: 'Newcomer' }
    expect(dcForecaster({ minMatches: 150 })(g, hist)).toBeNull()
  })
})

describe('tuneXi and backtestDivision (ALG-FIT-04, ALG-BT-04)', { timeout: 120_000 }, () => {
  it('tunes ξ on the seasons before the last and scores only the last; an honest market beats the model', () => {
    const games = toGames(syntheticRows({ seasons: 3 }))
    const r = backtestDivision(games, { grid: [0, 0.003] })
    expect([0, 0.003]).toContain(r.xi)
    expect(r.tuning.map((t) => t.xi)).toEqual([0, 0.003])
    expect(r.testFrom).toBe(games.filter((g) => g.kickoff >= r.testFrom)[0].kickoff)
    expect(r.test.n).toBeGreaterThan(300)
    expect(r.test.n + r.test.skipped).toBe(games.filter((g) => g.kickoff >= r.testFrom).length)
    expect(r.test.market.logLoss).toBeLessThan(r.test.model.logLoss) // the market here knows the truth
    expect(r.test.skill.logLoss).toBeLessThan(0)
    expect(verdict(r.test)).toMatch(/market stays/)
  })
  it('a noisy market loses to the model, and the verdict says so only when the test is significant', () => {
    const games = toGames(syntheticRows({ seasons: 3, noise: 2.5 }))
    const r = backtestDivision(games, { grid: [0.002] })
    expect(r.test.skill.logLoss).toBeGreaterThan(0)
    expect(verdict(r.test)).toMatch(/^model beats the market/)
    expect(verdict(partial({ ...r.test, dm: { stat: -1, p: 0.2 } }))).toMatch(/^no significant difference/)
    expect(verdict(partial({ n: 10, skill: { logLoss: 0.1 }, dm: { stat: -3, p: 0.001 } }))).toMatch(/^too few matches/)
    expect(verdictKind(r.test)).toBe('model')
    expect(verdictKind(partial({ ...r.test, dm: { stat: -1, p: 0.2 } }))).toBe('none')
    expect(verdictKind(partial({ ...r.test, skill: { logLoss: -0.02 }, dm: { stat: 3, p: 0.01 } }))).toBe('market')
    expect(verdictKind(partial({ n: 10, skill: { logLoss: 0.1 }, dm: { stat: -3, p: 0.001 } }))).toBe('too_few')
    expect(verdictKind(partial({ n: 500, skill: { logLoss: 0.1 }, dm: null }))).toBe('too_few')
  })
  it('refuses a division with under two seasons', () => {
    const one = toGames(syntheticRows({ seasons: 1 }))
    expect(() => backtestDivision(one)).toThrow(/two seasons/)
  })
  it('tuneXi picks the lowest out-of-sample log loss', () => {
    const games = toGames(syntheticRows({ seasons: 2 }))
    const t = tuneXi(games, { grid: [0, 0.002], minMatches: 150 })
    const best = t.results.reduce((a, b) => (b.logLoss < a.logLoss ? b : a))
    expect(t.xi).toBe(best.xi)
  })
})
