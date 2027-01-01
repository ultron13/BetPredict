// The 95% range shown beside every hit rate. Apart from metrics.mjs (iteration 206): the main script needs only
// this, and carried the normal quantile and the gamma function to work out one number.

/** Rates from fewer graded picks than this are flagged as a small sample everywhere. */
export const SMALL_SAMPLE = 20

/** The normal quantile for a 95% interval: exactly what metrics.mjs `normInv` gives (a test checks). */
export const Z95 = 1.9599639845400556

/** @param {number} k @param {number} n */
export function checkCounts(k, n) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n) throw new RangeError(`impossible count ${k} of ${n}`)
}

/**
 * Wilson score interval for k successes in n trials (Brown, Cai & DasGupta 2001), at 95% unless another
 * normal quantile is given. Null when n = 0.
 * @param {number} k @param {number} n @param {number} [z]
 * @returns {[number, number] | null}
 */
export function wilson95(k, n, z = Z95) {
  checkCounts(k, n)
  if (n === 0) return null
  const p = k / n
  const z2 = z * z
  const den = 1 + z2 / n
  const centre = (p + z2 / (2 * n)) / den
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den
  return [Math.max(0, centre - half), Math.min(1, centre + half)]
}
