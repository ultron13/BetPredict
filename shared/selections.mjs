/**
 * What can go on a slip, and a slip put into words: a match's selections with their best prices, searching
 * and auto-building from them, and the text that is copied. Apart from slip.mjs (iteration 206), which the
 * main script carries for the saved bets: only the builder, an opened match, the accumulators and the
 * assistant read these. Nothing in the main script may import this file directly.
 */
import { isResultMarket, normName, sourceKind, pickOutcome } from './predictions.mjs'
import { isGradable, estimateProb, marketGroup, legTier } from './accumulators.mjs'
import { scoreMatrix, marketOutcome } from './models/score-matrix.mjs'
import { riskBand, RISK_TIERS } from './acca-math.mjs'
import { teamKey } from './identity.mjs'
import { localDate, slateZone } from './dates.mjs'
import {
  DOUBLE_CHANCE, DRAW_NO_BET, MAX_LEGS, csPick, fmtMoney, goalRates, isAsianHandicap, isCorrectScore, isValidOdds, isValidTotalOdds,
  legOdds, legSpec, matchById, matchKey, parseHandicap, r2, selectionKey, slipSummary,
} from './slip.mjs'

/**
 * @typedef {import('./models/score-matrix.mjs').MarketSpec} MarketSpec
 * @typedef {import('./slip.mjs').GoalRates} GoalRates
 * @typedef {import('./slip.mjs').SlipMatch} SlipMatch
 * @typedef {import('./slip.mjs').SlipSlate} SlipSlate
 * @typedef {import('./slip.mjs').SlipLeg} SlipLeg
 * @typedef {import('./slip.mjs').Slip} Slip
 * @typedef {import('./slip.mjs').SlatesByDate} SlatesByDate
 * @typedef {import('./slip.mjs').OptionCore} OptionCore
 * @typedef {import('./slip.mjs').Selection} Selection
 */

export { RISK_TIERS }

/** Correct score: one exact score among dozens, so a pick wins rarely even when well judged. */
/** @param {unknown} market */
export const isHighUncertainty = (market) => isCorrectScore(market)


/** Market filters accepted by the builder and the assistant. */
/** @type {Record<string, string | null>} */
export const MARKET_FILTERS = {
  any: null,
  result: 'Result',
  double_chance: DOUBLE_CHANCE,
  draw_no_bet: DRAW_NO_BET,
  btts: 'Both teams to score',
  totals: 'Totals',
  correct_score: 'Correct score',
  asian_handicap: 'Asian handicap',
}
/** @type {Record<string, number>} */
const TIER = { agree: 3, expert: 2, model: 1, market: 1, derived: 1 }
/** @type {Record<string, number>} */
const PRICE_RANK = { bookmaker: 3, quoted: 2, 'model-fair': 1 }

/**
 * Group a market for filtering (adds Double Chance to the accumulator groups).
 * @param {string | null | undefined} market
 * @returns {string}
 */
export const slipGroup = (market) => (market === DOUBLE_CHANCE || market === DRAW_NO_BET ? market
  : isCorrectScore(market) ? 'Correct score' : isAsianHandicap(market) ? 'Asian handicap' : /** @type {string} */ (marketGroup(market)))

/**
 * The best price published for this pick on the slate: bookmaker > quoted > model fair.
 * @param {SlipMatch} match @param {string | null | undefined} market @param {unknown} pick
 */
function bestPrice(match, market, pick) {
  /** @type {{ odds: number, kind: string } | null} */
  let best = null
  for (const t of match.tips || []) {
    if (t.market !== market || String(t.pick).trim().toLowerCase() !== String(pick).trim().toLowerCase()) continue
    const kind = t.oddsKind ?? ''
    if (!isValidOdds(t.odds) || !PRICE_RANK[kind]) continue
    if (!best || PRICE_RANK[kind] > PRICE_RANK[best.kind]) best = { odds: t.odds, kind }
  }
  // The bookmaker Over/Under consensus (match.totals, A4) prices a totals pick at its line.
  const tot = match.totals
  if (tot && /total|over\/under/i.test(market ?? '') && !/team goals/i.test(market ?? '')) {
    const p = String(pick).toLowerCase()
    const line = Number(p.match(/(\d+(?:\.\d+)?)/)?.[1])
    const side = /\bover\b/.test(p) ? 'over' : /\bunder\b/.test(p) ? 'under' : null
    const odds = side && line === tot.line ? tot[side] : null
    if (isValidOdds(odds) && (!best || PRICE_RANK.bookmaker > PRICE_RANK[best.kind])) best = { odds, kind: 'bookmaker' }
  }
  return best
}

/**
 * Draw No Bet from the strip: the chance a side wins given the match is not drawn
 * (a draw refunds the stake), so its fair price is (home + away) / side.
 * @param {SlipMatch} match
 * @returns {OptionCore[]}
 */
function drawNoBetOptions(match) {
  const p = strip(match)
  if (!p) return []
  const from = match.probsSource === 'market' ? 'market' : 'model'
  return /** @type {Array<[string, number]>} */ ([[match.home, p.home], [match.away, p.away]]).map(([pick, x]) => {
    const pr = r2(Math.min(x / (p.home + p.away), 0.99))
    return { market: DRAW_NO_BET, pick, backers: [], tier: 'derived', prob: pr, probFrom: from, odds: r2(1 / pr), oddsKind: 'estimate' }
  })
}

/**
 * The match's full probability strip, or null unless home, draw and away are all positive.
 * @param {SlipMatch} match
 * @returns {{ home: number, draw: number, away: number } | null}
 */
function strip(match) {
  const p = match.probs
  if (!p || ![p.home, p.draw, p.away].every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0)) return null
  return /** @type {{ home: number, draw: number, away: number }} */ (p)
}

/** @param {SlipMatch} match @returns {OptionCore[]} */
function doubleChanceOptions(match) {
  const p = strip(match)
  if (!p) return []
  const from = match.probsSource === 'market' ? 'market' : 'model'
  return /** @type {Array<[string, number]>} */ ([
    [`${match.home} or Draw`, p.home + p.draw],
    [`Draw or ${match.away}`, p.draw + p.away],
    [`${match.home} or ${match.away}`, p.home + p.away],
  ]).map(([pick, prob]) => {
    const pr = r2(Math.min(prob, 0.99))
    return { market: DOUBLE_CHANCE, pick, backers: [], tier: 'derived', prob: pr, probFrom: from, odds: r2(1 / pr), oddsKind: 'estimate' }
  })
}

/**
 * Every selection a user can put on a slip for one match: each gradable prediction
 * (one per distinct market + pick, with all providers backing it) and Double Chance.
 * @param {SlipMatch} match @param {string} sport @param {string} date
 * @returns {Selection[]}
 */
export function selectionOptions(match, sport, date) {
  /** @type {Map<string, { market: string | null, pick: string, backers: string[] }>} */
  const byPick = new Map()
  for (const t of match.tips || []) {
    if (t.retired) continue
    const extra = (isCorrectScore(t.market) && csPick(t.pick)) || (isAsianHandicap(t.market) && parseHandicap(t.pick, match.home, match.away))
    if (!extra && !isGradable(t, match.home, match.away)) continue
    // One option per pick however a source capitalises it ("over 2.5" = "Over 2.5").
    const k = `${t.market}|${String(t.pick).trim().toLowerCase()}`
    const e = byPick.get(k) || { market: t.market ?? null, pick: String(t.pick).trim(), backers: [] }
    const src = String(t.source)
    if (!e.backers.includes(src)) e.backers.push(src)
    byPick.set(k, e)
  }
  const rates = goalRates(match.goals)
  /** @type {OptionCore[]} */
  const opts = [...byPick.values()].map((e) => {
    const est = isCorrectScore(e.market) || isAsianHandicap(e.market) ? matrixEstimate(rates, legSpec({ ...e, home: match.home, away: match.away })) : estimateProb(match, e.market, e.pick)
    const price = bestPrice(match, e.market, e.pick)
    let odds = price?.odds ?? null
    let oddsKind = price?.kind ?? null
    if (odds == null && est) { odds = r2(('fairOdds' in est && typeof est.fairOdds === 'number' ? est.fairOdds : null) ?? 1 / est.prob); oddsKind = 'estimate' }
    return {
      market: e.market, pick: e.pick, backers: e.backers,
      tier: legTier(e.backers),
      prob: est?.prob ?? null, probFrom: est?.from ?? null, odds, oddsKind,
      ...(isHighUncertainty(e.market) ? { highUncertainty: true } : {}),
    }
  })
  opts.push(...doubleChanceOptions(match), ...drawNoBetOptions(match))
  return opts.map((o) => asSelection(o, match, sport, date))
}

/** @param {OptionCore} o @param {SlipMatch} match @param {string} sport @param {string} date @returns {Selection} */
function asSelection(o, match, sport, date) {
  const goals = goalRates(match.goals)
  /** @type {Omit<Selection, 'key'>} */
  const leg = {
    ...o, date, sport, matchId: match.id, home: match.home, away: match.away,
    kickoff: match.kickoff || null, ...(match.kickoffUtc ? { kickoffUtc: match.kickoffUtc } : {}), group: slipGroup(o.market), ...(goals ? { goals } : {}),
  }
  return { ...leg, key: selectionKey(leg) }
}

/**
 * A selection nobody here predicted, from a bet the person placed elsewhere (shared/paste-bet.mjs): no price of ours.
 * @param {SlipMatch} match @param {string} sport @param {string} date @param {string} market @param {string} pick
 */
export function ownSelection(match, sport, date, market, pick) {
  const special = isCorrectScore(market) || isAsianHandicap(market) || market === DOUBLE_CHANCE || market === DRAW_NO_BET
  const est = special
    ? matrixEstimate(goalRates(match.goals), legSpec({ market, pick, home: match.home, away: match.away }))
    : estimateProb(match, market, pick)
  return asSelection({ market, pick, backers: [], tier: 'own', prob: est?.prob ?? null, probFrom: est?.from ?? null, odds: null, oddsKind: null }, match, sport, date)
}

/**
 * One option per result outcome for display, however sources spell the team ("Norwich to
 * win" and "Norwich City to win", live 2026-12-13). Keeps the option whose key is `keepKey`
 * (the leg's own), else the first, and merges the others' backers into it. Keys are not
 * changed: saved slips and ticket legs still find their option. Other markets and picks
 * that name neither team are left as they are.
 * @template {Selection} S
 * @param {S[]} options @param {string | null} [keepKey]
 * @returns {S[]}
 */
export function dedupeByOutcome(options, keepKey = null) {
  /** @param {S} x */
  const outcomeOf = (x) => (isResultMarket(x.market) ? pickOutcome(x, x.home, x.away) : null)
  /** @type {Map<string, S[]>} */
  const groups = new Map()
  for (const x of options) {
    const out = outcomeOf(x)
    if (!out) continue
    const g = `${x.market}|${out}`
    const list = groups.get(g) ?? /** @type {S[]} */ (groups.set(g, []).get(g))
    list.push(x)
  }
  /** @type {Map<string, S>} */
  const kept = new Map()
  for (const [g, xs] of groups) {
    if (xs.length < 2) continue
    const keep = xs.find((x) => x.key === keepKey) ?? xs[0]
    const backers = [...keep.backers]
    for (const x of xs) for (const b of x.backers) if (!backers.includes(b)) backers.push(b)
    kept.set(g, { ...keep, backers })
  }
  if (!kept.size) return options
  /** @type {S[]} */
  const out = []
  for (const x of options) {
    const o = outcomeOf(x)
    const g = o && `${x.market}|${o}`
    if (!g || !kept.has(g)) { out.push(x); continue }
    const k = /** @type {S} */ (kept.get(g))
    if (x.key === k.key) out.push(k)
  }
  return out
}

/**
 * True when the match's stated kick-off (UTC) is at or before `now`: it can no longer be
 * picked before the game (live 2026-12-14, 14:39 UTC: the assistant offered Van v Alashkert,
 * which kicked off at 10:30). A match with no stated time is not known to have started.
 */
/**
 * Whether a match has kicked off by `now`. With no kick-off time at all ("TBD"/"TBC"),
 * once its slate's day is over in the slates' zone (live 2026-12-15: Anderlecht v Charleroi of
 * 13 Dec, time unknown, was still offered by the builder two days later). `slateDate` defaults
 * to a selection's own `date`.
 * @param {{ kickoffUtc?: string | null, kickoff?: string | null, date?: string | null } | null | undefined} m
 * @param {Date | number | null | undefined} now
 * @param {string | null | undefined} [slateDate]
 */
export const hasStarted = (m, now, slateDate = m?.date) => {
  if (now == null || !m) return false
  if (m.kickoffUtc) return Date.parse(m.kickoffUtc) <= +now
  // A clock time without its zone ("15:00", older slates) is left as it was: open.
  if (/^\d{1,2}:\d{2}$/.test(String(m.kickoff ?? '').trim())) return false
  if (!slateDate) return false
  const today = localDate(new Date(+now), slateZone())
  return today != null && today > slateDate
}

/**
 * Matches open for selection: not settled and, given `now`, not kicked off.
 * @param {SlipSlate} slate @param {Date | number | null} [now]
 */
const openMatches = (slate, now = null) => slate.sports.flatMap((s) => s.matches.filter((m) => !m.result && !hasStarted(m, now, slate.slateDate)).map((m) => ({ m, sport: s.key })))

/** Find one selection on a slate by its key. @param {SlipSlate | null | undefined} slate @param {unknown} key */
export function findSelection(slate, key) {
  if (!slate || typeof key !== 'string') return null
  const [date, sport, matchId] = key.split('|')
  if (date !== slate.slateDate) return null
  const m = matchById(slate.sports.find((s) => s.key === sport)?.matches, matchId)
  if (!m) return null
  const k = m.id === matchId ? key : [date, sport, m.id, ...key.split('|').slice(3)].join('|')
  return selectionOptions(m, sport, date).find((o) => o.key === k) ?? null
}

// Letters only, accents folded ("Atlético" is "atletico", not "atltico").
/** @param {unknown} s */
const nameLetters = (s) => normName(String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
// "Home v Away" as people and the assistant write it: v, vs, versus, x, @, at, -.
const FIXTURE_SIDES = /\s+(?:v|vs\.?|versus|x|@|at|-|–)\s+/i

/**
 * Whether a team name fits what was asked: part of the name as listed, or the same team by its
 * full name or a short form ("Tottenham" for a slate's "Spurs").
 * @param {unknown} name @param {unknown} text
 */
export function teamFits(name, text) {
  const t = nameLetters(text)
  if (!t) return false
  return nameLetters(name).includes(t) || teamKey(name) === teamKey(text) || nameLetters(teamKey(name)).includes(nameLetters(teamKey(text)))
}

/**
 * Whether a match fits a name: "Home v Away" in either order, or one team (2026-12-14: only one
 * team's listed name worked, so "Espanyol v Celta Vigo" and "Tottenham" for "Spurs" did not).
 * @param {{ home?: unknown, away?: unknown }} m @param {unknown} text
 */
export function matchFitsName(m, text) {
  const sides = String(text ?? '').split(FIXTURE_SIDES).map((x) => x.trim()).filter(Boolean)
  if (sides.length === 2) return (teamFits(m.home, sides[0]) && teamFits(m.away, sides[1])) || (teamFits(m.home, sides[1]) && teamFits(m.away, sides[0]))
  return teamFits(m.home, text) || teamFits(m.away, text)
}

/**
 * Selections that match the filters, best first: expert + model agreement, then
 * expert only, then model / derived, then estimated chance.
 *   { sport, market (MARKET_FILTERS key), team, minProb, agreement ('any'|'expert'|'agree'), minOdds, maxOdds, now }
 * With `now`, matches already kicked off are left out.
 * @param {SlipSlate} slate
 * @param {SelectionFilters} [f]
 * @returns {Selection[]}
 */
export function findSelections(slate, f = {}) {
  const group = MARKET_FILTERS[f.market ?? 'any']
  const team = nameLetters(f.team) ? f.team : null
  /** @type {Selection[]} */
  const out = []
  for (const { m, sport } of openMatches(slate, f.now ?? null)) {
    if (f.sport && sport !== f.sport) continue
    if (team && !matchFitsName(m, team)) continue
    for (const o of selectionOptions(m, sport, slate.slateDate)) {
      if (group && o.group !== group) continue
      if (f.minProb != null && !(o.prob != null && o.prob >= f.minProb)) continue
      if (f.agreement === 'agree' && o.tier !== 'agree') continue
      if (f.agreement === 'expert' && !['agree', 'expert'].includes(o.tier)) continue
      if (f.minOdds != null && !(o.odds != null && o.odds >= f.minOdds)) continue
      if (f.maxOdds != null && !(o.odds != null && o.odds <= f.maxOdds)) continue
      out.push(o)
    }
  }
  return out.sort(rankSelections)
}

/**
 * @typedef {{ sport?: string, market?: string, team?: string, minProb?: number | null, agreement?: string, minOdds?: number | null, maxOdds?: number | null, now?: Date | number | null }} SelectionFilters
 */

/** @param {Selection} a @param {Selection} b */
export function rankSelections(a, b) {
  return TIER[b.tier] - TIER[a.tier] || (b.prob ?? 0) - (a.prob ?? 0) || a.key.localeCompare(b.key)
}

/**
 * Chance (and fair price) of a correct-score or handicap pick from the market goal model,
 * or null without one. A handicap's chance is given it is settled (pushes refund).
 * @param {GoalRates | null} rates @param {MarketSpec | null} spec
 */
function matrixEstimate(rates, spec) {
  if (!rates || !spec) return null
  try {
    const o = marketOutcome(scoreMatrix(rates.lambda, rates.mu, rates.rho), spec)
    if (!(o.win > 0)) return null
    const prob = o.win / (o.win + o.lose)
    return { prob: Math.round(prob * 1000) / 1000, fairOdds: o.fairOdds, from: 'market-goals' }
  } catch {
    return null
  }
}

/**
 * Unsettled legs whose match settlement found no result source for (its last check recorded
 * `resultSource.provider` null): a slip holding one may never settle (2026-12-14: published
 * tickets with such legs stayed pending for days). A match not checked yet is not counted.
 * @param {Slip} slip @param {SlatesByDate} slatesByDate
 */
export function unsourcedLegs(slip, slatesByDate) {
  return (slip.legs || []).filter((l) => {
    const m = matchById(slatesByDate.get(l.date)?.sports.find((x) => x.key === l.sport)?.matches, l.matchId)
    return Boolean(m && !m.result && m.resultSource && m.resultSource.provider == null)
  })
}

/**
 * Build a slip from a slate by fixed rules (used by the assistant's tool):
 * one leg per match, filters as in findSelections, risk preset → minimum chance,
 * mixed markets when no market is requested, then nudged into an odds window.
 * Returns { legs } or { legs: [], error, available }.
 */
/** @param {number} p */
const pct = (p) => `${Math.round(p * 1000) / 10}%`
/** How far x is outside [lo, hi] on a log scale (0 inside); a missing bound is open. */
/** @param {number} x @param {number | null | undefined} lo @param {number | null | undefined} hi */
const logGap = (x, lo, hi) => (lo != null && x < lo ? Math.log(lo / x) : 0) + (hi != null && x > hi ? Math.log(x / hi) : 0)

/**
 * Expert picks for an automatic build when no leg has an estimated chance: one per match,
 * most expert sources backing the outcome first (a team's spellings merged), ties by kick-off.
 * @param {SlipSlate} slate @param {SelectionFilters} filters @param {number} n @param {number} cap
 */
function expertBuild(slate, filters, n, cap) {
  /** @type {Map<string, Selection[]>} */
  const byMatch = new Map()
  for (const o of findSelections(slate, filters)) {
    if (o.highUncertainty || !['agree', 'expert'].includes(o.tier)) continue
    byMatch.set(matchKey(o), [...(byMatch.get(matchKey(o)) || []), o])
  }
  /** @param {Selection} o */
  const experts = (o) => o.backers.filter((b) => sourceKind(b) === 'expert').length
  const best = [...byMatch.values()]
    .flatMap((opts) => dedupeByOutcome(opts))
    .sort((a, b) => experts(b) - experts(a) || TIER[b.tier] - TIER[a.tier] || (a.kickoff || '').localeCompare(b.kickoff || '') || a.key.localeCompare(b.key))
  /** @type {Selection[]} */
  const legs = []
  const used = new Set()
  /** @type {Record<string, number>} */
  const groups = {}
  for (const o of best) {
    if (legs.length === n) break
    if (used.has(matchKey(o)) || (groups[o.group] || 0) >= cap) continue
    used.add(matchKey(o))
    groups[o.group] = (groups[o.group] || 0) + 1
    legs.push(o)
  }
  return { legs, available: byMatch.size }
}

/**
 * Build an accumulator by fixed rules: one leg per match, markets mixed (no group over half
 * the legs unless a market is asked for), correct score never. Legs need a probability
 * estimate; with none at all and no band, odds window or per-leg floor asked for, the best
 * expert-backed picks are taken instead (`unestimated: true`). Legs are taken in the usual order (experts agreeing first, then likeliest); then, one swap at a time, legs are exchanged
 * for unused selections from other matches until the combined estimated chance is inside
 * the risk level's band (RISK_TIERS, backlog A12) and the combined odds inside any odds
 * window. When no combination gets there, an error says how close the nearest one came.
 * `minProb` (an explicit per-leg floor from the user) still filters legs.
 */
/**
 * @param {SlipSlate} slate
 * @param {SelectionFilters & { legs?: number, risk?: string, minTotalOdds?: number | null, maxTotalOdds?: number | null }} [opts]
 */
export function autoBuild(slate, { legs: size, risk, minTotalOdds, maxTotalOdds, ...filters } = {}) {
  const n = Math.max(1, Math.min(MAX_LEGS, Math.round(size ?? 0) || 0))
  /** @type {Record<string, { min: number, max: number, label: string } | undefined>} */
  const tiers = RISK_TIERS
  const tier = (risk == null ? undefined : tiers[risk]) ?? null
  // Correct score is never chosen automatically (high uncertainty); a user can add one by hand.
  /** A priced leg with an estimated chance. @typedef {Selection & { odds: number, prob: number }} PricedSelection */
  const pool = /** @type {PricedSelection[]} */ (findSelections(slate, filters).filter((o) => isValidOdds(o.odds) && !o.highUncertainty && typeof o.prob === 'number' && Number.isFinite(o.prob) && o.prob > 0))
  const cap = (filters.market ?? 'any') === 'any' && n > 1 ? Math.ceil(n / 2) : n
  const ask = [
    filters.minProb != null ? `estimated chance at least ${Math.round(filters.minProb * 100)}%` : 'an estimated chance',
    filters.market && filters.market !== 'any' ? `market ${filters.market}` : null,
    filters.sport ? `sport ${filters.sport}` : null,
  ].filter(Boolean).join(', ')

  /** @type {PricedSelection[]} */
  const picked = []
  const used = new Set()
  /** @type {Record<string, number>} */
  const groups = {}
  for (const o of pool) {
    if (picked.length === n) break
    if (used.has(matchKey(o)) || (groups[o.group] || 0) >= cap) continue
    used.add(matchKey(o))
    groups[o.group] = (groups[o.group] || 0) + 1
    picked.push(o)
  }
  const available = new Set(pool.map(matchKey)).size
  if (picked.length < n && !tier && minTotalOdds == null && maxTotalOdds == null && filters.minProb == null) {
    // No estimated chances or prices to work with (live 2026-12-14: the model is off and no
    // bookmaker prices are collected, so every build failed): the strongest expert picks,
    // as the daily tickets use them, with the chance left unknown.
    const fallback = expertBuild(slate, filters, n, cap)
    if (fallback.legs.length === n) return { legs: fallback.legs, available: fallback.available, unestimated: true }
  }
  if (picked.length < n) return { legs: [], available, error: `Only ${picked.length} matches have a selection that fits (${ask}).` }

  const odds = () => picked.reduce((p, l) => p * l.odds, 1)
  const prob = () => picked.reduce((p, l) => p * l.prob, 1)
  /** @param {number} o @param {number} p */
  const gap = (o, p) => logGap(o, minTotalOdds, maxTotalOdds) + (tier ? logGap(p, tier.min, tier.max) : 0)
  for (let step = 0; step < 4 * MAX_LEGS && gap(odds(), prob()) > 0; step++) {
    const [o0, p0] = [odds(), prob()]
    /** @type {{ i: number, o: PricedSelection, d: number } | null} */
    let best = null
    for (let i = 0; i < picked.length; i++) {
      const others = new Set(picked.filter((_, j) => j !== i).map(matchKey))
      for (const o of pool) {
        if (others.has(matchKey(o)) || o.key === picked[i].key) continue
        if (o.group !== picked[i].group && (groups[o.group] || 0) >= cap) continue
        const d = gap((o0 / picked[i].odds) * o.odds, (p0 / picked[i].prob) * o.prob)
        if (!best || d < best.d) best = { i, o, d }
      }
    }
    if (!best || best.d >= gap(o0, p0)) break
    groups[picked[best.i].group]--
    groups[best.o.group] = (groups[best.o.group] || 0) + 1
    picked[best.i] = best.o
  }
  const [o, p] = [odds(), prob()]
  if (tier && logGap(p, tier.min, tier.max) > 0) {
    const way = p > tier.max ? 'more likely than' : 'less likely than'
    return { legs: [], available, error: `No ${n}-selection combination has an estimated combined chance in the ${risk} band (${tier.label}); the nearest is ${pct(p)}, ${way} the band. ${p > tier.max ? 'More selections, or a more conservative level,' : 'Fewer selections, or a bolder level,'} would fit.` }
  }
  if (logGap(o, minTotalOdds, maxTotalOdds) > 0) {
    return { legs: [], available, error: `No ${n}-selection combination found with combined odds ${minTotalOdds ?? '…'}–${maxTotalOdds ?? '…'}${tier ? ` in the ${risk} band` : ''}; the closest was ${r2(o)}.` }
  }
  return { legs: picked, combinedProb: p, band: riskBand(p)?.label ?? null }
}

/** The last line of any copied bet: accumulators, combos and the builder's (review U17). */
export const COPY_NOTE = 'An estimate, not a guarantee. 18+.'
/** Shown wherever combined odds are: on screen and in copied text (CALC-08). */
export const INDEPENDENCE_NOTE = `Combined odds multiply the prices as if the selections were independent. ${COPY_NOTE}`

/**
 * Plain-text accumulator for copying: legs, combined odds, stake and return, and a note on what they are.
 * @param {Slip} slip @param {{ currency?: string, fmtOdds?: (o: number) => string }} [opts] `fmtOdds` writes the prices (decimal by default)
 */
export function slipText(slip, { currency = '', fmtOdds = (o) => o.toFixed(2) } = {}) {
  const sum = slipSummary(slip)
  const head = `BetPredict accumulator — ${sum.legs} selection${sum.legs === 1 ? '' : 's'}${sum.combinedOdds ? `, combined odds ${fmtOdds(sum.combinedOdds)}` : ''}`
  const legs = (slip.legs || []).map((l, i) => {
    const o = legOdds(l)
    return `${i + 1}. ${l.home} v ${l.away}: ${l.market} — ${l.pick}${isValidOdds(o) ? ` @ ${fmtOdds(o)}` : ''}`
  })
  const money = sum.returns != null ? [`Stake ${fmtMoney(sum.stake, currency)} → potential return ${fmtMoney(sum.returns, currency)}`] : []
  const note = isValidTotalOdds(slip.totalOdds) ? 'Combined odds are the price entered for the whole bet. Not a guarantee. 18+.' : INDEPENDENCE_NOTE
  return [head, ...legs, ...money, sum.combinedOdds != null ? note : COPY_NOTE].join('\n')
}

/** Is this a result-type selection (for labelling)? */
/** @param {SlipLeg} l */
export const isResultLeg = (l) => isResultMarket(l.market) || l.market === DOUBLE_CHANCE || l.market === DRAW_NO_BET
