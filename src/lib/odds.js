// Odds formats. Prices are stored and computed as decimal odds everywhere; this only changes how
// they are shown. A viewer in the UK reads "6/4", one in the US "+150", most others "2.50".

export const ODDS_FORMATS = [
  { id: 'decimal', label: 'Decimal', example: '2.50' },
  { id: 'fractional', label: 'Fractional', example: '6/4' },
  { id: 'american', label: 'American', example: '+150' },
]
export const ODDS_FORMAT_IDS = ODDS_FORMATS.map((f) => f.id)

/**
 * Decimal odds as a fraction a bookmaker would print: 2.0 → "Evens", 2.5 → "3/2", 1.91 → "10/11".
 * The smallest denominator (up to 20) within 0.005 of the exact price wins; failing that, the
 * closest one. Null for prices of 1.00 or less, which have no fractional form.
 */
export function toFractional(decimal) {
  if (!Number.isFinite(decimal) || decimal <= 1) return null
  const x = decimal - 1
  if (Math.abs(x - 1) < 1e-9) return 'Evens'
  let best = null
  for (let d = 1; d <= 20; d++) {
    const n = Math.round(x * d)
    if (n < 1) continue
    const err = Math.abs(n / d - x)
    if (err <= 0.005 + 1e-9) return `${n}/${d}`
    if (!best || err < best.err) best = { n, d, err }
  }
  if (!best) return `1/${Math.round(1 / x)}`
  return `${best.n}/${best.d}`
}

/** Decimal odds as American (moneyline) odds: 2.5 → "+150", 1.5 → "−200". Null at 1.00 or less. */
export function toAmerican(decimal) {
  if (!Number.isFinite(decimal) || decimal <= 1) return null
  const x = decimal - 1
  const v = x >= 1 ? Math.round(x * 100) : Math.round(100 / x)
  return `${x >= 1 ? '+' : '−'}${v.toLocaleString('en-GB')}`
}

export const fmtDecimal = (o) => (Number.isFinite(o) ? o.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—')

/** Decimal odds in the given format; decimal when the other form does not exist. */
export function formatOdds(o, format = 'decimal') {
  if (!Number.isFinite(o)) return '—'
  if (format === 'fractional') return toFractional(o) ?? fmtDecimal(o)
  if (format === 'american') return toAmerican(o) ?? fmtDecimal(o)
  return fmtDecimal(o)
}

// The viewer's chosen format, set by usePrefs before each render. Module state so the many
// fmtOdds call sites need no extra argument.
let current = 'decimal'
export const currentOddsFormat = () => current
export function setCurrentOddsFormat(f) {
  current = ODDS_FORMAT_IDS.includes(f) ? f : 'decimal'
}
