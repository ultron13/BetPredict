import { fmtDateTime, fmtDateShort } from '../lib/format.js'

/** @typedef {import('../../shared/predictions.mjs').Tip & { firstSeenAt?: string | null, retrievedAt?: string | null, replacedAt?: string, withdrawnAt?: string, lateAt?: string }} SeenTip */

/**
 * When BetPredict first had a tip (iteration 122), and whether that was after kick-off. The
 * hand-collected tips carry only a day.
 * @param {{ tip: SeenTip, kickoffUtc?: string | null }} props
 */
export function TipSeen({ tip, kickoffUtc }) {
  const at = tip.firstSeenAt ?? tip.retrievedAt ?? ''
  const t = Date.parse(at)
  if (!Number.isFinite(t)) return null
  const dayOnly = at.length === 10
  const late = !dayOnly && t >= Date.parse(kickoffUtc ?? '')
  return <span className="tip-note">First seen {dayOnly ? fmtDateShort(at) : fmtDateTime(at)}{late && ', after kick-off'}</span>
}
