// What the Overview's "Your bets" panel shows a visitor who has some (dashboard.jsx loads it only then): the
// figures of the bets they track, and the odds and grade of their latest saved accumulators.
import { ResultBadge } from './predictions.jsx'
import { useSlates } from '../hooks/useSlip.js'
import { useTrackedBets } from '../hooks/useTrackedBets.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { fmtMoney as money, trackerSummary, slipSummary, gradeSlip } from '../../shared/slip.mjs'
import { fmtPct } from '../lib/format.js'
import { nText } from '../lib/analytics.js'

/** @typedef {import('./dashboard.jsx').ViewSlate} ViewSlate */
/** @typedef {import('../hooks/useSlip.js').SlipState} SlipState */

/** @param {number} n @param {string | undefined} c */
const signed = (n, c) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n), c)}`

/** The tracked bets in figures; the panel draws it only when there are any. @param {{ slate: ViewSlate }} props */
export function TrackedBets({ slate }) {
  const bets = useTrackedBets(slate)
  const sum = trackerSummary(bets)
  const currency = bets.find((b) => b.currency)?.currency ?? ''
  const mixed = new Set(bets.filter((b) => b.stake).map((b) => b.currency)).size > 1
  const last = bets.find((b) => ['won', 'lost', 'void', 'cashed'].includes(b.status))
  const how = { won: 'won', lost: 'lost', void: 'void', cashed: 'cashed out' }[last?.status ?? ''] ?? ''
  const settled = sum.won + sum.lost
  return (
    <div>
      <dl className="mini-figures">
        <div>
          <dt>Profit / loss</dt>
          {mixed
            ? <dd className="num">— <small className="muted">mixed currencies</small></dd>
            : <dd className={`num ${sum.profit > 0 ? 'pos' : sum.profit < 0 ? 'neg' : ''}`}>{signed(sum.profit, currency)}</dd>}
        </div>
        <div><dt>ROI</dt><dd className="num">{sum.roi != null ? fmtPct(sum.roi) : '—'} <small className="muted">{nText(sum.settledWithStake)}</small></dd></div>
        <div><dt>Hit rate</dt><dd className="num">{sum.hitRate != null ? fmtPct(sum.hitRate) : '—'} <small className="muted">{nText(settled)}</small></dd></div>
        <div><dt>Pending</dt><dd className="num">{sum.pending}</dd></div>
      </dl>
      <p className="dash-line">
        {last
          ? <>Latest settled bet: <strong>{last.name}</strong>, {how}{last.profit != null && <> · {signed(last.profit, last.currency)}</>}</>
          : <span className="muted">No tracked bet has settled yet.</span>}
      </p>
    </div>
  )
}

/** @param {{ shown: SlipState['saved'], slip: SlipState, slate: ViewSlate, go: (path: string) => void }} props */
export function SavedList({ shown, slip, slate, go }) {
  const fmtOdds = useFmtOdds()
  const slates = useSlates(shown.flatMap((s) => (s.legs || []).map((l) => l.date)), slate)
  return (
    <ul aria-label="Latest saved accumulators">
      {shown.map((s) => {
        const sum = slipSummary(s)
        const { status } = gradeSlip(s, slates)
        return (
          <li key={s.id}>
            <span><strong>{s.name}</strong> <span className="muted">{sum.legs} {sum.legs === 1 ? 'selection' : 'selections'} · {sum.combinedOdds != null ? `odds ${fmtOdds(sum.combinedOdds)}` : 'not every selection has a price'}</span></span>
            <span className="dash-saved-end">
              <ResultBadge status={status} />
              <button type="button" className="btn btn--ghost" aria-label={`Open ${s.name} in the builder`} onClick={() => { slip.open(s.id); go('/builder') }}>Open</button>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
