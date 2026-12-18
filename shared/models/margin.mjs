// Normal model for a points margin (backlog A11): P(home wins) = Φ(spread / σ). σ has no
// default: the research lists the commonly quoted NBA σ of 11–13 as unverified, so a caller
// must supply a σ it has measured (e.g. the standard deviation of past margins).

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 erf; |error| < 1.5e-7). */
/** @param {number} x @returns {number} */
export function normalCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2)
  const y = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-(x * x) / 2)
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

/** P(margin > line) for an expected margin `spread` and a measured σ. */
/** @param {number} spread @param {number} sigma @param {number} [line] @returns {number} */
export function marginProb(spread, sigma, line = 0) {
  if (!(sigma > 0)) throw new RangeError('marginProb needs a measured σ > 0')
  return 1 - normalCdf((line - spread) / sigma)
}

/** Sample standard deviation of observed margins; null below 2. */
/** @param {number[]} margins @returns {number | null} */
export function marginSigma(margins) {
  if (margins.length < 2) return null
  const m = margins.reduce((a, b) => a + b, 0) / margins.length
  return Math.sqrt(margins.reduce((s, x) => s + (x - m) ** 2, 0) / (margins.length - 1))
}
