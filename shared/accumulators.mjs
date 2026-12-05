/**
 * BetPredict accumulators — built from the slate's own predictions.
 *
 * Selection is deterministic and traceable: every leg is a real tip on the slate,
 * with the providers that back it and a probability estimate from the bookmaker
 * market (when priced) or the BetPredict Model. Rules:
 *   - one leg per match (legs from the same match are correlated);
 *   - only gradable picks (no correct scores, no totals without a line);
 *   - each leg estimated at MIN_LEG_PROB or better (an eligibility rule, "likelier than not",
 *     not a risk level: risk is the accumulator's combined-chance band, shown with it);
 *   - ranked: expert + model agree > expert only > model only, then probability;
 *   - no market group takes more than half the legs, so every accumulator mixes markets.
 * Grading reads the per-tip grades in the settlement ledger (result.tipResults);
 * there is no separate accumulator settlement.
 */
import { isResultMarket, pickOutcome, sourceKind } from './predictions.mjs'
import { scoreMatrix, marketProb } from './models/score-matrix.mjs'

export const ACCA_SIZES = [6, 8, 10, 13, 16, 20, 25, 30]
/** A leg must be likelier than not by its estimate to join a daily accumulator (eligibility, not risk). */
export const MIN_LEG_PROB = 0.5
/** Where a leg's probability came from, in words. */
export const PROB_FROM_LABEL = { market: 'market', model: 'model', 'market-goals': 'market goal model' }
export const probFromLabel = (from) => PROB_FROM_LABEL[from] ?? from ?? ''
const TIER = { agree: 3, expert: 2, model: 1 }

/** Market group used for the "mixture of markets" rule. */
export function marketGroup(market = '') {
  if (isResultMarket(market)) return 'Result'
  if (/both teams/i.test(market)) return 'Both teams to score'
  if (/total|over\/under/i.test(market)) return 'Totals'
  return market
}

const lineOf = (pick) => String(pick).match(/(\d+(?:\.\d+)?)/)?.[1] ?? null

/** Can a final score settle this pick? */
export function isGradable(tip, home, away) {
  const m = String(tip.market || '')
  const p = String(tip.pick || '').toLowerCase()
  if (isResultMarket(m)) return pickOutcome(tip, home, away) != null
  if (/both teams/i.test(m)) return /\b(yes|no)\b/.test(p)
  if (/team goals|correct score/i.test(m)) return false
  if (/total|over\/under/i.test(m)) return lineOf(p) != null && /\b(over|under)\b/.test(p)
  return false
}

/** The opposite side of a two-way pick ("Over 2.5" ↔ "Under 2.5", "Yes" ↔ "No"). */
function sameSide(a, b) {
  return String(a).toLowerCase().trim() === String(b).toLowerCase().trim()
}
function oppositeSide(a, b) {
  const x = String(a).toLowerCase()
  const y = String(b).toLowerCase()
  if (/\byes\b/.test(x)) return /\bno\b/.test(y)
  if (/\bno\b/.test(x)) return /\byes\b/.test(y)
  const sides = (s) => (/\bover\b/.test(s) ? 'over' : /\bunder\b/.test(s) ? 'under' : null)
  return sides(x) && sides(y) && sides(x) !== sides(y) && lineOf(x) === lineOf(y)
}

/**
 * Probability estimate for a pick, with where it came from. Result markets use
 * the match's probability strip; other markets use the model's own estimate for
 * the same pick (or its complement on a two-way market). Unknown → null.
 */
export function estimateProb(match, market, pick) {
  if (isResultMarket(market)) {
    const o = pickOutcome({ market, pick }, match.home, match.away)
    const p = o && match.probs?.[o]
    return Number.isFinite(p) && p > 0 ? { prob: p, from: match.probsSource === 'market' ? 'market' : 'model' } : null
  }
  const fromGoals = goalsProb(match.goals, market, pick)
  if (fromGoals != null) return { prob: fromGoals, from: 'market-goals' }
  for (const t of match.tips || []) {
    if (t.source !== 'model' || t.market !== market || !Number.isFinite(t.prob)) continue
    if (sameSide(t.pick, pick)) return { prob: t.prob, from: 'model' }
    if (oppositeSide(t.pick, pick)) return { prob: Math.round((1 - t.prob) * 100) / 100, from: 'model' }
  }
  return null
}

/**
 * Win probability of a totals or BTTS pick from the match's market goal model: the
 * Dixon–Coles score matrix whose rates reproduce the de-margined 1X2 and Over 2.5
 * prices (A4). Only when the totals were actually priced (a goal level assumed from 1X2
 * alone is not market evidence), and only for half lines (a whole line can push, so it
 * has no single win chance). Otherwise null.
 */
/** A BTTS or half-line totals pick as a score-matrix spec, or null. */
export function goalSpec(market, pick) {
  const p = String(pick).toLowerCase()
  if (/both teams/i.test(market)) {
    if (/\byes\b/.test(p)) return { market: 'btts', pick: 'yes' }
    if (/\bno\b/.test(p)) return { market: 'btts', pick: 'no' }
    return null
  }
  if (/total|over\/under/i.test(market) && !/team goals/i.test(market)) {
    const line = Number(lineOf(p))
    const side = /\bover\b/.test(p) ? 'over' : /\bunder\b/.test(p) ? 'under' : null
    if (side && Number.isFinite(line) && line % 1 === 0.5) return { market: 'totals', pick: side, line }
  }
  return null
}

function goalsProb(goals, market, pick) {
  if (!goals || goals.totalsAssumed !== false) return null
  const spec = goalSpec(market, pick)
  if (!spec) return null
  try {
    return marketProb(scoreMatrix(goals.lambda, goals.mu, goals.rho ?? 0), spec)
  } catch {
    return null // malformed rates: no estimate rather than a wrong one
  }
}

/** Every eligible leg for one match, one per distinct (market, pick). */
export function legCandidates(match, sportKey) {
  const byPick = new Map()
  for (const t of match.tips || []) {
    if (!isGradable(t, match.home, match.away)) continue
    const key = `${t.market}|${t.pick}`
    const entry = byPick.get(key) || { market: t.market, pick: t.pick, backers: [] }
    if (!entry.backers.includes(t.source)) entry.backers.push(t.source)
    byPick.set(key, entry)
  }
  const out = []
  for (const e of byPick.values()) {
    const est = estimateProb(match, e.market, e.pick)
    if (!est || est.prob < MIN_LEG_PROB) continue
    const expert = e.backers.some((s) => sourceKind(s) === 'expert')
    const model = e.backers.includes('model')
    out.push({
      matchId: match.id,
      sport: sportKey,
      home: match.home,
      away: match.away,
      kickoff: match.kickoff || null,
      link: match.link || null,
      market: e.market,
      pick: e.pick,
      group: marketGroup(e.market),
      backers: e.backers,
      tier: expert && model ? 'agree' : expert ? 'expert' : 'model',
      prob: est.prob,
      probFrom: est.from,
    })
  }
  return out
}

const rank = (a, b) => TIER[b.tier] - TIER[a.tier] || b.prob - a.prob || a.matchId.localeCompare(b.matchId) || a.market.localeCompare(b.market)

/** Matches still to be played (settled ones cannot join a new accumulator). */
const open = (m) => !m.result

/**
 * Build one accumulator per size. Returns entries with status 'built', or
 * 'insufficient' (with the number of qualifying legs) when the slate cannot fill it.
 */
export function buildAccumulators(slate, { sizes = ACCA_SIZES } = {}) {
  const candidates = slate.sports
    .flatMap((s) => s.matches.filter(open).flatMap((m) => legCandidates(m, s.key)))
    .sort(rank)
  const matchesAvailable = new Set(candidates.map((c) => `${c.sport}|${c.matchId}`)).size

  return sizes.map((size) => {
    const cap = Math.ceil(size / 2)
    const used = new Set()
    const groups = {}
    const legs = []
    for (const c of candidates) {
      if (legs.length === size) break
      const key = `${c.sport}|${c.matchId}`
      if (used.has(key) || (groups[c.group] || 0) >= cap) continue
      used.add(key)
      groups[c.group] = (groups[c.group] || 0) + 1
      legs.push(c)
    }
    const id = `acca-${size}`
    if (legs.length < size) return { id, size, status: 'insufficient', qualifying: Math.min(legs.length, matchesAvailable), legs: [] }
    const combinedProb = legs.reduce((p, l) => p * l.prob, 1)
    return {
      id,
      size,
      status: 'built',
      legs,
      combinedProb,
      fairOdds: Math.round((1 / combinedProb) * 100) / 100,
      markets: groups,
      expertLegs: legs.filter((l) => l.tier !== 'model').length,
      agreeLegs: legs.filter((l) => l.tier === 'agree').length,
    }
  })
}

/** Grade one leg from the ledger: 'won' | 'lost' | 'void' | 'pending'. */
export function gradeLeg(leg, matchesById) {
  const m = matchesById.get(`${leg.sport}|${leg.matchId}`)
  if (!m?.result) return 'pending'
  const i = (m.tips || []).findIndex((t) => t.market === leg.market && t.pick === leg.pick)
  const g = i >= 0 ? m.result.tipResults?.[i] : undefined
  return ['won', 'lost', 'void'].includes(g) ? g : 'pending'
}

/** Grade a built accumulator against its slate's settlement ledger. */
export function gradeAccumulator(acca, slate) {
  const byId = new Map(slate.sports.flatMap((s) => s.matches.map((m) => [`${s.key}|${m.id}`, m])))
  const legResults = acca.legs.map((l) => gradeLeg(l, byId))
  const n = (s) => legResults.filter((r) => r === s).length
  const counts = { won: n('won'), lost: n('lost'), void: n('void'), pending: n('pending') }
  let status = 'pending'
  if (counts.lost > 0) status = 'lost'
  else if (counts.pending === 0) status = counts.won > 0 ? 'won' : 'void'
  return { status, legResults, ...counts }
}

/** Plain-language risk label for a selection count. */

/** "about 1 in 4,500" for a probability. */
export function oneIn(p) {
  if (!(p > 0)) return '—'
  const n = 1 / p
  const rounded = n < 100 ? Math.round(n) : Number(n.toPrecision(2))
  return `about 1 in ${rounded.toLocaleString('en-GB')}`
}
