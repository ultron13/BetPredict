// Accumulator mathematics (backlog A5). Pure functions, no I/O.
//
// - compoundedMargin: how a per-leg bookmaker margin compounds over N legs.
// - impliedChance: the chance the prices imply (product of 1 / price; includes margin).
// - kOfN: the Poisson-binomial distribution of how many independent legs win.
// - riskBand / oneInN: the combined-probability bands used instead of "variance" labels.

/**
 * The share of a fair accumulator price the bookmaker keeps over N legs with a per-leg
 * margin m. Default convention: each leg pays (1 − m) of fair, so 1 − (1 − m)^N.
 * 'overround' convention: each leg's implied probabilities sum to 1 + m, so 1 − (1 + m)^−N.
 */
/** @param {number} m @param {number} n @param {{ convention?: 'margin' | 'overround' | string }} [options] @returns {number} */
export function compoundedMargin(m, n, { convention = 'margin' } = {}) {
  if (!(Number.isFinite(m) && m >= 0 && m < 1)) throw new RangeError(`margin must be in [0, 1), got ${m}`)
  if (!(Number.isInteger(n) && n >= 0)) throw new RangeError(`selections must be a whole number ≥ 0, got ${n}`)
  if (convention === 'margin') return 1 - (1 - m) ** n
  if (convention === 'overround') return 1 - (1 + m) ** -n
  throw new RangeError(`unknown convention ${convention}`)
}

/** Product of 1 / price over the legs (the bookmaker's implied chance, margin included). */
/** @param {number[] | null | undefined} prices @returns {number | null} */
export function impliedChance(prices) {
  if (!Array.isArray(prices) || !prices.length) return null
  if (!prices.every((o) => Number.isFinite(o) && o > 1)) return null
  return prices.reduce((p, o) => p / o, 1)
}

/**
 * Poisson-binomial: d[k] = P(exactly k of the independent legs win), k = 0..n.
 * Dynamic programming, O(n²), exact up to floating point.
 */
/** @param {Iterable<number>} probs @returns {number[]} */
export function kOfN(probs) {
  let d = [1]
  for (const p of probs) {
    if (!(Number.isFinite(p) && p >= 0 && p <= 1)) throw new RangeError(`selection probability must be in [0, 1], got ${p}`)
    const next = new Array(d.length + 1).fill(0)
    for (let k = 0; k < d.length; k++) {
      next[k] += d[k] * (1 - p)
      next[k + 1] += d[k] * p
    }
    d = next
  }
  return d
}

/** Combined-probability bands, highest first. A band holds p ≥ min. */
export const RISK_BANDS = [
  { min: 0.5, label: '≥ 50%', name: 'Likelier than not' },
  { min: 0.25, label: '25–50%', name: 'Less likely than not' },
  { min: 0.1, label: '10–25%', name: 'Unlikely' },
  { min: 0.02, label: '2–10%', name: 'Long shot' },
  { min: 0, label: '< 2%', name: 'Very long shot' },
]

/**
 * Risk levels for the automatic builder (backlog A12): a target band for the accumulator's
 * combined estimated probability, not a minimum per leg. They are the bands above, so a
 * "conservative" accumulator is one whose estimated chance is at least 25 %, whatever its
 * leg count. Below 2 % no level applies; a user can still build one by hand.
 */
export const RISK_TIERS = {
  conservative: { min: 0.25, max: 1, label: '≥ 25%' },
  balanced: { min: 0.1, max: 0.25, label: '10–25%' },
  bold: { min: 0.02, max: 0.1, label: '2–10%' },
}

/** @param {number} p */
export function riskBand(p) {
  if (!(Number.isFinite(p) && p >= 0 && p <= 1)) return null
  return RISK_BANDS.find((b) => p >= b.min)
}

/** "1 in N" with N = round(1 / p); null for p ≤ 0. */
export const oneInN = (/** @type {number} */ p) => (Number.isFinite(p) && p > 0 ? Math.round(1 / p) : null)
