// Dixon–Coles score matrix: one probability grid that prices every football market
// consistently (backlog A4). See docs/research/ALGORITHMS_RESEARCH.md, "One Dixon–Coles
// score matrix should price every football market".
//
// P(i, j) = τ(i, j) · Pois(i; λ) · Pois(j; μ) for home goals i and away goals j, with the
// Dixon & Coles (1997) low-score correction
//   τ(0,0) = 1 − λμρ, τ(0,1) = 1 + λρ, τ(1,0) = 1 + μρ, τ(1,1) = 1 − ρ, otherwise 1,
// valid for max(−1/λ, −1/μ) ≤ ρ ≤ min(1/(λμ), 1). τ adds zero net mass and leaves both
// marginals Poisson, so totals and team totals do not depend on ρ.
//
// The grid is truncated at N goals a side; `truncatedMass` reports how much of the
// distribution the grid holds and the cells are renormalised to sum to 1.
//
// Every market is settled as stake fractions { win, push, lose } that sum to 1. Lines are
// multiples of 0.25: whole lines can push, half lines cannot, quarter lines split the
// stake into the two neighbouring half-stakes. Fair odds = (1 − push) / win.

/** Poisson probability mass P(K = k) for rate `lambda`. */
/**
 * @typedef {{ lambda: number, mu: number, rho: number, N: number, truncatedMass: number, p: number[][] }} ScoreMatrix
 * @typedef {{ market: string, pick: string, line?: number, team?: string }} MarketSpec
 * @typedef {{ win: number, push: number, lose: number }} Settlement
 * @typedef {(i: number, j: number) => Settlement} Settler
 */

/** @param {number} k @param {number} lambda @returns {number} */
export function poissonPmf(k, lambda) {
  if (!Number.isInteger(k) || k < 0) return 0
  let p = Math.exp(-lambda)
  for (let i = 1; i <= k; i++) p *= lambda / i
  return p
}

/** Dixon–Coles low-score correction factor. */
/** @param {number} i @param {number} j @param {number} lambda @param {number} mu @param {number} rho @returns {number} */
export function dcTau(i, j, lambda, mu, rho) {
  if (i === 0 && j === 0) return 1 - lambda * mu * rho
  if (i === 0 && j === 1) return 1 + lambda * rho
  if (i === 1 && j === 0) return 1 + mu * rho
  if (i === 1 && j === 1) return 1 - rho
  return 1
}

/** The admissible range of ρ for rates λ and μ: every τ stays non-negative. */
/** @param {number} lambda @param {number} mu @returns {[number, number]} */
export function rhoBounds(lambda, mu) {
  return [Math.max(-1 / lambda, -1 / mu), Math.min(1 / (lambda * mu), 1)]
}

/**
 * ρ moved into its admissible range for λ and μ. For forecasting only (M-32): a fitted ρ is
 * valid for the rates it was fitted on, but filtered or published strengths can give a pair of
 * rates it never saw, and a forecast must then still be a distribution.
 */
/** @param {number} rho @param {number} lambda @param {number} mu @returns {number} */
export function clampRho(rho, lambda, mu) {
  const [lo, hi] = rhoBounds(lambda, mu)
  return Math.min(Math.max(rho, lo), hi)
}

/** @type {(x: unknown) => x is number} */
const isRate = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0

/**
 * Build the matrix. Throws RangeError for non-positive rates, N < 3, or ρ outside its
 * admissible range (it is not clamped: a fitted ρ outside the range is a fitting bug).
 */
/** @param {number} lambda @param {number} mu @param {number} [rho] @param {number} [N] @returns {ScoreMatrix} */
export function scoreMatrix(lambda, mu, rho = 0, N = 10) {
  if (!isRate(lambda) || !isRate(mu)) throw new RangeError(`goal rates must be positive: λ=${lambda}, μ=${mu}`)
  if (!Number.isInteger(N) || N < 3) throw new RangeError(`grid size must be an integer ≥ 3, got ${N}`)
  const [lo, hi] = rhoBounds(lambda, mu)
  if (!(rho >= lo && rho <= hi)) throw new RangeError(`ρ = ${rho} is outside [${lo}, ${hi}] for λ=${lambda}, μ=${mu}`)
  const ph = Array.from({ length: N + 1 }, (_, i) => poissonPmf(i, lambda))
  const pa = Array.from({ length: N + 1 }, (_, j) => poissonPmf(j, mu))
  const raw = ph.map((x, i) => pa.map((y, j) => dcTau(i, j, lambda, mu, rho) * x * y))
  const mass = raw.flat().reduce((a, b) => a + b, 0)
  return { lambda, mu, rho, N, truncatedMass: mass, p: raw.map((row) => row.map((x) => x / mass)) }
}

// ---------------------------------------------------------------------------
// Settlement

const WIN = { win: 1, push: 0, lose: 0 }
const LOSE = { win: 0, push: 0, lose: 1 }
const PUSH = { win: 0, push: 1, lose: 0 }

/** Settle an amount already adjusted by its line: above 0 wins, 0 pushes, below 0 loses. */
/** @type {(x: number) => Settlement} */
const bySign = (x) => (x > 0 ? WIN : x < 0 ? LOSE : PUSH)

/** @param {unknown} line */
function checkLine(line) {
  if (typeof line !== 'number' || !Number.isFinite(line) || !Number.isInteger(line * 4)) {
    throw new RangeError(`a line must be a multiple of 0.25, got ${line}`)
  }
}

/**
 * Settlement of a line market for one score, given the side's margin before the line
 * (`margin(i, j)`) and the line added to it. Quarter lines average two half-stakes.
 */
/** @param {(i: number, j: number) => number} margin @param {number} line @returns {Settler} */
function lineSettler(margin, line) {
  checkLine(line)
  if (Number.isInteger(line * 2)) return (i, j) => bySign(margin(i, j) + line)
  const a = line - 0.25
  const b = line + 0.25
  return (i, j) => {
    const x = bySign(margin(i, j) + a)
    const y = bySign(margin(i, j) + b)
    return { win: (x.win + y.win) / 2, push: (x.push + y.push) / 2, lose: (x.lose + y.lose) / 2 }
  }
}

/** @type {(cond: (i: number, j: number) => boolean) => Settler} */
const when = (cond) => (i, j) => (cond(i, j) ? WIN : LOSE)

/** @type {Record<string, Settler>} */
const ONE_X_TWO = {
  home: when((i, j) => i > j),
  draw: when((i, j) => i === j),
  away: when((i, j) => i < j),
}
/** @type {Record<string, Settler>} */
const DOUBLE = {
  '1X': when((i, j) => i >= j),
  X2: when((i, j) => i <= j),
  12: when((i, j) => i !== j),
}

/**
 * Can every spec avoid a full loss on some final score (0..N each side)? False means the
 * selections contradict each other: whatever the model, the chance all of them win is 0
 * (home win with away win; under 1.5 with over 2.5). Pure logic over the settlement
 * rules, so no goal model is needed; null when a spec is not understood.
 */
/** @param {MarketSpec[]} specs @param {number} [N] @returns {boolean | null} */
export function compatible(specs, N = 20) {
  /** @type {Settler[]} */
  let settle
  try { settle = specs.map(settler) } catch { return null }
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      if (settle.every((f) => f(i, j).lose < 1)) return true
    }
  }
  return false
}

/**
 * Settle one spec on a final score: the stake fractions { win, push, lose }. A quarter
 * line gives halves (0.5 win + 0.5 push is a half win). Throws RangeError for a bad spec.
 */
/** @param {MarketSpec} spec @param {number} homeGoals @param {number} awayGoals @returns {Settlement} */
export function settleScore(spec, homeGoals, awayGoals) {
  return settler(spec)(homeGoals, awayGoals)
}

/** @param {MarketSpec} spec @returns {Settler} */
function settler({ market, pick, line: rawLine, team }) {
  // Validated by checkLine in lineSettler before any use.
  const line = /** @type {number} */ (rawLine)
  /** @returns {never} */
  const bad = () => { throw new RangeError(`unknown pick "${pick}" for market "${market}"`) }
  switch (market) {
    case '1x2': return ONE_X_TWO[pick] ?? bad()
    case 'dc': return DOUBLE[pick] ?? bad()
    case 'btts':
      if (pick === 'yes') return when((i, j) => i > 0 && j > 0)
      if (pick === 'no') return when((i, j) => i === 0 || j === 0)
      return bad()
    case 'cs': {
      const m = String(pick).match(/^(\d+)-(\d+)$/)
      if (!m) return bad()
      const [h, a] = [+m[1], +m[2]]
      return when((i, j) => i === h && j === a)
    }
    case 'dnb':
      if (pick === 'home') return lineSettler((i, j) => i - j, 0)
      if (pick === 'away') return lineSettler((i, j) => j - i, 0)
      return bad()
    case 'ah':
      // `line` is the handicap given to the picked side (home −1 means home must win by 2+).
      if (pick === 'home') return lineSettler((i, j) => i - j, line)
      if (pick === 'away') return lineSettler((i, j) => j - i, line)
      return bad()
    case 'totals':
      if (pick === 'over') return lineSettler((i, j) => i + j, -line)
      if (pick === 'under') return lineSettler((i, j) => -(i + j), line)
      return bad()
    case 'teamTotal': {
      /** @type {((i: number, j: number) => number) | null} */
      const goals = team === 'home' ? (i) => i : team === 'away' ? (_i, j) => j : null
      if (!goals) throw new RangeError(`teamTotal needs team "home" or "away", got ${team}`)
      if (pick === 'over') return lineSettler((i, j) => goals(i, j), -line)
      if (pick === 'under') return lineSettler((i, j) => -goals(i, j), line)
      return bad()
    }
    default:
      throw new RangeError(`unknown market "${market}"`)
  }
}

/**
 * Settle a market over the matrix: stake fractions { win, push, lose } (summing to 1)
 * and the fair decimal odds (1 − push) / win (null when the bet cannot win).
 * Specs: { market: '1x2', pick: 'home'|'draw'|'away' } · { market: 'dc', pick: '1X'|'X2'|'12' }
 * · { market: 'dnb', pick } · { market: 'ah', pick: 'home'|'away', line }
 * · { market: 'totals', pick: 'over'|'under', line } · { market: 'teamTotal', team, pick, line }
 * · { market: 'btts', pick: 'yes'|'no' } · { market: 'cs', pick: 'i-j' }
 */
/** @param {ScoreMatrix} m @param {MarketSpec} spec @returns {Settlement & { fairOdds: number | null }} */
export function marketOutcome(m, spec) {
  const settle = settler(spec)
  let win = 0
  let push = 0
  let lose = 0
  for (let i = 0; i <= m.N; i++) {
    for (let j = 0; j <= m.N; j++) {
      const q = m.p[i][j]
      if (!q) continue
      const s = settle(i, j)
      win += q * s.win
      push += q * s.push
      lose += q * s.lose
    }
  }
  return { win, push, lose, fairOdds: win > 0 ? (1 - push) / win : null }
}

/**
 * Probability that the bet wins, given that it is settled (pushes refund the stake and
 * are left out): win / (win + lose). Equals P(win) for markets that cannot push.
 */
/** @param {ScoreMatrix} m @param {MarketSpec} spec @returns {number} */
export function marketProb(m, spec) {
  const { win, lose } = marketOutcome(m, spec)
  return win + lose > 0 ? win / (win + lose) : 0
}

/**
 * Probability that every spec wins on the same match: Σ P(i, j) over the scores where
 * all of them win. Use it for legs from one match, which are not independent (backlog
 * A5). Specs that can push or half-win (whole and quarter lines, DNB) are refused: a
 * joint "win" is not defined for them.
 */
/** @param {ScoreMatrix} m @param {MarketSpec[]} specs @returns {number} */
export function jointProb(m, specs) {
  const settlers = specs.map(settler)
  let total = 0
  for (let i = 0; i <= m.N; i++) {
    for (let j = 0; j <= m.N; j++) {
      const q = m.p[i][j]
      if (!q) continue
      let all = true
      for (const s of settlers) {
        const r = s(i, j)
        if (r.win !== 1 && r.lose !== 1) throw new RangeError('jointProb needs markets that win or lose outright (no push or half results)')
        if (r.win !== 1) { all = false; break }
      }
      if (all) total += q
    }
  }
  return total
}

/** The `k` most likely correct scores, as [score, probability] pairs. */
/** @param {ScoreMatrix} m @param {number} [k] @returns {Array<[string, number]>} */
export function topScores(m, k = 5) {
  return m.p.flatMap((row, i) => row.map((q, j) => /** @type {[string, number]} */ ([`${i}-${j}`, q]))).sort((a, b) => b[1] - a[1]).slice(0, k)
}
