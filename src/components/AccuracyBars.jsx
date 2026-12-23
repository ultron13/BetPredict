// Accuracy bars, apart from the other charts: the Overview shows these, and only other pages
// load the rest (charts.jsx), so the main script does not carry them.
import { fmtInt } from '../lib/format.js'
import { SMALL_SAMPLE, ciPct, ratePct, pricedText } from '../lib/analytics.js'

/**
 * @typedef {{ key: string, label: string, settled: number, won: number, lost: number, void: number, accuracy: number | null, ci?: [number, number] | null,
 *   priced?: import('../lib/analytics.js').RateRow['priced'] }} BarRow
 */

/**
 * Horizontal accuracy bars on a fixed 0–100% scale with sample size per row. A thin
 * whisker marks each rate's 95% Wilson interval, so a wide range reads as weak evidence.
 * It is a real table, so it is also its own table view.
 */
/** @param {{ rows: BarRow[], caption: string, empty?: import('react').ReactNode }} props */
export function AccuracyBars({ rows, caption, empty = 'No settled predictions in this window yet.' }) {
  const shown = rows.filter((r) => r.settled > 0)
  if (!shown.length) return <p className="muted chart-empty">{empty}</p>
  return (
    <table className="accbars">
      <caption className="sr-only">{caption}</caption>
      {/* Column widths: with table-layout fixed they come from here, not the (hidden) head. */}
      <colgroup><col className="accbars-col-label" /><col /><col className="accbars-col-n" /></colgroup>
      <thead className="sr-only">
        <tr><th scope="col">Group</th><th scope="col">Hit rate</th><th scope="col">Won–lost and 95% interval</th></tr>
      </thead>
      <tbody>
        {shown.map((r) => {
          const ci = ciPct(r)
          return (
          <tr key={r.key} title={`${r.label}: ${fmtInt(r.won)} won, ${fmtInt(r.lost)} lost, ${fmtInt(r.void)} void${ci ? `; 95% interval ${ci[0]}–${ci[1]}%` : ''}`}>
            <th scope="row" className="accbars-label">{r.label}</th>
            <td className="accbars-bar">
              <div className="accbars-barwrap">
                <span className="accbars-track">
                  <span className="accbars-fill" style={{ width: `${r.accuracy ?? 0}%` }} />
                  {ci && <span className="accbars-ci" style={{ left: `${ci[0]}%`, width: `${ci[1] - ci[0]}%` }} aria-hidden="true" />}
                </span>
                <span className="accbars-value num">{ratePct(r)}</span>
              </div>
            </td>
            <td className="accbars-n num">
              {/* Spaces between the parts are where a narrow panel wraps the line. */}
              <span className="accbars-size">n = {fmtInt(r.settled)}</span> <span>· {fmtInt(r.won)}–{fmtInt(r.lost)}</span>
              {r.void > 0 && <>{' '}<span className="muted">· {fmtInt(r.void)} void</span></>}
              {ci && <>{' '}<span className="accbars-ci-text">· {ci[0]}–{ci[1]}%</span></>}
              {r.settled < SMALL_SAMPLE && <>{' '}<span className="small-sample" title={`Fewer than ${SMALL_SAMPLE} settled — treat with caution`}>small n</span></>}
              {pricedText(r) && <>{' '}<span className="accbars-priced">{pricedText(r)}</span></>}
            </td>
          </tr>
          )
        })}
      </tbody>
    </table>
  )
}
