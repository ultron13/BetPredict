// Share an accumulator by link (2026-12-18): the selections travel in the address's fragment
// (#slip=…), which browsers never send to a server, so sharing stores nothing anywhere.
// Opening the link offers the slip; it never replaces the viewer's own without asking.
import { sanitizeSlip } from '../../shared/slip.mjs'

export const SHARE_PARAM = 'slip'
/** Longer fragments are refused rather than parsed (a 30-leg slip is about 6 kB). */
export const MAX_SHARE_CHARS = 16_000

// The fields a shared leg needs; derived ones (key) are rebuilt by sanitizeSlip.
const FIELDS = ['date', 'sport', 'matchId', 'home', 'away', 'kickoff', 'kickoffUtc', 'market', 'pick', 'tier', 'prob', 'probFrom', 'odds', 'oddsKind', 'userOdds']

const toB64Url = (text) => {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromB64Url = (s) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

/** The fragment payload for a slip's legs and name. */
export function encodeSlip(slip) {
  const legs = (slip?.legs ?? []).map((l) => Object.fromEntries(FIELDS.filter((k) => l[k] != null && l[k] !== '').map((k) => [k, l[k]])))
  return toB64Url(JSON.stringify({ v: 1, n: typeof slip?.name === 'string' ? slip.name.slice(0, 60) : '', l: legs }))
}

/** The slip in a payload, cleaned like any other; null when it is missing, too long or broken. */
export function decodeSlip(payload) {
  if (typeof payload !== 'string' || !payload || payload.length > MAX_SHARE_CHARS) return null
  try {
    const raw = JSON.parse(fromB64Url(payload))
    if (raw?.v !== 1 || !Array.isArray(raw.l)) return null
    const clean = sanitizeSlip({ legs: raw.l })
    return clean.legs.length ? { legs: clean.legs, name: typeof raw.n === 'string' ? raw.n.slice(0, 60) : '' } : null
  } catch {
    return null
  }
}

/** The full link for a slip, on this site. */
export function shareUrl(slip, origin = window.location.origin) {
  return `${origin}/builder#${SHARE_PARAM}=${encodeSlip(slip)}`
}

/** A shared slip in an address fragment ("#slip=…"); null when there is none. */
export function slipFromHash(hash = window.location.hash) {
  const m = /^#?(?:.*&)?slip=([^&]+)/.exec(hash ?? '')
  return m ? decodeSlip(m[1]) : null
}
