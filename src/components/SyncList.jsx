// The Overview's "Recently updated sources" rows, far down the page: loaded apart from the main
// script (iteration 146), as the app starts on the Overview.
import { ProviderStatus, providerRows } from './ProviderStatus.jsx'
import { fmtInt, fmtDateTime, fmtAgo } from '../lib/format.js'

/** @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate, matches: import('../lib/matches.js').ViewMatch[] }} props */
export function SyncList({ slate, matches }) {
  // Most recently updated first; providers with no run on this slate last.
  const providers = providerRows(slate, matches).sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
  return (
    <ul className="sync-list">
      {providers.map((p) => (
        <li key={p.id}>
          <span className="sync-who"><span className="sync-name">{p.name}</span> <ProviderStatus status={p.status} /></span>
          <span className="num muted">{p.items != null ? fmtInt(p.items) : '—'}</span>
          <span className="muted sync-at">{p.at ? <time dateTime={p.at} title={fmtDateTime(p.at)}>{fmtAgo(p.at)}</time> : p.status === 'unrecorded' ? '—' : 'not run'}</span>
        </li>
      ))}
    </ul>
  )
}
