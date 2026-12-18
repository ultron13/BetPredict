// Walk-forward backtest harness (backlog A8; docs/research/ALGORITHMS_RESEARCH.md "Score
// probabilities, not hit rates"). Each match is forecast from the results before its kick-off
// only, by a model and by the market (the reference), and both are scored with log loss
// (primary), RPS and Brier. Skill = 1 − S_model / S_market; Diebold–Mariano on the per-match
// log-loss differences says whether a gap is more than noise. The leakage rule is enforced:
// every forecast carries `asOf`, the time its inputs were known, and it must be before
// kick-off; one that is not, or that has no timestamp, stops the run.
//
// Closing odds for the market come from A6 (football-data.co.uk); CLV needs the odds a bet
// was taken at, which BetPredict never has, so it is not reported.
import { logLoss, rps, brier, meanScore, skillScore, dieboldMariano } from '../../shared/metrics.mjs'

/**
 * @typedef {{ id?: string, kickoff: string, hg: number, ag: number }} BtGame a finished game (callers' games carry more)
 * @typedef {{ probs: number[], asOf: string | null | undefined }} BtForecast [H, D, A] and when its inputs were known
 */

export class LeakageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message)
    this.name = 'LeakageError'
  }
}

const outcomeOf = (/** @type {BtGame} */ g) => (g.hg > g.ag ? 0 : g.hg === g.ag ? 1 : 2)

/** @param {BtForecast} out @param {string} who @param {BtGame} g */
function checked(out, who, g) {
  if (!out?.asOf || Number.isNaN(Date.parse(out.asOf))) throw new LeakageError(`${who} forecast for ${g.id} has no input timestamp (asOf), so leakage cannot be ruled out`)
  if (Date.parse(out.asOf) >= Date.parse(g.kickoff)) throw new LeakageError(`${who} input for ${g.id} is timestamped ${out.asOf}, after kick-off ${g.kickoff}`)
  return out.probs
}

/**
 * games: [{ id, kickoff (ISO), home, away, hg, ag, … }] with results.
 * model(game, history) and market(game, history) return { probs: [H, D, A], asOf } or null to
 * abstain (counted in `skipped`); history holds only games that kicked off earlier.
 * `from` (ISO): only games kicking off at or after it are forecast and scored; earlier ones are
 * history only (a held-out test season).
 * @template {BtGame} G
 * @param {G[]} games
 * @param {{ model: (g: G, history: G[]) => BtForecast | null, market: (g: G, history: G[]) => BtForecast | null,
 *   from?: string | null }} opts
 */
export function walkForwardBacktest(games, { model, market, from = null }) {
  const order = [...games].sort((p, q) => Date.parse(p.kickoff) - Date.parse(q.kickoff))
  /** @type {Record<'model' | 'market', Array<[number[], number]>>} */
  const pairs = { model: [], market: [] }
  let skipped = 0
  let seen = 0
  for (const g of order) {
    while (seen < order.length && Date.parse(order[seen].kickoff) < Date.parse(g.kickoff)) seen++
    if (from && Date.parse(g.kickoff) < Date.parse(from)) continue
    const history = order.slice(0, seen)
    const mo = model(g, history)
    const ma = mo && market(g, history)
    if (!mo || !ma) { skipped++; continue }
    const o = outcomeOf(g)
    pairs.model.push([checked(mo, 'model', g), o])
    pairs.market.push([checked(ma, 'market', g), o])
  }
  const n = pairs.model.length
  const score = (/** @type {'model' | 'market'} */ which) => ({ logLoss: meanScore(logLoss, pairs[which]), rps: meanScore(rps, pairs[which]), brier: meanScore(brier, pairs[which]) })
  const m = score('model')
  const k = score('market')
  return {
    n, skipped, model: m, market: k,
    skill: { logLoss: skillScore(m.logLoss, k.logLoss), rps: skillScore(m.rps, k.rps), brier: skillScore(m.brier, k.brier) },
    // A positive statistic means the model's log loss was worse than the market's.
    dm: n >= 2 ? dieboldMariano(pairs.model.map(([p, o]) => logLoss(p, o)), pairs.market.map(([p, o]) => logLoss(p, o))) : null,
  }
}
