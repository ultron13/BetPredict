// Decimal prices shown as fractional or American odds (iteration 124). Display only: prices are
// stored, multiplied and exported as decimals.

export const ODDS_FORMATS = /** @type {const} */ (['decimal', 'fractional', 'american'])
/** @typedef {typeof ODDS_FORMATS[number]} OddsFormat */
/** @param {unknown} f @returns {f is OddsFormat} */
export const isOddsFormat = (f) => /** @type {readonly unknown[]} */ (ODDS_FORMATS).includes(f)

/** @param {number} n */
const two = (n) => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** The way bookmakers write these, not in lowest terms. @type {Record<string, string>} */
const CUSTOM = { '1/1': 'Evens', '2/3': '4/6', '3/2': '6/4', '10/3': '100/30' }

/**
 * The simplest fraction that is the same price to two decimals ("6/4" for 2.50), or the price
 * to 1 ("46.83/1") when only an odd-looking one would be.
 * @param {number} o
 */
function fractional(o) {
  const same = o.toFixed(2)
  // Very short prices are "1/20", "1/100": the simplest match for 1.01 would be 1/67.
  if (o < 1.1) return `1/${Math.round(1 / (o - 1))}`
  for (let d = 1; d <= (o < 2 ? 100 : o < 10 ? 12 : 2); d++) {
    const n = Math.round((o - 1) * d)
    if (n && (1 + n / d).toFixed(2) === same) return CUSTOM[`${n}/${d}`] ?? `${n.toLocaleString('en-GB')}/${d}`
  }
  return `${two(o - 1)}/1`
}

/** Profit on 100 staked ("+150"), or the stake that wins 100 ("−200"). @param {number} o */
function american(o) {
  const n = Math.round(o < 2 ? 100 / (o - 1) : (o - 1) * 100)
  return `${o < 2 && n > 100 ? '−' : '+'}${n.toLocaleString('en-GB')}`
}

/** A decimal price in the reader's format; "—" for none. @param {number | null | undefined} o @param {OddsFormat} [format] */
export function formatOdds(o, format = 'decimal') {
  if (typeof o !== 'number' || !Number.isFinite(o)) return '—'
  // 1.00 pays nothing back on top: it has no fractional or American form.
  if (format === 'decimal' || o < 1.005) return two(o)
  return format === 'american' ? american(o) : fractional(o)
}
