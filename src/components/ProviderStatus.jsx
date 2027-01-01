// A provider's status on a fetch run, and the provider rows for a slate: used by the Data
// sources page, the overview and the admin console. A module of its own so the Data sources
// page can load on demand (I-09).
import { CircleCheck, CircleAlert, CircleX, CircleDashed, CircleMinus, CirclePause } from 'lucide-react'
import { ICON } from './ui.jsx'
import { PROVIDERS } from '../lib/providers.js'
import { fmtDateShort } from '../lib/format.js'

/** @type {Record<string, { Icon: import('lucide-react').LucideIcon, label: string }>} */
const STATUS = {
  ok: { Icon: CircleCheck, label: 'Retrieved' },
  partial: { Icon: CircleAlert, label: 'Partial' },
  empty: { Icon: CircleMinus, label: 'No items' },
  // The run found nothing new, but the picks earlier runs delivered are still on the slate.
  kept: { Icon: CircleCheck, label: 'Nothing new; earlier items kept' },
  error: { Icon: CircleX, label: 'Failed' },
  degraded: { Icon: CircleAlert, label: 'No items: page may have changed' },
  disabled: { Icon: CirclePause, label: 'Disabled' },
  not_configured: { Icon: CirclePause, label: 'Not configured' },
  // Its terms of use forbid how BetPredict uses it; off until the owner has permission.
  restricted: { Icon: CirclePause, label: 'Off: terms of use' },
  skipped: { Icon: CirclePause, label: 'Not configured' }, // slates before B10
  inactive: { Icon: CirclePause, label: 'Inactive' },
  unavailable: { Icon: CirclePause, label: 'Switched off for now' }, // the model, held back until it beats the market in a league; the note says so (iteration 181)
  // Items on the slate, and no record of the run that brought them.
  unrecorded: { Icon: CircleDashed, label: 'Run not recorded' },
  unreported: { Icon: CircleDashed, label: 'Not reported' },
}

// Statuses where the provider was actually contacted on the run.
export const ATTEMPTED = new Set(['ok', 'partial', 'empty', 'kept', 'error', 'degraded'])

/** @param {{ status: string }} props */
export function ProviderStatus({ status }) {
  const s = STATUS[status] || STATUS.unreported
  return (
    <span className={`pstatus pstatus--${status in STATUS ? status : 'unreported'}`}>
      <s.Icon {...ICON} size={14} /> {s.label}
    </span>
  )
}

/**
 * What feed validation (scripts/lib/feed-validation.mjs) left out of the last run, in words,
 * or null when nothing was: quarantined entries and removed malformed tips/probabilities.
 * @typedef {{ status?: string, at?: string | null, error?: string | null, note?: string | null, rejected?: number, pruned?: number }} ProviderRun
 * @param {ProviderRun | null | undefined} rep
 */
export function validationNote(rep) {
  const parts = []
  if (rep?.rejected && rep.rejected > 0) parts.push(`${rep.rejected} malformed ${rep.rejected === 1 ? 'entry' : 'entries'} left out`)
  if (rep?.pruned && rep.pruned > 0) parts.push(`${rep.pruned} malformed ${rep.pruned === 1 ? 'tip or price' : 'tips or prices'} removed`)
  return parts.length ? `${parts.join('; ')} by validation` : null
}

/**
 * What the model row says when the slate has its estimates: the fit and the leagues it covers
 * (S-1, 2026-12-22: the row read "Not yet fitted" beside 12 retrieved estimates).
 * @param {Array<{ league?: string | null, modelInfo?: unknown }>} matches
 */
export function modelRow(matches) {
  const mine = matches.filter((m) => m.modelInfo)
  if (!mine.length) return null
  const fitted = mine.map((m) => /** @type {{ fitDate?: string }} */ (m.modelInfo).fitDate).filter((d) => d != null).sort().at(-1)
  const leagues = [...new Set(mine.map((m) => m.league).filter(Boolean))].sort()
  return {
    method: `Dixon–Coles model${fitted ? `, fitted ${fmtDateShort(fitted)}` : ''}`,
    sports: 'Football',
    supplies: `Match probabilities and fair prices${leagues.length ? ` in ${leagues.join(', ')}` : ''}`,
  }
}

/** Provider rows for a slate: static description + that slate's ingest record + counts. */
/**
 * @param {object | null | undefined} slate the slate; its ingest record (`ingest.providers`) is read as stored
 * @param {Array<{ link?: string | null, league?: string | null, modelInfo?: unknown,
 *   tips: Array<{ source?: string, retired?: boolean }> }>} matches
 */
export function providerRows(slate, matches) {
  const raw = slate && 'ingest' in slate ? slate.ingest : null
  const ingest = /** @type {{ providers?: Record<string, ProviderRun> } | null} */ (raw && typeof raw === 'object' ? raw : null)
  const report = ingest?.providers || {}
  return PROVIDERS.map((base) => {
    const p = base.id === 'model' ? { ...base, ...modelRow(matches) } : base
    const rep = report[p.reportKey]
    const mine = (/** @type {(typeof matches)[number]} */ m) => m.tips.filter((t) => t.source != null && p.tipSources.includes(t.source))
    const items = p.id === 'bettingexpert'
      ? matches.filter((m) => String(m.link || '').includes('bettingexpert')).length
      : matches.reduce((a, m) => a + mine(m).filter((t) => !t.retired).length, 0)
    // Only retired placeholder picks: the provider delivered no predictions on this slate.
    const retired = matches.reduce((a, m) => a + mine(m).filter((t) => t.retired).length, 0)
    if (items === 0 && retired > 0) {
      return { ...p, status: 'inactive', at: null, error: null, note: `${retired} placeholder ${retired === 1 ? 'pick' : 'picks'} retired: not predictions`, items }
    }
    // "No items" beside the items earlier runs left reads as a contradiction (live 2026-12-14:
    // SoccerVital, all of the day's matches kicked off, 73 picks on the slate). So does "Not
    // reported" beside a count (O-6): the items came from a run this slate has no record of.
    const status = rep?.status === 'empty' && items > 0 ? 'kept' : rep?.status ?? (items > 0 ? 'unrecorded' : 'unreported')
    const note = [rep?.note, validationNote(rep)].filter(Boolean).join('. ') || null
    return { ...p, status, at: rep?.at ?? null, error: rep?.error ?? null, note, items }
  })
}
