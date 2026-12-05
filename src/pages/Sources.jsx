import { CircleCheck, CircleAlert, CircleX, CircleDashed, CircleMinus, CirclePause } from 'lucide-react'
import { Panel, ExternalAnchor, ICON } from '../components/ui.jsx'
import { KindTag } from '../components/predictions.jsx'
import { PROVIDERS } from '../lib/catalog.js'
import { fmtDateTime, fmtAgo, fmtInt } from '../lib/format.js'

const STATUS = {
  ok: { Icon: CircleCheck, label: 'Retrieved' },
  partial: { Icon: CircleAlert, label: 'Partial' },
  empty: { Icon: CircleMinus, label: 'No items' },
  error: { Icon: CircleX, label: 'Failed' },
  degraded: { Icon: CircleAlert, label: 'No items: page may have changed' },
  disabled: { Icon: CirclePause, label: 'Disabled' },
  not_configured: { Icon: CirclePause, label: 'Not configured' },
  skipped: { Icon: CirclePause, label: 'Not configured' }, // slates before B10
  inactive: { Icon: CirclePause, label: 'Inactive' },
  unreported: { Icon: CircleDashed, label: 'Not reported' },
}

// Statuses where the provider was actually contacted on the run.
const ATTEMPTED = new Set(['ok', 'partial', 'empty', 'error', 'degraded'])

export function ProviderStatus({ status }) {
  const s = STATUS[status] || STATUS.unreported
  return (
    <span className={`pstatus pstatus--${status in STATUS ? status : 'unreported'}`}>
      <s.Icon {...ICON} size={14} /> {s.label}
    </span>
  )
}

/** Provider rows for a slate: static description + that slate's ingest record + counts. */
export function providerRows(slate, matches) {
  const report = slate?.ingest?.providers || {}
  return PROVIDERS.map((p) => {
    const rep = report[p.reportKey]
    const mine = (m) => m.tips.filter((t) => p.tipSources.includes(t.source))
    const items = p.id === 'bettingexpert'
      ? matches.filter((m) => String(m.link || '').includes('bettingexpert')).length
      : matches.reduce((a, m) => a + mine(m).filter((t) => !t.retired).length, 0)
    // Only retired placeholder picks: the provider delivered no predictions on this slate.
    const retired = matches.reduce((a, m) => a + mine(m).filter((t) => t.retired).length, 0)
    if (items === 0 && retired > 0) {
      return { ...p, status: 'inactive', at: null, error: null, note: `${retired} placeholder ${retired === 1 ? 'pick' : 'picks'} retired: not predictions`, items }
    }
    return { ...p, status: rep?.status ?? 'unreported', at: rep?.at ?? null, error: rep?.error ?? null, note: rep?.note ?? null, items }
  })
}

export default function Sources({ slate, matches, origin }) {
  const rows = providerRows(slate, matches)
  const reported = Boolean(slate?.ingest)
  return (
    <div className="page page--sources">
      <Panel
        title="Providers"
        meta={reported
          ? `Integration report from the run that built ${slate.slateDate} (finished ${fmtDateTime(slate.ingest.finishedAt)}).`
          : `This slate (${slate.slateDate}) predates integration reports, so no provider status was recorded. Counts below are taken from the slate itself.`}
      >
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Provider</th>
                <th scope="col">Role</th>
                <th scope="col">Access</th>
                <th scope="col">Sports</th>
                <th scope="col">Supplies</th>
                <th scope="col">Status</th>
                <th scope="col" className="ta-r">Items on slate</th>
                <th scope="col">Last attempt</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="strong">
                    {p.url ? <ExternalAnchor href={p.url} label={`Open ${p.name}`}>{p.name}</ExternalAnchor> : p.name}
                  </th>
                  <td><KindTag kind={p.kind} /></td>
                  <td>{p.method}</td>
                  <td>{p.sports}</td>
                  <td>{p.supplies}</td>
                  <td>
                    <ProviderStatus status={p.status} />
                    {p.error && <span className="cell-note">{p.error}</span>}
                    {p.note && <span className="cell-note">{p.note}</span>}
                  </td>
                  <td className="ta-r num">{fmtInt(p.items)}</td>
                  <td className="num">{p.at && ATTEMPTED.has(p.status) ? fmtAgo(p.at) : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="two-col">
        <Panel title="How this slate reached you">
          <dl className="kv">
            <dt>Served from</dt>
            <dd>{origin === 'live' ? 'Live API, read from Redis (the source of truth)' : 'Static JSON snapshot (API unavailable)'}</dd>
            <dt>Slate built</dt>
            <dd>{fmtDateTime(slate.generatedAt)} <span className="muted">({fmtAgo(slate.generatedAt)})</span></dd>
            <dt>Retention</dt>
            <dd>Each slate is kept for 31 days, then expires.</dd>
          </dl>
        </Panel>
        <Panel title="What each kind of data means">
          <dl className="kv">
            <dt>Live external</dt>
            <dd>Fetched from the provider on each daily run (bettingexpert, SportsMole, Sportskeeda, The Odds API).</dd>
            <dt>Cached external</dt>
            <dd>The stored copy of that run in Redis — what the API serves between runs.</dd>
            <dt>Static snapshot</dt>
            <dd>JSON files written after settlement; used only when the API is unreachable. The curated tips are also static.</dd>
            <dt>Platform-generated</dt>
            <dd>BetPredict Model picks and the expert-consensus summary. Neither is an external opinion.</dd>
          </dl>
        </Panel>
      </div>
    </div>
  )
}
