// Hand-built SVG/HTML charts: thin marks, recessive axes, hover readouts and a
// table view for every chart. Text never wears a series colour.
import { useState } from 'react'
import { fmtDayMonth, fmtInt } from '../lib/format.js'
import { SMALL_SAMPLE, ciPct, ratePct, pricedText } from '../lib/analytics.js'

/**
 * @typedef {{ key: string, label: string, settled: number, won: number, lost: number, void: number, accuracy: number | null, ci?: [number, number] | null,
 *   priced?: import('../lib/analytics.js').RateRow['priced'] }} BarRow
 * @typedef {{ date: string, won: number, lost: number, void?: number, pending?: number }} DayRecord
 * @typedef {{ date: string, accuracy: number | null, settled: number, won?: number, lost?: number, ci?: [number, number] | null }} RollPoint
 * @typedef {{ id?: string, name?: string, status: string, profit: number, cumulative: number }} ProfitPoint
 * @typedef {ReturnType<typeof import('../../scripts/lib/stats.mjs').calibrationReport>} CalibrationReport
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

// Plot geometry in a 0–100 coordinate space. The SVG stretches to its container
// (preserveAspectRatio="none", non-scaling strokes); text and dots are HTML so they
// stay a constant size at every width.
/** @param {number} v @param {number} max */
const pctY = (v, max) => 100 - (v / max) * 100

/**
 * @param {{ ticks: Array<Array<string | number>>, xLabels: string[], label: string, onMove?: (e: import('react').MouseEvent<SVGSVGElement>) => void,
 *   onLeave?: () => void, children?: import('react').ReactNode, overlay?: import('react').ReactNode }} props
 */
function Plot({ ticks, xLabels, label, onMove, onLeave, children, overlay }) {
  return (
    <div className="plot">
      <div className="plot-y" aria-hidden="true">
        {ticks.map(([v, text]) => <span key={v} style={{ top: `${v}%` }}>{text}</span>)}
      </div>
      <div className="plot-area">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={label} onMouseMove={onMove} onMouseLeave={onLeave}>
          {ticks.map(([v]) => <line key={v} x1="0" x2="100" y1={v} y2={v} className="grid" vectorEffect="non-scaling-stroke" />)}
          {children}
        </svg>
        {overlay}
      </div>
      <div className="plot-x" aria-hidden="true">{xLabels.map((t, i) => <span key={i}>{t}</span>)}</div>
    </div>
  )
}

/**
 * Daily settled record: stacked won / lost columns, one per retained day.
 * @param {{ daily: Array<DayRecord | null | undefined> }} props
 */
export function DailyRecordChart({ daily }) {
  const [hover, setHover] = useState(/** @type {number | null} */ (null))
  const days = daily.filter((d) => d != null)
  if (!days.some((d) => d.won + d.lost > 0)) return <p className="muted chart-empty">No settled matches in the retained window yet.</p>
  const max = Math.max(...days.map((d) => d.won + d.lost), 1)
  const slot = 100 / days.length
  const bw = Math.min(slot * 0.6, 4)
  const mid = Math.ceil(max / 2)
  const ticks = [...new Set([0, mid, max])].map((t) => [pctY(t, max), t])
  const hd = hover != null ? days[hover] ?? null : null
  const first = days[0]
  const lastDay = days[days.length - 1]
  return (
    <figure className="chart">
      <div className="chart-legend" aria-hidden="true">
        <span><i className="sw sw--won" /> Won</span><span><i className="sw sw--lost" /> Lost</span>
      </div>
      <Plot
        ticks={ticks}
        xLabels={[fmtDayMonth(first?.date), fmtDayMonth(lastDay?.date)]}
        label="Won and lost matches per day"
        onLeave={() => setHover(null)}
        overlay={hd && (
          <div className="chart-tip" role="status">
            <strong>{fmtDayMonth(hd.date)}</strong> {fmtInt(hd.won)} won · {fmtInt(hd.lost)} lost{hd.void ? ` · ${fmtInt(hd.void)} void` : ''}
            {hd.won + hd.lost > 0 && <> · {Math.round((hd.won / (hd.won + hd.lost)) * 100)}%</>}
          </div>
        )}
      >
        {days.map((d, i) => {
          const x = i * slot + (slot - bw) / 2
          const wonTop = pctY(d.won, max)
          const lostTop = pctY(d.won + d.lost, max)
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} role="img" aria-label={`${fmtDayMonth(d.date)}: ${fmtInt(d.won)} won, ${fmtInt(d.lost)} lost`}>
              <rect x={i * slot} y="0" width={slot} height="100" fill="transparent" />
              {d.won > 0 && <rect x={x} y={wonTop} width={bw} height={100 - wonTop} className="bar--won" />}
              {d.lost > 0 && <rect x={x} y={lostTop} width={bw} height={Math.max(wonTop - lostTop - 1, 0.5)} className="bar--lost" />}
            </g>
          )
        })}
      </Plot>
      <details className="chart-table">
        <summary>View as table</summary>
        <table className="data-table">
          <thead><tr><th scope="col">Date</th><th scope="col" className="ta-r">Won</th><th scope="col" className="ta-r">Lost</th><th scope="col" className="ta-r">Void</th><th scope="col" className="ta-r">Pending</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}><td>{fmtDayMonth(d.date)}</td><td className="ta-r num">{fmtInt(d.won)}</td><td className="ta-r num">{fmtInt(d.lost)}</td><td className="ta-r num">{fmtInt(d.void ?? 0)}</td><td className="ta-r num">{fmtInt(d.pending ?? 0)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/**
 * Rolling hit-rate line on a fixed 0–100% axis; days without settled picks break the line.
 * @param {{ points: RollPoint[], window: number }} props
 */
export function RollingLine({ points, window }) {
  const [hover, setHover] = useState(/** @type {number | null} */ (null))
  if (points.filter((p) => p.accuracy != null).length < 2) {
    return <p className="muted chart-empty">At least two days with settled matches are needed for a trend.</p>
  }
  const x = (/** @type {number} */ i) => (i / (points.length - 1)) * 100
  const y = (/** @type {number} */ v) => pctY(v, 100)
  let d = ''
  points.forEach((p, i) => {
    if (p.accuracy == null) return
    const prev = points[i - 1]
    d += `${!prev || prev.accuracy == null ? 'M' : 'L'}${x(i).toFixed(2)},${y(p.accuracy).toFixed(2)} `
  })
  const hp = hover != null ? points[hover] ?? null : null
  const at = hover ?? 0
  return (
    <figure className="chart">
      <Plot
        ticks={[[0, '100%'], [50, '50%'], [100, '0%']]}
        xLabels={[fmtDayMonth(points[0]?.date), fmtDayMonth(points[points.length - 1]?.date)]}
        label={`${window}-day rolling hit rate`}
        onMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const rel = (e.clientX - r.left) / r.width
          setHover(Math.max(0, Math.min(points.length - 1, Math.round(rel * (points.length - 1)))))
        }}
        onLeave={() => setHover(null)}
        overlay={hp && (
          <>
            <span className="crosshair" style={{ left: `${x(at)}%` }} aria-hidden="true" />
            {hp.accuracy != null && <span className="dot" style={{ left: `${x(at)}%`, top: `${y(hp.accuracy)}%` }} aria-hidden="true" />}
            <div className="chart-tip" role="status">
              <strong>{fmtDayMonth(hp.date)}</strong> {hp.accuracy != null ? `${hp.accuracy}% over ${hp.settled} settled` : 'No settled matches'}
            </div>
          </>
        )}
      >
        <path d={d} className="line" vectorEffect="non-scaling-stroke" />
      </Plot>
      <details className="chart-table">
        <summary>View as table</summary>
        <table className="data-table">
          <thead><tr><th scope="col">Date</th><th scope="col" className="ta-r">{window}-day hit rate</th><th scope="col" className="ta-r">95% interval</th><th scope="col" className="ta-r">Settled</th></tr></thead>
          <tbody>
            {points.map((p) => {
              const ci = ciPct(p)
              return (
              <tr key={p.date}><td>{fmtDayMonth(p.date)}</td><td className="ta-r num">{p.accuracy != null ? `${p.accuracy}%` : '—'}</td><td className="ta-r num">{ci ? `${ci[0]}–${ci[1]}%` : '—'}</td><td className="ta-r num">n = {fmtInt(p.settled)}{p.settled > 0 && p.settled < SMALL_SAMPLE ? ' · small' : ''}</td></tr>
              )
            })}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/**
 * Cumulative profit / loss across settled bets (x = bet number, in the order placed).
 * `format` renders money; the zero line is always shown.
 */
/** @param {{ points: ProfitPoint[], format: (n: number, signed?: boolean) => string }} props */
export function ProfitLine({ points, format }) {
  const [hover, setHover] = useState(/** @type {number | null} */ (null))
  if (points.length < 2) {
    return <p className="muted chart-empty">At least two settled bets with a stake are needed for a running profit line.</p>
  }
  const values = points.map((p) => p.cumulative)
  const hi = Math.max(0, ...values)
  const lo = Math.min(0, ...values)
  const span = hi - lo || 1
  const y = (/** @type {number} */ v) => ((hi - v) / span) * 100
  // Start at 0 before the first bet, so the first step is visible.
  const xs = (/** @type {number} */ i) => ((i + 1) / points.length) * 100
  const d = `M0,${y(0).toFixed(2)} ${points.map((p, i) => `L${xs(i).toFixed(2)},${y(p.cumulative).toFixed(2)}`).join(' ')}`
  const ticks = [[y(hi), format(hi)], ...(hi !== 0 && lo !== 0 ? [[y(0), format(0)]] : []), [y(lo), format(lo)]]
  const hp = hover != null ? points[hover] ?? null : null
  const at = hover ?? 0
  const last = points[points.length - 1]?.cumulative ?? 0
  return (
    <figure className="chart chart--profit">
      <Plot
        ticks={ticks}
        xLabels={['Start', `Bet ${points.length}`]}
        label={`Running profit / loss over ${points.length} settled bets, ending at ${format(last)}`}
        onMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          if (!r.width) return
          const rel = (e.clientX - r.left) / r.width
          setHover(Math.max(0, Math.min(points.length - 1, Math.round(rel * points.length) - 1)))
        }}
        onLeave={() => setHover(null)}
        overlay={hp && (
          <>
            <span className="crosshair" style={{ left: `${xs(at)}%` }} aria-hidden="true" />
            <span className="dot" style={{ left: `${xs(at)}%`, top: `${y(hp.cumulative)}%` }} aria-hidden="true" />
            <div className="chart-tip" role="status">
              <strong>{hp.name}</strong> {hp.status} {format(hp.profit, true)} · total {format(hp.cumulative, true)}
            </div>
          </>
        )}
      >
        <line x1="0" x2="100" y1={y(0)} y2={y(0)} className="zero" vectorEffect="non-scaling-stroke" />
        <path d={d} className={`line ${last >= 0 ? 'line--pos' : 'line--neg'}`} vectorEffect="non-scaling-stroke" />
      </Plot>
      <details className="chart-table">
        <summary>View as table</summary>
        <table className="data-table">
          <thead><tr><th scope="col">#</th><th scope="col">Bet</th><th scope="col">Result</th><th scope="col" className="ta-r">Profit / loss</th><th scope="col" className="ta-r">Running total</th></tr></thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={p.id}><td className="num">{i + 1}</td><td>{p.name}</td><td>{p.status}</td><td className="ta-r num">{format(p.profit, true)}</td><td className="ta-r num">{format(p.cumulative, true)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/**
 * Reliability diagram (backlog A9): each equal-mass bin's mean forecast (x) against how often
 * the outcome happened (y), with its 95 % Wilson interval; the diagonal is perfect calibration.
 * `report` is stats.scores.calibration[forecaster].
 */
/** @param {{ report?: CalibrationReport | null, name: string }} props */
export function ReliabilityChart({ report, name }) {
  // The bins, the ECE and the Murphy split are made together (calibrationReport): all or none.
  if (!report?.bins || report.ece == null || !report.murphy) {
    return <p className="muted chart-empty">{name}: {report?.forecasts ?? 0} scored forecast{report?.forecasts === 1 ? '' : 's'} so far; the reliability diagram needs at least 10 (30 outcome probabilities).</p>
  }
  const X = (/** @type {number} */ p) => p * 100
  const Y = (/** @type {number} */ p) => 100 - p * 100
  const pc = (/** @type {number} */ p) => `${Math.round(p * 100)}%`
  return (
    <figure className="chart">
      <figcaption className="chart-cap">{name}: forecast chance (across) against how often it happened (up)</figcaption>
      <Plot ticks={[[0, '100%'], [50, '50%'], [100, '0%']]} xLabels={['0%', '50%', '100%']} label={`${name} reliability diagram: ${report.bins.length} bins, expected calibration error ${pc(report.ece)}`}>
        <line x1="0" y1="100" x2="100" y2="0" className="ref-line" vectorEffect="non-scaling-stroke" />
        {report.bins.map((b, i) => (
          <g key={i}>
            <line x1={X(b.meanP)} x2={X(b.meanP)} y1={Y(b.lo)} y2={Y(b.hi)} className="whisker" vectorEffect="non-scaling-stroke" />
            <line x1={X(b.meanP) - 1.2} x2={X(b.meanP) + 1.2} y1={Y(b.rate)} y2={Y(b.rate)} className="line" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </Plot>
      <p className="dash-note">
        Expected calibration error <strong className="num">{(report.ece * 100).toFixed(1)}%</strong> over {report.forecasts} forecasts
        ({report.points} outcome probabilities). Murphy: reliability {report.murphy.reliability.toFixed(4)}, resolution {report.murphy.resolution.toFixed(4)},
        uncertainty {report.murphy.uncertainty.toFixed(4)}. {report.recalibration === 'none'
          ? 'Too few settled forecasts to fit a recalibration (needs 100).'
          : `Enough to fit ${report.recalibration === 'platt' ? 'Platt scaling' : 'isotonic regression'} walk-forward.`}
      </p>
      <details className="chart-table">
        <summary>View as table</summary>
        <table className="data-table">
          <thead><tr><th scope="col" className="ta-r">Mean forecast</th><th scope="col" className="ta-r">Happened</th><th scope="col" className="ta-r">95% interval</th><th scope="col" className="ta-r">n</th></tr></thead>
          <tbody>
            {report.bins.map((b, i) => (
              <tr key={i}><td className="ta-r num">{pc(b.meanP)}</td><td className="ta-r num">{pc(b.rate)}</td><td className="ta-r num">{pc(b.lo)}–{pc(b.hi)}</td><td className="ta-r num">n = {fmtInt(b.n)}{b.n < SMALL_SAMPLE ? ' · small' : ''}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
