// Proper scores of the frozen probability forecasts (stats.scores, from scripts/lib/stats.mjs).
// Lower is better for every score. The model is judged against the market only on the
// matches both forecast, and a difference is called evidence only when Diebold–Mariano
// says so.
import { EmptyState, TableScroll } from './ui.jsx'
import { SMALL_SAMPLE } from '../lib/analytics.js'
import './cards.css'

/** @param {number | null | undefined} x */
const f3 = (x) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(3) : '—')
/** @param {number | null | undefined} x */
const signedPct = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%` : '—')
/** @param {number} p */
const fp = (p) => (p < 0.001 ? '< 0.001' : p.toFixed(3))

/** @typedef {'market' | 'model'} Forecaster */
/** @typedef {{ n: number, logLoss: number | null, rps: number | null, brier: number | null }} MeanScore */
/**
 * The model-versus-market comparison on matches both forecast (scripts/lib/stats.mjs).
 * @typedef {{ n: number, model?: MeanScore, market?: MeanScore, skill: Record<string, number | null>,
 *   dm: { stat: number, p: number, n?: number } | null }} Paired
 */
/**
 * @typedef {Partial<Record<Forecaster, MeanScore | null>> & { paired?: Paired | null, excluded?: Record<string, number> }} Scores
 */

/** @type {Record<Forecaster, { name: string, note: string }>} */
const LABELS = {
  market: { name: 'Market', note: 'De-margined bookmaker consensus' },
  model: { name: 'BetPredict Model', note: 'Fitted model, when available' },
}

/**
 * Plain-language reading of the model-versus-market comparison.
 * @param {Paired | null | undefined} paired
 */
export function verdict(paired) {
  if (!paired) return 'No match has both a market and a model forecast yet, so the model cannot be compared with the market.'
  const { n, dm, skill } = paired
  const base = `On the ${n} match${n === 1 ? '' : 'es'} both forecast, the model's log loss skill against the market is ${signedPct(skill.logLoss)}`
  if (!dm) return `${base}. Too few matches to test whether that is more than chance.`
  if (dm.p < 0.05) {
    return `${base} (Diebold–Mariano p = ${fp(dm.p)}): the model is ${dm.stat < 0 ? 'better' : 'worse'} than the market on this evidence.`
  }
  return `${base} (Diebold–Mariano p = ${fp(dm.p)}): no evidence of a real difference; the gap is consistent with chance.`
}

/** @param {{ scores?: Scores | null }} props */
export function ProbabilityScores({ scores }) {
  /** @type {Forecaster[]} */
  const FORECASTERS = ['market', 'model']
  const rows = scores ? FORECASTERS.filter((k) => scores[k]?.n) : []
  if (!scores || !rows.length) {
    return (
      <EmptyState title="No scored forecasts yet">
        Each match&apos;s market and model probabilities are frozen before kick-off and scored once the match settles.
        Nothing frozen has settled in this window yet.
      </EmptyState>
    )
  }
  const ex = scores.excluded || {}
  return (
    <>
      <TableScroll className="table-scroll">
        <table className="data-table cards-table cards-table--figures">
          <caption className="sr-only">Average proper scores of each forecaster (lower is better)</caption>
          <thead>
            <tr>
              <th scope="col">Forecaster</th>
              <th scope="col" className="ta-r">Matches</th>
              <th scope="col" className="ta-r">Log loss</th>
              <th scope="col" className="ta-r">RPS</th>
              <th scope="col" className="ta-r">Brier</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => {
              const s = scores[k]
              if (!s) return null
              return (
                <tr key={k}>
                  <th scope="row" className="card-first">{LABELS[k].name} <small className="muted">{LABELS[k].note}</small></th>
                  <td className="ta-r num" data-label="Matches">{s.n}{s.n < SMALL_SAMPLE && <small className="muted"> · small</small>}</td>
                  <td className="ta-r num" data-label="Log loss">{f3(s.logLoss)}</td>
                  <td className="ta-r num" data-label="RPS">{f3(s.rps)}</td>
                  <td className="ta-r num" data-label="Brier">{f3(s.brier)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
      <p className="dash-line">{verdict(scores.paired)}</p>
      <p className="dash-note">
        Lower is better. Log loss is the main score; RPS respects the order home, draw, away; Brier is the squared error.
        Skill = 1 − model ÷ market: above 0 means the model beat the market. A single match proves nothing; only averages over many do.
        {(ex.inPlay > 0 || ex.unscorable > 0) && ` Left out: ${ex.inPlay || 0} forecast${ex.inPlay === 1 ? '' : 's'} made after the start, ${ex.unscorable || 0} without a usable result.`}
        {ex.unverifiedTiming > 0 && ` ${ex.unverifiedTiming} scored forecast${ex.unverifiedTiming === 1 ? ' has' : 's have'} no recorded start time to check against.`}
      </p>
    </>
  )
}
