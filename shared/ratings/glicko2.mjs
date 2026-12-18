// Glicko-2 (Glickman, "Example of the Glicko-2 system", http://www.glicko.net/glicko/glicko2.pdf).
// One rating period for one player; the paper's worked example is the unit test (ALG-G2-01).
export const SCALE = 173.7178
export const EPSILON = 1e-6

const g = (/** @type {number} */ phi) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI))
const E = (/** @type {number} */ mu, /** @type {number} */ muj, /** @type {number} */ phij) => 1 / (1 + Math.exp(-g(phij) * (mu - muj)))

/**
 * player { rating, rd, vol }; games [{ rating, rd, score }] against opponents' pre-period
 * ratings; tau the system constant (Glickman suggests 0.3–1.2). Returns the new
 * { rating, rd, vol } and the intermediate v and delta (on the Glicko-2 scale).
 */
/**
 * @param {{ rating: number, rd: number, vol: number }} player
 * @param {Array<{ rating: number, rd: number, score: number }>} games
 * @param {{ tau?: number }} [options]
 * @returns {{ rating: number, rd: number, vol: number, v: number | null, delta: number | null }}
 */
export function glicko2Update(player, games, { tau = 0.5 } = {}) {
  const mu = (player.rating - 1500) / SCALE
  const phi = player.rd / SCALE
  const sigma = player.vol
  if (!games.length) {
    // Step 6 only: an inactive player's deviation grows.
    return { rating: player.rating, rd: Math.sqrt(phi * phi + sigma * sigma) * SCALE, vol: sigma, v: null, delta: null }
  }
  const opp = games.map((x) => ({ mu: (x.rating - 1500) / SCALE, phi: x.rd / SCALE, s: x.score }))
  const v = 1 / opp.reduce((t, o) => { const e = E(mu, o.mu, o.phi); return t + g(o.phi) ** 2 * e * (1 - e) }, 0)
  const sum = opp.reduce((t, o) => t + g(o.phi) * (o.s - E(mu, o.mu, o.phi)), 0)
  const delta = v * sum
  // Step 5: the new volatility by the Illinois algorithm.
  const a = Math.log(sigma * sigma)
  const f = (/** @type {number} */ x) => (Math.exp(x) * (delta * delta - phi * phi - v - Math.exp(x))) / (2 * (phi * phi + v + Math.exp(x)) ** 2) - (x - a) / (tau * tau)
  let A = a
  /** @type {number} */
  let B
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v)
  else {
    let k = 1
    while (f(a - k * tau) < 0) k++
    B = a - k * tau
  }
  let fA = f(A)
  let fB = f(B)
  while (Math.abs(B - A) > EPSILON) {
    /** @type {number} */
    const C = A + ((A - B) * fA) / (fB - fA)
    const fC = f(C)
    if (fC * fB <= 0) { A = B; fA = fB } else fA /= 2
    B = C
    fB = fC
  }
  const vol = Math.exp(A / 2)
  const phiStar = Math.sqrt(phi * phi + vol * vol)
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v)
  const muNew = mu + phiNew * phiNew * sum
  return { rating: muNew * SCALE + 1500, rd: phiNew * SCALE, vol, v, delta }
}

/** Expected score of a against b, both { rating, rd }, on Glicko-2's scale. */
export const glicko2Expected = (/** @type {{ rating: number, rd: number }} */ a, /** @type {{ rating: number, rd: number }} */ b) => E((a.rating - 1500) / SCALE, (b.rating - 1500) / SCALE, Math.hypot(a.rd, b.rd) / SCALE)
