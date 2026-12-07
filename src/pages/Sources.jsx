import { CircleCheck, CircleAlert, CircleX, CircleDashed, CircleMinus, CirclePause } from 'lucide-react'
import { Panel, ExternalAnchor, ICON } from '../components/ui.jsx'
import { KindTag } from '../components/predictions.jsx'
import { PROVIDERS, sportMeta } from '../lib/catalog.js'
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

/**
 * Which competitions' tipped matches a result source lists (I-03), over the 31-day window,
 * each fixture once. A match no source lists can never be settled.
 */
export function SettlementCoverage({ coverage }) {
  if (!coverage) return <p className="muted panel-pad">Settlement coverage was not reported by this server.</p>
  const { totals, rows } = coverage
  return (
    <>
      <p className="panel-pad">
        {totals.noSource
          ? `${fmtInt(totals.noSource)} tipped ${totals.noSource === 1 ? 'match has' : 'matches have'} no result source: no configured source (football-data.org's free plan; The Odds API for basketball and cricket when its key is set) lists ${totals.noSource === 1 ? 'it' : 'them'}, so ${totals.noSource === 1 ? 'it' : 'they'} cannot be settled. ${fmtInt(totals.noSourceFinal)} ${totals.noSourceFinal === 1 ? 'is' : 'are'} 48 h past kick-off and shown as "No result source" instead of pending.`
          : 'Every tipped match is listed by a result source, or is still waiting for its first check.'}
      </p>
      <div className="table-scroll">
        <table className="data-table" aria-label="Settlement coverage per competition">
          <thead>
            <tr>
              <th scope="col">Sport</th>
              <th scope="col">Competition</th>
              <th scope="col" className="ta-r">Tipped</th>
              <th scope="col" className="ta-r">Settled</th>
              <th scope="col" className="ta-r">Listed, not settled yet</th>
              <th scope="col" className="ta-r">No result source</th>
              <th scope="col" className="ta-r">Not checked yet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.sport}|${r.competition}`}>
                <td>{sportMeta(r.sport).name || r.sport}</td>
                <th scope="row">{r.competition}</th>
                <td className="ta-r num">{fmtInt(r.tipped)}</td>
                <td className="ta-r num">{fmtInt(r.settled)}</td>
                <td className="ta-r num">{fmtInt(r.listed)}</td>
                <td className="ta-r num">{fmtInt(r.noSource)}</td>
                <td className="ta-r num">{fmtInt(r.unchecked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default function Sources({ slate, matches, origin, stats }) {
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

      <Panel title="Settlement coverage" meta="Tipped matches over the last 31 days, each fixture once, by whether a result source lists them.">
        <SettlementCoverage coverage={stats?.coverage} />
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
