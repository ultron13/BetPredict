// Picks are locked at kick-off (iteration 123). Until a match settled, a fetch could replace a
// source's pick, or add a new one, after the start, and it was graded like the others. Now a pick
// first seen at or after the stated kick-off is set aside in `tipHistory` (`lateAt`): shown with
// the match, never graded, counted or used. A match with no stated kick-off cannot be locked.
import { tipKey } from '../../shared/identity.mjs'

/** @typedef {{ source?: string, market?: string | null, pick?: unknown, firstSeenAt?: string | null, retrievedAt?: string | null, lateAt?: string }} LockTip */
/** @typedef {{ kickoffUtc?: string | null, tips?: LockTip[], tipHistory?: LockTip[], hasExpert?: boolean }} LockMatch */

/** Whether a match had started at `at`; false when its start is not known. @param {LockMatch} m @param {string} at */
export const startedBy = (m, at) => Date.parse(at) >= Date.parse(m.kickoffUtc ?? '')

/** When a tip was first seen, or null: a day without a time cannot be put before or after a start. @param {LockTip} t */
const firstSeen = (t) => {
  const at = t.firstSeenAt ?? t.retrievedAt
  return at && at.length > 10 && Number.isFinite(Date.parse(at)) ? at : null
}

/** Picks as late entries of the match's history: each once, and none the match already has. */
/** @param {LockMatch} m @param {LockTip[]} late @param {string} [at] */
export function noteLate(m, late, at) {
  const known = new Set([...(m.tips ?? []), ...(m.tipHistory ?? []).filter((t) => t.lateAt)].map(tipKey))
  for (const t of late) {
    const lateAt = firstSeen(t) ?? at
    if (!lateAt || known.has(tipKey(t))) continue
    known.add(tipKey(t))
    m.tipHistory = [...(m.tipHistory ?? []), { ...t, lateAt }]
  }
}

/**
 * Take the picks first seen after kick-off off an unsettled match, in place. Returns how many.
 * @param {LockMatch} m
 */
export function setAsideLate(m) {
  const tips = m.tips ?? []
  const late = tips.filter((t) => { const at = firstSeen(t); return at !== null && startedBy(m, at) })
  if (!late.length) return 0
  m.tips = tips.filter((t) => !late.includes(t))
  noteLate(m, late)
  if (m.hasExpert) m.hasExpert = m.tips.some((t) => !['oddsapi', 'model'].includes(String(t.source)))
  return late.length
}
