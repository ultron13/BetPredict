// Side-by-side comparison of 2–3 accumulators (backlog B5): figures per accumulator,
// the matches they share, and for each pair the chance both win against the chance if
// they were independent (shared/compare.mjs).
import { AlertTriangle, X } from 'lucide-react'
import { compareSlips } from '../../shared/compare.mjs'
import { fmtMoney as money } from '../../shared/slip.mjs'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { IconButton, ICON, TableScroll } from './ui.jsx'

/** A chance as a percentage with two significant figures (0.0012 → 0.12%; 1 → 100%). */
/** @param {number | null | undefined} p */
export function fmtChance(p) {
  if (typeof p !== 'number' || !Number.isFinite(p)) return '—'
  if (p === 0) return '0%'
  const v = p * 100
  return `${v >= 10 ? Math.round(v) : Number(v.toPrecision(2))}%`
}
const fmtPhi = (/** @type {number | null | undefined} */ v) => (typeof v === 'number' && Number.isFinite(v) ? `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(2)}` : '—')

/** @param {{ contradiction?: boolean, sameSelections?: boolean }} m */
function sharedLabel(m) {
  if (m.contradiction) return 'Cannot all win'
  return m.sameSelections ? 'Same selection' : 'Different selections'
}

/** @param {{ slips: Array<Parameters<typeof compareSlips>[0][number] & { currency?: string }>, onClose: () => void }} props */
export default function CompareAccumulators({ slips, onClose }) {
  const fmtOdds = useFmtOdds()
  const r = compareSlips(slips)
  const name = (/** @type {number} */ i) => r.items[i].name
  /** @type {Array<[string, (s: ReturnType<typeof compareSlips>['items'][number]['summary'], i: number) => import('react').ReactNode]>} */
  const rows = [
    ['Selections', (s) => s.legs],
    ['Combined odds', (s) => fmtOdds(s.combinedOdds)],
    ['Estimated chance', (s) => fmtChance(s.chance)],
    ['Chance band', (s) => s.riskBand ?? '—'],
    ['Chance the prices imply', (s) => fmtChance(s.impliedChance)],
    ['Typical bookmaker margin', (s) => (s.compoundedMargin != null ? `about ${Math.round(s.compoundedMargin * 100)}%` : 'None: fair prices')],
    ['Stake → return', (s, i) => (s.stake != null ? `${money(s.stake, slips[i].currency)} → ${money(s.returns, slips[i].currency)}` : '—')],
  ]
  return (
    <section className="panel compare" aria-labelledby="compare-title">
      <header className="panel-head">
        <div>
          <h2 id="compare-title" className="panel-title">Compare accumulators</h2>
          <p className="panel-meta">Estimated chances use the same model as the builder. They are estimates, not guarantees.</p>
        </div>
        <div className="panel-actions"><IconButton icon={X} label="Close comparison" onClick={onClose} /></div>
      </header>

      {r.warnings.length > 0 && (
        <ul className="compare-warnings">
          {r.warnings.map((w, i) => <li key={i} role="note" className={`notice notice--${w.code}`}><AlertTriangle {...ICON} size={14} /> {w.text}</li>)}
        </ul>
      )}

      <TableScroll className="table-wrap">
        <table className="data-table compare-table">
          <caption className="sr-only">Figures for each accumulator</caption>
          <thead>
            <tr><th scope="col"><span className="sr-only">Figure</span></th>{r.items.map((it) => <th key={it.index} scope="col" className="ta-r">{it.name}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(([label, f]) => (
              <tr key={label}><th scope="row">{label}</th>{r.items.map((it) => <td key={it.index} className="ta-r num">{f(it.summary, it.index)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </TableScroll>

      <h3 className="compare-sub">Shared matches</h3>
      {r.shared.length === 0
        ? <p className="muted panel-pad">No match appears in more than one of these accumulators.</p>
        : (
          <TableScroll className="table-wrap">
            <table className="data-table">
              <caption className="sr-only">Matches in more than one accumulator</caption>
              <thead><tr><th scope="col">Match</th>{r.items.map((it) => <th key={it.index} scope="col">{it.name}</th>)}<th scope="col">Relation</th></tr></thead>
              <tbody>
                {r.shared.map((m) => (
                  <tr key={m.key} className={m.contradiction ? 'is-clash' : ''}>
                    <th scope="row">{m.home} v {m.away}</th>
                    {r.items.map((it) => {
                      const e = m.in.find((x) => x.index === it.index)
                      return <td key={it.index}>{e ? e.picks.map((p) => p.pick).join(', ') : <span className="muted">—</span>}</td>
                    })}
                    <td>{sharedLabel(m)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}

      <h3 className="compare-sub">Together</h3>
      <TableScroll className="table-wrap">
        <table className="data-table">
          <caption className="sr-only">Chances for each pair of accumulators</caption>
          <thead>
            <tr>
              <th scope="col">Pair</th><th scope="col" className="ta-r">Shared matches</th><th scope="col" className="ta-r">Both win</th>
              <th scope="col" className="ta-r">If independent</th><th scope="col" className="ta-r">At least one wins</th><th scope="col" className="ta-r">Correlation φ</th>
            </tr>
          </thead>
          <tbody>
            {r.pairs.map((p) => (
              <tr key={`${p.a}-${p.b}`}>
                <th scope="row">{name(p.a)} + {name(p.b)}</th>
                <td className="ta-r num">{p.sharedMatches}</td>
                <td className="ta-r num">{fmtChance(p.joint)}</td>
                <td className="ta-r num">{fmtChance(p.independent)}</td>
                <td className="ta-r num">{fmtChance(p.atLeastOne)}</td>
                <td className="ta-r num">{fmtPhi(p.phi)}</td>
              </tr>
            ))}
            {r.all != null && (
              <tr><th scope="row">All three</th><td /><td className="ta-r num">{fmtChance(r.all)}</td><td colSpan={3} /></tr>
            )}
          </tbody>
        </table>
      </TableScroll>
      <p className="acca-note">
        “Both win” treats a selection in both accumulators as one event, and selections of the same match jointly; “If independent” multiplies the two chances as if they shared nothing.
        φ is the correlation between the two accumulators winning: 0 when independent, positive when they tend to win together, negative when one winning makes the other less likely.
        A dash means a chance cannot be estimated from the available data.
      </p>
    </section>
  )
}
