// Combining forecasts and expert picks (backlog A10; docs/research/ALGORITHMS_RESEARCH.md,
// build step 7 and the worked examples). Pure functions, no I/O.
//
// Why: "4 of 5 sources agree" is not an 80 % chance. Sources copy the bookmaker favourite and
// each other, so five agreeing sources carry the evidence of far fewer independent ones. These
// functions measure that dependence and turn picks into probabilities only by stated rules.
//
// Probability vectors are { home, draw, away } (draw may be absent for two-way sports) or arrays.

/**
 * @typedef {number[] | Record<string, number>} ProbVector an array or { home, draw?, away }
 * @typedef {Record<string | number, number>} Indexed a vector seen through its keys
 * @typedef {Record<string, Record<string, number>>} Confusion confusion[i][j] = P(pick j | outcome i)
 */

const KEYS = ['home', 'draw', 'away']
/** @param {ProbVector} p @returns {Indexed} */
const at = (p) => /** @type {Indexed} */ (p)
/** @param {ProbVector} p @returns {Array<string | number>} */
const keysOf = (p) => (Array.isArray(p) ? p.map((_, i) => i) : KEYS.filter((k) => Number.isFinite(p[k])))
/** A vector of the same kind as `like`: an array for an array, else an object. @param {ProbVector} like */
const blank = (like) => /** @type {Indexed} */ (Array.isArray(like) ? [] : {})
/** @param {Indexed} p @param {Array<string | number>} keys @returns {ProbVector} */
const normalise = (p, keys) => {
  let t = 0
  for (const k of keys) t += p[k]
  if (!(t > 0)) throw new RangeError('a pool needs positive total mass')
  const out = Array.isArray(p) ? [] : /** @type {Indexed} */ ({})
  for (const k of keys) /** @type {Indexed} */ (out)[k] = p[k] / t
  return /** @type {ProbVector} */ (out)
}
/** @param {ProbVector[]} ps @param {number[] | undefined} w */
function weightsFor(ps, w) {
  const ws = w ?? ps.map(() => 1 / ps.length)
  if (ws.length !== ps.length || ws.some((x) => !(x >= 0))) throw new RangeError('one non-negative weight per forecast')
  const t = ws.reduce((a, b) => a + b, 0)
  if (!(t > 0)) throw new RangeError('weights must not all be zero')
  return ws.map((x) => x / t)
}
/** @param {ProbVector[]} ps */
function sameKeys(ps) {
  if (!ps.length) throw new RangeError('at least one forecast')
  const keys = keysOf(ps[0])
  for (const p of ps) {
    const k = keysOf(p)
    if (k.length !== keys.length || k.some((x, i) => x !== keys[i])) throw new RangeError('forecasts must cover the same outcomes')
  }
  return keys
}

/**
 * Linear opinion pool: the weighted average (equal weights by default).
 * @param {ProbVector[]} ps @param {number[]} [weights]
 * @returns {ProbVector}
 */
export function linearPool(ps, weights) {
  const keys = sameKeys(ps)
  const w = weightsFor(ps, weights)
  const out = blank(ps[0])
  for (const k of keys) out[k] = ps.reduce((s, p, i) => s + w[i] * at(p)[k], 0)
  return normalise(out, keys)
}

/**
 * Logarithmic pool: the normalised weighted geometric mean. Unlike the linear pool it is
 * externally Bayesian, and an outcome any forecaster rules out (p = 0) gets 0.
 * @param {ProbVector[]} ps @param {number[]} [weights]
 * @returns {ProbVector}
 */
export function logPool(ps, weights) {
  const keys = sameKeys(ps)
  const w = weightsFor(ps, weights)
  const out = blank(ps[0])
  for (const k of keys) out[k] = ps.some((p) => at(p)[k] === 0) ? 0 : Math.exp(ps.reduce((s, p, i) => s + w[i] * Math.log(at(p)[k]), 0))
  return normalise(out, keys)
}

/**
 * Effective number of independent sources among m with pairwise correlation ρ:
 * n_eff = m / (1 + (m − 1)ρ). ρ = 0 gives m; ρ = 1 gives 1; the limit as m → ∞ is 1/ρ.
 * (The textbook equicorrelated-variance formula.)
 * @param {number} m @param {number} rho
 */
export function nEff(m, rho) {
  if (!Number.isInteger(m) || m < 1) throw new RangeError('m must be a whole number ≥ 1')
  if (!(rho >= 0 && rho <= 1)) throw new RangeError('rho must be in [0, 1]')
  return m / (1 + (m - 1) * rho)
}

/**
 * A pick's likelihood under a symmetric-accuracy model: P(pick = i | outcome = i) = a and
 * P(pick = j | outcome = i) = (1 − a)/(K − 1) for each of the other K − 1 outcomes.
 * @param {number | undefined} accuracy
 * @param {string[]} [keys]
 * @returns {Confusion}
 */
export function symmetricConfusion(accuracy, keys = KEYS) {
  if (accuracy === undefined || !(accuracy > 0 && accuracy < 1)) throw new RangeError('accuracy must be in (0, 1)')
  const off = (1 - accuracy) / (keys.length - 1)
  return Object.fromEntries(keys.map((i) => [i, Object.fromEntries(keys.map((j) => [j, i === j ? accuracy : off]))]))
}

/**
 * Naive Bayes update of a prior (usually the de-margined market) by expert picks:
 * posterior(i) ∝ prior(i) · Π_s P(pick_s | outcome = i)^t. Each pick is { outcome, accuracy }
 * or { outcome, confusion } (confusion[i][j] = P(pick j | outcome i)). Naive Bayes assumes the
 * picks are independent given the result; `temper` t < 1 (e.g. n_eff / n) discounts that when
 * they are not. Returns the posterior with the prior's keys.
 * @param {Record<string, number>} prior
 * @param {Array<{ outcome: string, accuracy?: number, confusion?: Confusion }>} picks
 * @param {{ temper?: number }} [opts]
 * @returns {Record<string, number>}
 */
export function naiveBayes(prior, picks, { temper = 1 } = {}) {
  const keys = KEYS.filter((k) => Number.isFinite(prior[k]))
  if (!(temper > 0 && temper <= 1)) throw new RangeError('temper must be in (0, 1]')
  /** @type {Record<string, number>} */
  const post = {}
  for (const i of keys) {
    let lik = 1
    for (const pk of picks) {
      if (!keys.includes(pk.outcome)) throw new RangeError(`pick outcome ${pk.outcome} is not one of ${keys.join(', ')}`)
      const c = pk.confusion ?? symmetricConfusion(pk.accuracy, keys)
      lik *= c[i][pk.outcome] ** temper
    }
    post[i] = prior[i] * lik
  }
  return /** @type {Record<string, number>} */ (normalise(post, keys))
}

/**
 * Cohen's κ for two sources' categorical picks on the same matches ([a, b] pairs):
 * (p_o − p_e) / (1 − p_e), where p_e is the agreement expected from each source's own pick
 * frequencies. 1 = always agree, 0 = chance agreement. Null below 2 pairs, or when chance
 * agreement is already 1 (both always pick the same single outcome: κ is undefined).
 * @param {Array<[unknown, unknown]>} pairs
 * @returns {number | null}
 */
export function cohenKappa(pairs) {
  const n = pairs.length
  if (n < 2) return null
  const cats = [...new Set(pairs.flat())]
  const po = pairs.filter(([a, b]) => a === b).length / n
  let pe = 0
  for (const c of cats) pe += (pairs.filter(([a]) => a === c).length / n) * (pairs.filter(([, b]) => b === c).length / n)
  return pe === 1 ? null : (po - pe) / (1 - pe)
}

/**
 * Share of a source's picks that are the market favourite: [{ pick, favourite }] → { rate, n }.
 * @param {Array<{ pick?: unknown, favourite?: unknown }>} picks
 */
export function favCopyRate(picks) {
  const scored = picks.filter((p) => p.pick != null && p.favourite != null)
  return { n: scored.length, rate: scored.length ? scored.filter((p) => p.pick === p.favourite).length / scored.length : null }
}

/**
 * A source's confusion matrix from its settled picks, shrunk toward a symmetric prior with
 * accuracy `priorAccuracy` (e.g. how often the market favourite wins) by `strength`
 * pseudo-matches per outcome row: row i = (counts[i][j] + k·prior[i][j]) / (n_i + k).
 * With no data it is the prior; with much data, the source's own record.
 */
/**
 * @param {Record<string, Record<string, number> | undefined> | null | undefined} counts
 * @param {{ priorAccuracy?: number, strength?: number, keys?: string[] }} [opts]
 * @returns {Confusion}
 */
export function confusionPosterior(counts, { priorAccuracy, strength = 20, keys = KEYS } = {}) {
  if (!(strength > 0)) throw new RangeError('strength must be > 0')
  const prior = symmetricConfusion(priorAccuracy, keys)
  return Object.fromEntries(keys.map((i) => {
    const row = counts?.[i] ?? {}
    const n = keys.reduce((s, j) => s + (row[j] ?? 0), 0)
    return [i, Object.fromEntries(keys.map((j) => [j, ((row[j] ?? 0) + strength * prior[i][j]) / (n + strength)]))]
  }))
}

/**
 * "≈ n independent" for n agreeing sources, one decimal: null when ρ has not been measured
 * or fewer than 2 sources picked (a single source is trivially one independent source).
 * @param {number} n @param {number | null | undefined} rho
 * @returns {number | null}
 */
export function independentSources(n, rho) {
  if (!Number.isInteger(n) || n < 2 || rho == null) return null
  return Math.round(nEff(n, rho) * 10) / 10
}

/** Minimum matches both sources picked before their κ counts toward ρ. */
export const MIN_PAIR_MATCHES = 20

/**
 * Pairwise dependence of the expert sources from settled history. `matches` is a list of
 * { [source]: outcome } maps (one per match, experts' match-result picks). For each pair
 * picked together at least MIN_PAIR_MATCHES times: κ and n. ρ is the n-weighted mean κ,
 * clipped to [0, 1] (negative κ treated as independent), or null when no pair qualifies.
 * κ stands in for the intraclass correlation of the picks, which it approximates.
 * @param {Array<Record<string, unknown>>} matches
 * @param {{ minPair?: number }} [opts]
 */
export function sourceDependence(matches, { minPair = MIN_PAIR_MATCHES } = {}) {
  /** @type {Map<string, Array<[unknown, unknown]>>} */
  const together = new Map()
  for (const m of matches) {
    const srcs = Object.keys(m).sort()
    for (let i = 0; i < srcs.length; i++) {
      for (let j = i + 1; j < srcs.length; j++) {
        const key = `${srcs[i]}|${srcs[j]}`
        const list = together.get(key) ?? /** @type {Array<[unknown, unknown]>} */ (together.set(key, []).get(key))
        list.push([m[srcs[i]], m[srcs[j]]])
      }
    }
  }
  const pairs = [...together.entries()].map(([key, ps]) => {
    const [a, b] = key.split('|')
    return { a, b, n: ps.length, kappa: cohenKappa(ps) }
  }).sort((x, y) => y.n - x.n || x.a.localeCompare(y.a))
  const used = pairs.filter((p) => p.n >= minPair && p.kappa != null)
  const n = used.reduce((s, p) => s + p.n, 0)
  const rho = n ? Math.min(1, Math.max(0, used.reduce((s, p) => s + p.n * (p.kappa ?? 0), 0) / n)) : null
  return { rho, pairsUsed: used.length, matchesUsed: n, minPair, pairs }
}
