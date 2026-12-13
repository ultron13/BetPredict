// A provider's status on a fetch run, and the provider rows for a slate: used by the Data
// sources page, the overview and the admin console. A module of its own so the Data sources
// page can load on demand (I-09).
import { CircleCheck, CircleAlert, CircleX, CircleDashed, CircleMinus, CirclePause } from 'lucide-react'
import { ICON } from './ui.jsx'
import { PROVIDERS } from '../lib/catalog.js'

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
  unavailable: { Icon: CirclePause, label: 'Not available' }, // the model, until one is validated
  unreported: { Icon: CircleDashed, label: 'Not reported' },
}

// Statuses where the provider was actually contacted on the run.
export const ATTEMPTED = new Set(['ok', 'partial', 'empty', 'error', 'degraded'])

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
