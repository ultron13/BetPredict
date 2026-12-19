/**
 * Expected value with its uncertainty (ENTERPRISE_PROGRESS.md, Phase 3).
 *
 * For a price `odds` (decimal) and a probability `p` that the pick wins:
 *
 *   implied probability   1 / odds              what the price says (bookmaker margin included)
 *   fair odds             1 / p                 the price at which the bet breaks even
 *   edge                  p − 1 / odds          probability points above the price's own
 *   expected value (EV)   p · odds − 1          average return per unit staked (0.031 = +3.1 %)
 *
 * A probability is an estimate, so EV is reported with an interval: EV is linear in p, so a
 * probability interval [lo, hi] maps exactly to [lo · odds − 1, hi · odds − 1]. The verdict is
 * "positive" only when the whole interval is above zero, "negative" when it is all below, and
 * "uncertain" when it straddles zero. Without an interval the point EV is shown, unrated.
 *
 * Market probabilities get their interval from the bookmakers themselves (scripts/lib/odds-api.mjs):
 * each book's margin-free probability is one estimate, and the consensus is their mean with a
 * Student-t interval over the books (`meanInterval`). With one book there is no interval.
 * Model probabilities carry none yet (their parameter uncertainty is not published).
 *
 * No imports at all: shared with the browser, and kept in the strict type-check (callers map a
 * tip to its outcome with shared/predictions.mjs pickOutcome).
 */

/** @typedef {[number, number]} Interval a [low, high] pair */
/** @typedef {'positive' | 'negative' | 'uncertain' | 'unrated'} Verdict */
/**
 * @typedef {{
 *   p: number, odds: number, implied: number, fairOdds: number, edge: number,
 *   ev: number, evInterval: Interval | null, probInterval: Interval | null, verdict: Verdict,
 * }} Value
 */

/** Two-sided 95 % Student-t critical values for 1–30 degrees of freedom (beyond: the normal 1.96). */
const T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042]
/** @param {number} df @returns {number} */
export const tCritical95 = (df) => (df >= 1 && df <= 30 ? T975[Math.floor(df) - 1] : 1.96)

/** @type {(x: unknown) => x is number} */
const isProb = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1
/** @type {(x: unknown) => x is number} */
const isPrice = (x) => typeof x === 'number' && Number.isFinite(x) && x > 1
const clamp01 = (/** @type {number} */ x) => Math.min(1, Math.max(0, x))

/** @param {number} odds @returns {number | null} */
export const impliedProbability = (odds) => (isPrice(odds) ? 1 / odds : null)
/** @param {number} p @returns {number | null} */
export const fairOdds = (p) => (isProb(p) && p > 0 ? 1 / p : null)
/** @param {number} p @param {number} odds @returns {number | null} */
export const expectedValue = (p, odds) => (isProb(p) && isPrice(odds) ? p * odds - 1 : null)
/** @param {number} p @param {number} odds @returns {number | null} */
export const edge = (p, odds) => (isProb(p) && isPrice(odds) ? p - 1 / odds : null)

/**
 * The mean of several estimates with a 95 % Student-t interval, clamped to [0, 1]; the interval
 * is null with fewer than two estimates (nothing to measure the spread from).
 * @param {number[]} xs
 * @returns {{ mean: number, interval: Interval | null, n: number } | null}
 */
export function meanInterval(xs) {
  const v = xs.filter(Number.isFinite)
  const n = v.length
  if (!n) return null
  const mean = v.reduce((a, b) => a + b, 0) / n
  if (n < 2) return { mean, interval: null, n }
  const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1))
  const half = tCritical95(n - 1) * sd / Math.sqrt(n)
  return { mean, interval: [clamp01(mean - half), clamp01(mean + half)], n }
}

/**
 * The value of a price for a probability, with the EV interval when the probability has one.
 * @param {{ p: number, odds: number, interval?: Interval | null }} args
 * @returns {Value | null} null when the probability or the price is unusable
 */
export function valueAt({ p, odds, interval = null }) {
  const ev = expectedValue(p, odds)
  if (ev == null) return null
  const ok = interval && isProb(interval[0]) && isProb(interval[1]) && interval[0] <= interval[1]
  // The point estimate (e.g. the de-margined consensus price) and the interval (the spread of
  // the books' own estimates) are computed differently; the reported interval always holds it.
  /** @type {Interval | null} */
  const probInterval = ok ? [Math.min(interval[0], p), Math.max(interval[1], p)] : null
  /** @type {Interval | null} */
  const evInterval = probInterval ? [probInterval[0] * odds - 1, probInterval[1] * odds - 1] : null
  /** @type {Verdict} */
  const verdict = !evInterval ? 'unrated' : evInterval[0] > 0 ? 'positive' : evInterval[1] < 0 ? 'negative' : 'uncertain'
  return {
    p, odds,
    implied: 1 / odds,
    fairOdds: /** @type {number} */ (fairOdds(p) ?? Infinity),
    edge: p - 1 / odds,
    ev, evInterval,
    probInterval,
    verdict,
  }
}

/**
 * @typedef {{ home?: string | null, away?: string | null, probs?: Record<string, number | undefined> | null, probsSource?: string | null,
 *   market?: { intervals?: Record<string, Interval> | null } | null,
 *   modelInfo?: unknown }} ValueMatch `modelInfo.intervals`: the model's bootstrap ranges (football-model.mjs)
 */

/**
 * The model's bootstrap range for an outcome from `modelInfo.intervals`, if it is a usable pair.
 * @param {unknown} info @param {string} outcome
 * @returns {Interval | null}
 */
function modelInterval(info, outcome) {
  const iv = info && typeof info === 'object' ? /** @type {{ intervals?: Record<string, unknown> }} */ (info).intervals?.[outcome] : null
  return Array.isArray(iv) && iv.length === 2 && iv.every((x) => isProb(x)) && iv[0] <= iv[1] ? /** @type {Interval} */ (iv) : null
}

/**
 * The value of a priced tip against the match's probability for the outcome it picks (the
 * market consensus, with its interval across bookmakers, or the model's, with its bootstrap
 * interval when the model file carries refits). `outcome` is the tip's outcome
 * ('home' | 'draw' | 'away', from pickOutcome), null for a tip that is not a result pick.
 * Null for a tip without a price, without an outcome, or on a match without probabilities.
 * @param {{ odds?: number | null }} tip
 * @param {ValueMatch} match
 * @param {string | null | undefined} outcome
 * @returns {(Value & { outcome: string, against: string }) | null}
 */
export function tipValue(tip, match, outcome) {
  if (!tip || !isPrice(tip.odds) || !match?.probs || !outcome) return null
  const p = match.probs[outcome]
  if (p == null) return null
  const interval = match.probsSource === 'market' ? match.market?.intervals?.[outcome] ?? null
    : match.probsSource === 'model' ? modelInterval(match.modelInfo, outcome) : null
  const v = valueAt({ p, odds: tip.odds, interval })
  return v && { ...v, outcome, against: match.probsSource ?? 'unknown' }
}

/** "+3.1 %" / "−2.0 %": EV as a signed percentage, one decimal. @param {number} ev */
export const evText = (ev) => `${ev >= 0 ? '+' : '−'}${Math.abs(ev * 100).toFixed(1)} %`

/**
 * The match's strongest +EV outcome at the best bookmaker price: the outcome whose EV is highest
 * among those positive across the whole 95 % interval (the "+EV" verdict of the match details'
 * best-price table), or null when none is. Only market prices against the margin-free
 * consensus count: with no interval (too few bookmakers, or a model probability) nothing is
 * rated, so the match list never marks a value it cannot back with a range.
 * @param {{ probs?: Record<string, number> | null, probsSource?: string | null, market?: unknown } | null | undefined} match
 * @returns {(Value & { outcome: string, book: string | null }) | null}
 */
export function bestValue(match) {
  if (!match?.probs || match.probsSource !== 'market') return null
  const market = /** @type {{ best?: Record<string, { price?: unknown, book?: unknown } | null>, intervals?: Record<string, Interval | null> } | null | undefined} */ (match.market)
  /** @type {(Value & { outcome: string, book: string | null }) | null} */
  let top = null
  for (const outcome of ['home', 'draw', 'away']) {
    const best = market?.best?.[outcome]
    const p = match.probs[outcome]
    if (!best || typeof best.price !== 'number' || typeof p !== 'number') continue
    const v = valueAt({ p, odds: best.price, interval: market?.intervals?.[outcome] ?? null })
    if (v?.verdict === 'positive' && (!top || v.ev > top.ev)) top = { ...v, outcome, book: typeof best.book === 'string' ? best.book : null }
  }
  return top
}
