// Dixon–Coles against the closing market, walk-forward (backlog A7 tuning and A8 evaluation),
// on football-data.co.uk seasons (A6). docs/research/ALGORITHMS_RESEARCH.md: fit on results
// only, tune ξ per league by out-of-sample log loss, and let the backtest decide whether the
// model may move away from the market.
//
// - The model refits once a week from the results before the forecast's match day (never that
//   day's), over a window of past days, and abstains until it has enough history or when a team
//   has too few matches in the window (newly promoted teams early in a season).
// - The market is Pinnacle's closing 1X2, de-margined (power method), timestamped one minute
//   before kick-off: the strongest free reference forecast. football-data.co.uk has no Pinnacle
//   odds after January 2026 (found 2026-12-12), so where a match has none the de-margined
//   market-average closing 1X2 stands in (ALGORITHMS_RESEARCH.md: "the de-margined closing
//   consensus, or Pinnacle closing odds"); each verdict records how many of each it used.
// - ξ is chosen on every season but the last; the last season is the held-out test.
import { fitDC, dcRates, outcomeProbs } from './dixon-coles.mjs'
import { scoreMatrix, clampRho } from '../../../shared/models/score-matrix.mjs'
import { demargin } from '../../../shared/odds.mjs'
import { walkForwardBacktest } from '../backtest.mjs'

/** ξ per day to try: no decay, then half-lives of about 23, 12, 8 and 5 months. */
export const XI_GRID = [0, 0.001, 0.002, 0.003, 0.005]
/** Under this many scored matches the verdict does not judge. */
export const MIN_VERDICT_N = 200
/** Days of results a fit uses: the backtest's window, so the published fit matches what was tested. */
export const WINDOW_DAYS = 1100

const DAY = 86_400_000
const addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10)
/** The start year of the season a kick-off belongs to: seasons start in August. */
export const seasonOf = (kickoff) => { const d = new Date(kickoff); return d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1 }

/**
 * Parsed football-data.co.uk rows as backtest games. The file's times are UK local times; they
 * are read as UTC (at most an hour out), which cannot leak: the model only uses earlier days.
 */
export const toGames = (rows) => rows.map((r) => ({
  id: `${r.date} ${r.home} v ${r.away}`,
  kickoff: `${r.date}T${r.time ?? '15:00'}:00Z`,
  home: r.home, away: r.away, hg: r.hg, ag: r.ag,
  closing: r.closing ?? r.avgClosing ?? null,
  closingSource: r.closing ? 'pinnacle' : r.avgClosing ? 'average' : null,
}))

/** How many games from `from` on carry Pinnacle and market-average closing odds: the verdict's benchmark. */
export function benchmarkCounts(games, from) {
  const out = { pinnacle: 0, average: 0 }
  for (const g of games) if (g.kickoff >= from && g.closingSource) out[g.closingSource]++
  return out
}

/** The de-margined closing 1X2, known a minute before kick-off; null without closing odds. */
export function marketForecaster({ method = 'power' } = {}) {
  return (g) => (g.closing
    ? { probs: demargin([g.closing.home, g.closing.draw, g.closing.away], method).probs, asOf: new Date(Date.parse(g.kickoff) - 60_000).toISOString() }
    : null)
}

/** The ridge (in matches' worth of evidence, roughly) that shrinks sparse teams toward the average (M-33). */
export const SPARSE_RIDGE = 2

/**
 * The newcomer prior (M-33): the mean fitted attack and defence of the teams whose first match in
 * `past` falls in its latest season while the window also holds the season before (in a real
 * league, the promoted sides). { attack: 0, defence: 0 } (the league average) when there are none.
 */
export function newcomerPrior(fit, past) {
  const latest = Math.max(...past.map((g) => seasonOf(g.kickoff)))
  if (!past.some((g) => seasonOf(g.kickoff) < latest)) return { attack: 0, defence: 0, n: 0 }
  const first = {}
  for (const g of past) for (const t of [g.home, g.away]) if (!first[t] || g.kickoff < first[t]) first[t] = g.kickoff
  const fresh = Object.keys(first).filter((t) => seasonOf(first[t]) === latest && t in fit.attack)
  if (!fresh.length) return { attack: 0, defence: 0, n: 0 }
  const mean = (k) => fresh.reduce((a, t) => a + fit[k][t], 0) / fresh.length
  return { attack: mean('attack'), defence: mean('defence'), n: fresh.length }
}

/**
 * A walk-forward Dixon–Coles forecaster: (game, history) => { probs, asOf } | null.
 * `sparse` says what to do for a team with under `minTeamMatches` in the window: 'abstain' (no
 * forecast), or 'prior' (M-33): fit with a ridge of `ridge` toward the league average, so sparse
 * teams are shrunk rather than skipped, and give a team with no match the newcomer prior.
 */
export function dcForecaster({ xi = 0.002, minMatches = 150, refitDays = 7, windowDays = WINDOW_DAYS, minTeamMatches = 6, onFit = null, sparse = 'abstain', ridge = SPARSE_RIDGE } = {}) {
  let cache = null
  return (game, history) => {
    const day = game.kickoff.slice(0, 10)
    if (!cache || day >= cache.nextDay || day < cache.day) {
      const end = `${day}T00:00:00Z`
      const start = `${addDays(day, -windowDays)}T00:00:00Z`
      const past = history.filter((g) => g.kickoff < end && g.kickoff >= start)
      if (past.length < minMatches) { cache = null; return null }
      const fit = fitDC(past.map((g) => ({ date: g.kickoff, home: g.home, away: g.away, hg: g.hg, ag: g.ag })), { xi, ridge: sparse === 'prior' ? ridge : 0 })
      const counts = {}
      for (const g of past) for (const t of [g.home, g.away]) counts[t] = (counts[t] ?? 0) + 1
      const asOf = past.reduce((m, g) => (g.kickoff > m ? g.kickoff : m), past[0].kickoff)
      cache = { day, nextDay: addDays(day, refitDays), fit, counts, asOf, newcomer: sparse === 'prior' ? newcomerPrior(fit, past) : null }
      onFit?.(cache)
    }
    let fit = cache.fit
    if (sparse !== 'prior') {
      if ((cache.counts[game.home] ?? 0) < minTeamMatches || (cache.counts[game.away] ?? 0) < minTeamMatches) return null
    } else if (!(game.home in fit.attack) || !(game.away in fit.attack)) {
      const add = (o, v) => ({ ...o, ...Object.fromEntries([game.home, game.away].filter((t) => !(t in o)).map((t) => [t, v])) })
      fit = { ...fit, attack: add(fit.attack, cache.newcomer.attack), defence: add(fit.defence, cache.newcomer.defence) }
    }
    const { lambda, mu, rho } = dcRates(fit, game.home, game.away)
    return { probs: outcomeProbs(scoreMatrix(lambda, mu, clampRho(rho, lambda, mu))), asOf: cache.asOf }
  }
}

/** The weight of the model in the model–market pool (M-31): equal weights, by the combination puzzle. */
export const POOL_WEIGHT = 0.5

/** w·model + (1−w)·market, elementwise (a linear pool of two 1X2 vectors). */
export const poolProbs = (model, market, w = POOL_WEIGHT) => model.map((p, i) => w * p + (1 - w) * market[i])

/**
 * The equal-weight linear pool of two forecasters (M-31; Wang et al., forecast combinations,
 * docs/research/BOOKS_RESEARCH.md): null unless both forecast, known when the later one is.
 */
export function poolForecaster(model, market, w = POOL_WEIGHT) {
  return (g, history) => {
    const a = model(g, history)
    const b = a && market(g, history)
    if (!a || !b) return null
    return { probs: poolProbs(a.probs, b.probs, w), asOf: a.asOf > b.asOf ? a.asOf : b.asOf }
  }
}

/** A forecaster that remembers its answer per game id, so two walks share one set of fits. */
function memoised(f) {
  const seen = new Map()
  return (g, history) => {
    if (!seen.has(g.id)) seen.set(g.id, f(g, history))
    return seen.get(g.id)
  }
}

/** Every game forecast as a uniform 1X2: lets tuning score games that have no closing odds. */
const uniform = () => ({ probs: [1 / 3, 1 / 3, 1 / 3], asOf: '1970-01-01T00:00:00Z' })

/** The ξ with the lowest walk-forward model log loss on `games`: { xi, results: [{ xi, logLoss, n }] }. */
export function tuneXi(games, { grid = XI_GRID, ...opts } = {}) {
  const results = grid.map((xi) => {
    const r = walkForwardBacktest(games, { model: dcForecaster({ ...opts, xi }), market: uniform })
    return { xi, logLoss: r.n ? r.model.logLoss : Infinity, n: r.n }
  })
  const best = results.reduce((a, b) => (b.logLoss < a.logLoss ? b : a))
  return { xi: best.xi, results }
}

/**
 * One division: tune ξ on all seasons but the last, then score the model against the market on
 * the last season only, and the model–market pool too (M-31). Returns { xi, tuning, testSeason,
 * testFrom, test, pool }.
 */
/** @param {Array<any>} games @param {{ grid?: number[], sparse?: string, [k: string]: any }} [options] */
export function backtestDivision(games, { grid = XI_GRID, ...opts } = {}) {
  const seasons = [...new Set(games.map((g) => seasonOf(g.kickoff)))].sort((a, b) => a - b)
  if (seasons.length < 2) throw new RangeError('a backtest needs at least two seasons: one to tune ξ on, the last to test')
  const testSeason = seasons.at(-1)
  const testFrom = games.filter((g) => seasonOf(g.kickoff) === testSeason).map((g) => g.kickoff).sort()[0]
  const tuning = tuneXi(games.filter((g) => g.kickoff < testFrom), { grid, ...opts })
  const dc = memoised(dcForecaster({ ...opts, xi: tuning.xi }))
  const market = marketForecaster()
  const test = walkForwardBacktest(games, { model: dc, market, from: testFrom })
  // M-31: the 50/50 model–market pool against the same market on the same matches.
  const pool = walkForwardBacktest(games, { model: poolForecaster(dc, market), market, from: testFrom })
  return { xi: tuning.xi, tuning: tuning.results, testSeason, testFrom, test, pool }
}

/**
 * The verdict as a code for the gate (M-12): 'model' (it beats the market: positive log-loss
 * skill, Diebold–Mariano p < 0.05, at least MIN_VERDICT_N matches), 'market' (the market beats
 * it significantly), 'none' (no significant difference) or 'too_few'.
 */
export function verdictKind(test) {
  if (test.n < MIN_VERDICT_N || !test.dm) return 'too_few'
  if (test.dm.p < 0.05) return test.skill.logLoss > 0 ? 'model' : 'market'
  return 'none'
}

/** Whether the model may move away from the market, from a test result. */
export function verdict(test) {
  if (test.n < MIN_VERDICT_N || !test.dm) return `too few matches to judge (${test.n} scored, ${MIN_VERDICT_N} needed): the market stays`
  const pct = (x) => `${(x * 100).toFixed(1)} %`
  if (test.dm.p < 0.05 && test.skill.logLoss > 0) return `model beats the market: log-loss skill ${pct(test.skill.logLoss)}, Diebold–Mariano p = ${test.dm.p.toFixed(3)}`
  if (test.dm.p < 0.05) return `market stays: it beats the model (log-loss skill ${pct(test.skill.logLoss)}, Diebold–Mariano p = ${test.dm.p.toFixed(3)})`
  return `no significant difference (log-loss skill ${pct(test.skill.logLoss)}, Diebold–Mariano p = ${test.dm.p.toFixed(3)}): the market stays`
}
