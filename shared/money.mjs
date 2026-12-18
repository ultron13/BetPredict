// Exact decimal arithmetic for money and odds (B-01, ralph/hardening).
//
// Users type stakes, prices and cash-outs as decimals; floating point cannot hold most of them
// (1.005 is 1.00499999…), so Math.round(x * 100) / 100 rounded some half-cents the wrong way
// and long sums drifted. Here a number is read as the shortest decimal that prints it (what the
// user typed), scaled to a BigInt, multiplied exactly, and rounded once, half away from zero.
// Results are returned as Numbers in currency units (cents / 100), the shape the app uses.

const TEN = 10n

/** Digits after the decimal point in the shortest decimal form of `x` (1.005 → 3, 2.5e-7 → 8). */
/** @param {number} x @returns {number} */
export function decimals(x) {
  const [mant, exp] = String(Math.abs(x)).toLowerCase().split('e')
  const frac = (mant.split('.')[1] ?? '').length
  return Math.max(0, frac - Number(exp ?? 0))
}

/** `x` × 10^dp as a BigInt, exactly; throws when `x` has more than `dp` decimals or is not finite. */
/** @param {number} x @param {number} dp @returns {bigint} */
export function toUnits(x, dp) {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new TypeError(`not a finite number: ${x}`)
  if (decimals(x) > dp) throw new RangeError(`${x} has more than ${dp} decimal places`)
  const neg = x < 0
  const [mant, exp = '0'] = String(Math.abs(x)).toLowerCase().split('e')
  const [int, frac = ''] = mant.split('.')
  const shift = dp + Number(exp) - frac.length // ≥ 0, by the check above
  const units = BigInt(int + frac) * TEN ** BigInt(shift)
  return neg ? -units : units
}

/** num / den rounded half away from zero (BigInt, den > 0). */
/** @param {bigint} num @param {bigint} den @returns {bigint} */
function roundDiv(num, den) {
  const neg = num < 0n
  const a = neg ? -num : num
  const q = (2n * a + den) / (2n * den)
  return neg ? -q : q
}

/** An amount in whole cents, rounded half away from zero (1.005 → 101). */
/** @param {number} x @returns {number} */
export function toCents(x) {
  const dp = Math.max(2, decimals(x))
  return Number(roundDiv(toUnits(x, dp), TEN ** BigInt(dp - 2)))
}

export const fromCents = (/** @type {number} */ c) => c / 100

/** An amount rounded to cents (10.125 → 10.13). */
export const normalizeMoney = (/** @type {number} */ x) => fromCents(toCents(x))

/** Sum of amounts, each rounded to cents first, with no drift (1000 × 0.1 = 100). */
export const sumMoney = (/** @type {number[]} */ xs) => fromCents(xs.reduce((t, x) => t + toCents(x), 0))

/** a − b in cents. */
export const subMoney = (/** @type {number} */ a, /** @type {number} */ b) => fromCents(toCents(a) - toCents(b))

/**
 * Gross return in cents of `stake` over legs [[grade, odds]] (bookmaker convention: void = 1.00,
 * half-won = half at the price and half refunded, half-lost = half refunded, lost = 0), from
 * the exact product, rounded once. Throws on a stake ≤ 0 or a price ≤ 1 where it is used.
 */
/**
 * @param {number} stake
 * @param {Iterable<[grade: string, odds: number | null | undefined]>} legs
 * @returns {number}
 */
export function payoutCents(stake, legs) {
  if (!(stake > 0)) throw new RangeError(`stake must be positive: ${stake}`)
  let num = toUnits(stake, Math.max(2, decimals(stake)))
  let den = TEN ** BigInt(Math.max(2, decimals(stake)) - 2)
  for (const [grade, odds] of legs) {
    if (grade === 'lost') return 0
    if (grade === 'void') continue
    if (grade === 'half-lost') { den *= 2n; continue }
    if (!(typeof odds === 'number' && odds > 1)) throw new RangeError(`odds must be above 1: ${odds}`)
    const dp = decimals(odds)
    const scale = TEN ** BigInt(dp)
    const o = toUnits(odds, dp)
    if (grade === 'won') { num *= o; den *= scale } else if (grade === 'half-won') { num *= o + scale; den *= 2n * scale } else throw new RangeError(`unknown grade: ${grade}`)
  }
  return Number(roundDiv(num, den))
}
