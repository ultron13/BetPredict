// Sequential comparison of two probability forecasters with e-values (M-30; Henzi & Ziegel,
// "Valid sequential inference on probability forecast performance", arXiv:2103.08402, §3;
// docs/research/BOOKS_RESEARCH.md).
//
// H0: forecaster A (the model) is at least as good as B (the market) in Brier score, match by
// match: E[ L_A − L_B | past ] ≤ 0. Each settled match gives the e-value
//     e_t = 1 + λ_t · (L_A − L_B),
// with λ_t ≥ 0 chosen from earlier matches only. Brier loss of a three-way forecast lies in
// [0, 2], so the difference lies in [−2, 2], and λ_t ≤ LAMBDA_MAX < 1/2 keeps e_t > 0. Under H0
// each e_t has conditional mean ≤ 1, so the running product is a nonnegative supermartingale
// and, by Ville's inequality, it ever reaches 1/α with probability at most α, however long
// it is watched and whenever it is looked at. That is what a repeated fixed-sample test
// cannot give (Henzi & Ziegel, §1).

export const ALPHA = 0.05
export const THRESHOLD = 1 / ALPHA
export const LAMBDA_MAX = 0.45

/** Brier loss (sum of squared errors) of a probability vector for the outcome index `o`. */
/** @param {number[]} probs @param {number} o @returns {number} */
export function brierLoss(probs, o) {
  return probs.reduce((s, p, i) => s + (p - (i === o ? 1 : 0)) ** 2, 0)
}

/**
 * The betting fraction from the past differences: the "aGRAPA" rule (Waudby-Smith & Ramdas),
 * mean / (variance + mean²), clipped to [0, LAMBDA_MAX]. Predictable: it never sees d_t.
 * A weak prior (one pseudo-difference of 0 with variance 1) keeps the first bets small.
 */
/** @param {number} n @param {number} sum @param {number} sumSq @returns {number} */
function lambdaFrom(n, sum, sumSq) {
  const mean = sum / (n + 1)
  const second = (sumSq + 1) / (n + 1) // E[d²], prior 1
  const lam = mean / Math.max(second, 1e-9)
  return Math.min(Math.max(lam, 0), LAMBDA_MAX)
}

/**
 * The e-process over differences d_t = L_A − L_B (each in [−2, 2]), in order. Returns the
 * final value, its running maximum, and the first step (1-based) at which it reached the
 * threshold, or null.
 */
/**
 * @param {Iterable<number>} diffs
 * @param {{ threshold?: number }} [options]
 * @returns {{ e: number, max: number, n: number, rejectedAt: number | null, rejected: boolean }}
 */
export function eProcess(diffs, { threshold = THRESHOLD } = {}) {
  let e = 1
  let max = 1
  /** @type {number | null} */
  let at = null
  let n = 0
  let sum = 0
  let sumSq = 0
  for (const d of diffs) {
    if (!(d >= -2 && d <= 2)) throw new RangeError(`eProcess: a Brier difference must lie in [-2, 2], not ${d}`)
    const lam = lambdaFrom(n, sum, sumSq)
    e *= 1 + lam * d
    n++
    sum += d
    sumSq += d * d
    if (e > max) max = e
    if (at === null && e >= threshold) at = n
  }
  return { e, max, n, rejectedAt: at, rejected: at !== null }
}
