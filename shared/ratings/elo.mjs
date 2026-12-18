// Elo-family ratings (backlog A11; docs/research/ALGORITHMS_RESEARCH.md, "Elo and rating
// constants"). Pure functions; every constant below is quoted with its source and none of the
// research's "unverified" figures (538 NFL/MLB, tennis K, NBA margin σ) appears here.

/** Logistic expected score of A against B for rating difference dr = R_A − R_B (+ home advantage). */
export const expectedScore = (/** @type {number} */ dr) => 1 / (10 ** (-dr / 400) + 1)

/**
 * One Elo update. `score` is A's result (1 win, 0.5 draw, 0 loss); `mult` the margin-of-victory
 * multiplier (1 without one). Zero-sum: B moves by the same amount the other way.
 */
/**
 * @param {{ ra: number, rb: number, score: number, k: number, hfa?: number, mult?: number }} args
 * @returns {{ ra: number, rb: number, shift: number }}
 */
export function eloUpdate({ ra, rb, score, k, hfa = 0, mult = 1 }) {
  if (![ra, rb, k, hfa, mult].every(Number.isFinite) || !(score >= 0 && score <= 1)) throw new RangeError('eloUpdate: numbers expected, score in [0, 1]')
  const shift = k * mult * (score - expectedScore(ra + hfa - rb))
  return { ra: ra + shift, rb: rb - shift, shift }
}

/** Season carryover toward the mean: keep·R + (1 − keep)·mean. */
export const carryover = (/** @type {number} */ r, /** @type {number} */ keep, /** @type {number} */ mean) => keep * r + (1 - keep) * mean

// ---------- World Football Elo (eloratings.net method, via Wikipedia) ----------
/** Goal-difference index G: 1 for a draw or one-goal win, 1.5 for two, (11 + N)/8 for N ≥ 3. */
/** @param {number} goalDiff @returns {number} */
export function worldFootballG(goalDiff) {
  const n = Math.abs(goalDiff)
  if (!Number.isInteger(n)) throw new RangeError('goal difference must be a whole number')
  return n <= 1 ? 1 : n === 2 ? 1.5 : (11 + n) / 8
}
export const WORLD_FOOTBALL = { hfa: 100, kMin: 20, kMax: 60, source: 'https://en.wikipedia.org/wiki/World_Football_Elo_Ratings' }

// ---------- 538 NBA (Silver; MOV multiplier from 538's WNBA methodology page) ----------
export const NBA = { k: 20, hfa: 100, keep: 0.75, mean: 1505, source: 'https://www.goodreads.com/author_blog_posts/8399806-how-we-calculate-nba-elo-ratings?tab=author' }
/** (MOV + 3)^0.8 / (7.5 + 0.006 · EloDiff of the winner). */
export const nbaMovMult = (/** @type {number} */ mov, /** @type {number} */ winnerEloDiff) => (Math.abs(mov) + 3) ** 0.8 / (7.5 + 0.006 * winnerEloDiff)

// ---------- NHL (Neil Paine's republished 538 model) ----------
export const NHL = { k: 6, hfa: 50, keep: 0.7, mean: 1505, playoffMult: 1.25, source: 'https://neilpaine.substack.com/p/how-my-nhl-elo-ratings-and-forecast' }
/** MOVmult = 0.6686 · ln(MOV) + 0.8048 (overtime and shoot-out wins count as MOV 1). */
/** @param {number} mov @returns {number} */
export function nhlMovMult(mov) {
  if (!(Math.abs(mov) >= 1)) throw new RangeError('an NHL margin of victory is at least 1')
  return 0.6686 * Math.log(Math.abs(mov)) + 0.8048
}
/** Autocorrelation correction 2.05 / (WinnerEloDiff · 0.001 + 2.05). */
export const nhlAutocorr = (/** @type {number} */ winnerEloDiff) => 2.05 / (winnerEloDiff * 0.001 + 2.05)
/**
 * P(the game goes to overtime) = σ(−1.1320032 − 0.0009822 · |EloDiff|). Paine gives EloDiff
 * without a sign convention; the absolute difference is used so the chance does not depend
 * on which side is called home (an interpretation, noted).
 */
export const nhlOvertimeProb = (/** @type {number} */ eloDiff) => 1 / (1 + Math.exp(1.1320032 + 0.0009822 * Math.abs(eloDiff)))
