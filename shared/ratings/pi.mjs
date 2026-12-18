// Pi-ratings (Constantinou & Fenton 2013): each team has a home and an away rating, in
// goals. Defaults from the CRAN piratings package: λ = 0.035, γ = 0.7, b = 10, c = 3
// (https://cran.r-project.org/web/packages/piratings/vignettes/README.html).
export const PI_DEFAULTS = { lambda: 0.035, gamma: 0.7, b: 10, c: 3 }

/** Expected goal difference for a rating: ĝ(R) = sign(R) · (b^(|R|/c) − 1). */
export const piExpectedGoals = (/** @type {number} */ r, /** @type {{ b?: number, c?: number }} */ { b = PI_DEFAULTS.b, c = PI_DEFAULTS.c } = {}) => Math.sign(r) * (b ** (Math.abs(r) / c) - 1)

/**
 * One match. home and away are { home, away } rating pairs; returns the new pairs and the
 * predicted goal difference. The error is dampened as ψ(e) = c · log10(1 + e); the venue
 * played moves by λψ, the other venue by γλψ.
 */
/**
 * @typedef {{ home: number, away: number }} PiRating a team's home and away ratings
 */
/**
 * @param {PiRating} home @param {PiRating} away @param {number} homeGoals @param {number} awayGoals
 * @param {Partial<typeof PI_DEFAULTS>} [opts]
 * @returns {{ predicted: number, home: PiRating, away: PiRating }}
 */
export function piUpdate(home, away, homeGoals, awayGoals, opts = {}) {
  const { lambda, gamma, b, c } = { ...PI_DEFAULTS, ...opts }
  const predicted = piExpectedGoals(home.home, { b, c }) - piExpectedGoals(away.away, { b, c })
  const observed = homeGoals - awayGoals
  const err = Math.abs(observed - predicted)
  const psi = c * Math.log10(1 + err) * Math.sign(observed - predicted)
  return {
    predicted,
    home: { home: home.home + lambda * psi, away: home.away + gamma * lambda * psi },
    away: { away: away.away - lambda * psi, home: away.home - gamma * lambda * psi },
  }
}
