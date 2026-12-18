// Removing the bookmaker margin from decimal odds (backlog A1).
//
// A book's raw implied probabilities π_i = 1/o_i sum to the booksum B > 1; the excess
// is the margin. How it is removed matters, because books do not spread it evenly
// (the favourite–longshot bias). See docs/research/ALGORITHMS_RESEARCH.md,
// "Proportional de-margining discards the favourite–longshot bias".
//
//   proportional  p_i = π_i / B                          (least accurate; reference only)
//   additive      p_i = π_i − (B − 1)/n                  (= Buchdahl's margin ∝ odds)
//   power         p_i = π_i^k,  Σ π_i^k = 1              (default: Clarke, Kovalchik & Ingram 2017)
//   shin          p_i = (√(z² + 4(1−z)π_i²/B) − z) / (2(1−z)),  Σ p_i = 1   (Shin 1993;
//                 the form used by Jullien & Salanié and by the `implied` and mberk/shin packages)
//   oddsRatio     p_i/(1−p_i) = (π_i/(1−π_i)) / c,  Σ p_i = 1
//
// Every one-parameter method is a monotone root-find, solved by bisection to machine
// precision. Probabilities are returned unrounded; round only for display.

export const DEMARGIN_METHODS = ['proportional', 'additive', 'power', 'shin', 'oddsRatio']
export const DEFAULT_METHOD = 'power'

/** Raw implied probabilities 1/o. Throws RangeError unless every price is a finite decimal price > 1. */
/** @param {unknown} odds @returns {number[]} */
export function impliedRaw(odds) {
  if (!Array.isArray(odds) || odds.length < 2) throw new RangeError('a book needs at least two prices')
  return odds.map((o) => {
    if (typeof o !== 'number' || !Number.isFinite(o) || o <= 1) throw new RangeError(`not a decimal price above 1: ${o}`)
    return 1 / o
  })
}

const sum = (/** @type {number[]} */ xs) => xs.reduce((a, b) => a + b, 0)

/** Σ 1/o_i: 1 for a fair book, above 1 when the book carries a margin. */
export const booksum = (/** @type {number[]} */ odds) => sum(impliedRaw(odds))

/**
 * Root of a function that is monotone on [lo, hi] and changes sign there.
 * 200 halvings reach the limit of double precision for any bracket used here.
 */
/** @param {(x: number) => number} f @param {number} lo @param {number} hi @returns {number} */
function bisect(f, lo, hi) {
  let flo = f(lo)
  if (flo === 0) return lo
  if (flo * f(hi) > 0) throw new RangeError('no root in bracket')
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    const fm = f(mid)
    if (fm === 0) return mid
    if (flo * fm < 0) hi = mid
    else { lo = mid; flo = fm }
  }
  return (lo + hi) / 2
}

/** @type {(pi: number[], B: number, z: number) => number[]} */
const shinProbs = (pi, B, z) => pi.map((p) => (Math.sqrt(z * z + 4 * (1 - z) * p * p / B) - z) / (2 * (1 - z)))
/** @type {(pi: number[], c: number) => number[]} */
const orProbs = (pi, c) => pi.map((p) => { const o = p / (1 - p) / c; return o / (1 + o) })

// Within this many units of 1, the book is treated as fair: every method returns π.
const FAIR = 1e-12

/**
 * De-margin a book of decimal odds (one price per mutually exclusive outcome).
 * Returns { method, probs, param, booksum }: `param` is the method's fitted parameter
 * (additive: M/n; power: k; shin: z; oddsRatio: c; proportional: null).
 */
/**
 * @typedef {{ method: string, probs: number[], param: number | null, booksum: number }} Demargined
 */
/** @param {number[]} odds @param {string} [method] @returns {Demargined} */
export function demargin(odds, method = DEFAULT_METHOD) {
  if (!DEMARGIN_METHODS.includes(method)) throw new RangeError(`unknown de-margining method: ${method}`)
  const pi = impliedRaw(odds)
  const B = sum(pi)
  const n = pi.length
  const out = (/** @type {number[]} */ probs, /** @type {number | null} */ param) => ({ method, probs, param, booksum: B })
  const fair = Math.abs(B - 1) < FAIR

  switch (method) {
    case 'proportional':
      return out(pi.map((p) => p / B), null)
    case 'additive': {
      const m = (B - 1) / n
      const probs = pi.map((p) => p - m)
      if (probs.some((p) => p <= 0)) throw new RangeError('additive de-margining gives a non-positive probability for this book')
      return out(probs, m)
    }
    case 'power': {
      if (fair) return out(pi.slice(), 1)
      // Σ π^k falls from n (k → 0) towards 0 as k grows, so one root exists for any B.
      const k = bisect((k) => sum(pi.map((p) => p ** k)) - 1, 1e-9, 100)
      return out(pi.map((p) => p ** k), k)
    }
    case 'shin': {
      if (fair) return out(pi.slice(), 0)
      if (B < 1) throw new RangeError('Shin needs a book with a margin (booksum above 1)')
      // At z = 0 the probabilities sum to √B > 1; the sum falls as z rises.
      const z = bisect((z) => sum(shinProbs(pi, B, z)) - 1, 0, 0.999)
      return out(shinProbs(pi, B, z), z)
    }
    case 'oddsRatio': {
      if (fair) return out(pi.slice(), 1)
      // Bisect on log c: the probability sum falls monotonically as c grows.
      const lc = bisect((lc) => sum(orProbs(pi, Math.exp(lc))) - 1, -30, 30)
      return out(orProbs(pi, Math.exp(lc)), Math.exp(lc))
    }
  }
  /* c8 ignore next */
  throw new RangeError(`unknown de-margining method: ${method}`) // unreachable: checked above
}

/**
 * Shin's method for a two-way market, in closed form. With two outcomes Shin reduces to
 * the additive method: p_a = 1/a − (1/a + 1/b − 1)/2.
 */
/** @param {number} a @param {number} b @returns {[number, number]} */
export function shinTwoWay(a, b) {
  const [pa, pb] = impliedRaw([a, b])
  const half = (pa + pb - 1) / 2
  return [pa - half, pb - half]
}
