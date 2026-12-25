/**
 * The accumulator builder ("slip"): the user's own selections, odds and returns.
 *
 * Used by the React builder and by the assistant's server-side tools, so a slip
 * built in chat and one built by hand are the same object with the same maths.
 *
 * Honesty rules:
 *   - every leg is a real prediction on a slate, or Double Chance / Draw No Bet derived
 *     from the match's probability strip (labelled as an estimate);
 *   - correct score and Asian handicap are offered only where a source published the pick;
 *     correct score is flagged high uncertainty and never chosen by the automatic builder;
 *   - each leg carries where its price came from (`oddsKind`). Most slate prices are
 *     the model's fair price, not a bookmaker's, so users can enter the price their
 *     bookmaker offers (`userOdds`), which then takes precedence;
 *   - combined odds = product of leg odds, which assumes independent legs.
 */
import { toCents, fromCents, payoutCents, sumMoney, subMoney, normalizeMoney } from './money.mjs'
import { isResultMarket, normName, gradeTip, sourceKind, pickOutcome } from './predictions.mjs'
import { isGradable, estimateProb, marketGroup, goalSpec, legTier, shownTier } from './accumulators.mjs'
import { scoreMatrix, jointProb, rhoBounds, compatible, marketOutcome, settleScore } from './models/score-matrix.mjs'
import { compoundedMargin, impliedChance, riskBand, oneInN, RISK_TIERS } from './acca-math.mjs'
import { sameFixture, sameFixtureOnDay, teamKey } from './identity.mjs'
import { localDate, slateZone } from './dates.mjs'
import { isNoResultSource } from './coverage.mjs'

/**
 * @typedef {import('./predictions.mjs').Tip} Tip
 * @typedef {import('./models/score-matrix.mjs').MarketSpec} MarketSpec
 * @typedef {{ lambda: number, mu: number, rho: number }} GoalRates
 * @typedef {'agree' | 'expert' | 'model' | 'market' | 'derived'} SlipTier
 * @typedef {import('./accumulators.mjs').AccMatch & { totals?: { line?: number, over?: number, under?: number } | null }} SlipMatch
 * @typedef {{ slateDate: string, sports: Array<{ key: string, matches: SlipMatch[] }> }} SlipSlate
 * @typedef {{ market: string | null, pick: string, backers: string[], tier: SlipTier, prob: number | null, probFrom: string | null, odds: number | null, oddsKind: string | null, highUncertainty?: boolean }} OptionCore
 * @typedef {OptionCore & { date: string, sport: string, matchId: string, home?: string | null, away?: string | null, kickoff: string | null, kickoffUtc?: string, group: string, goals?: GoalRates, key: string }} Selection
 * @typedef {{ key?: string, date?: string | null, sport?: string | null, matchId?: string | null, home?: string | null, away?: string | null, kickoff?: string | null, kickoffUtc?: string | null, market?: string | null, pick?: unknown, group?: string | null, backers?: string[], tier?: string, prob?: number | null, probFrom?: string | null, odds?: number | null, oddsKind?: string | null, userOdds?: number | null, goals?: unknown }} SlipLeg a leg as stored on a slip (from the builder, storage or the assistant)
 * @typedef {'won' | 'lost' | 'void' | 'half-won' | 'half-lost' | 'pending' | 'postponed' | 'no_source'} SlipGrade
 */

/** The per-leg bookmaker margin assumed for the compounded-margin figure (stated in the UI). */
export const TYPICAL_MARGIN = 0.05

export const MAX_LEGS = 30
export const MAX_STAKE = 1_000_000
export const MIN_ODDS = 1.01
export const MAX_ODDS = 1000
/**
 * A typed decimal: "1.85" or "1,85" (a comma is the decimal mark in South Africa and much of
 * Europe). Anything else is not a number: null. That includes "1,000": a comma before exactly
 * three digits may be a thousands separator, and reading it as 1 (or as 1000) could be 1000×
 * off, so the user is asked to type it plainly.
 * @param {unknown} text
 */
export function parseDecimal(text) {
  const t = String(text ?? '').trim()
  if (!/^\d+([.,]\d+)?$/.test(t) || /^\d+,\d{3}$/.test(t)) return null
  return Number(t.replace(',', '.'))
}

export const CURRENCIES = ['', 'R', '£', '$', '€', '₦', 'KSh']
export const DOUBLE_CHANCE = 'Double Chance'
export const DRAW_NO_BET = 'Draw No Bet'
/** @param {unknown} market */
export const isCorrectScore = (market) => /correct score/i.test(String(market))
/** @param {unknown} market */
export const isAsianHandicap = (market) => /asian handicap/i.test(String(market))
/** Correct score: one exact score among dozens, so a pick wins rarely even when well judged. */
/** @param {unknown} market */
export const isHighUncertainty = (market) => isCorrectScore(market)

export { RISK_TIERS }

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

// Money: exact decimal arithmetic (B-01). r2 stays for non-money display figures (combined odds).
/** @param {number} n */
const r2 = (n) => Math.round(n * 100) / 100
/** @type {Record<string, number>} */
const TIER = { agree: 3, expert: 2, model: 1, market: 1, derived: 1 }
/** @type {Record<string, number>} */
const PRICE_RANK = { bookmaker: 3, quoted: 2, 'model-fair': 1 }

/** @param {unknown} o @returns {o is number} */
export const isValidOdds = (o) => typeof o === 'number' && Number.isFinite(o) && o >= MIN_ODDS && o <= MAX_ODDS
/** @param {unknown} s @returns {s is number} */
export const isValidStake = (s) => typeof s === 'number' && Number.isFinite(s) && s > 0 && s <= MAX_STAKE

/** @param {{ date?: unknown, sport?: unknown, matchId?: unknown, market?: unknown, pick?: unknown }} s */
export const selectionKey = (s) => [s.date, s.sport, s.matchId, s.market, s.pick].join('|')
/** @param {{ date?: unknown, sport?: unknown, matchId?: unknown }} l */
export const matchKey = (l) => `${l.date}|${l.sport}|${l.matchId}`

/**
 * Group a market for filtering (adds Double Chance to the accumulator groups).
 * @param {string | null | undefined} market
 * @returns {string}
 */
export const slipGroup = (market) => (market === DOUBLE_CHANCE || market === DRAW_NO_BET ? market
  : isCorrectScore(market) ? 'Correct score' : isAsianHandicap(market) ? 'Asian handicap' : /** @type {string} */ (marketGroup(market)))

/** "2-1", "2 - 1" or "2:1" → "2-1"; null otherwise. @param {unknown} pick */
export function csPick(pick) {
  const m = String(pick ?? '').trim().match(/^(\d{1,2})\s*[-:–]\s*(\d{1,2})$/)
  return m ? `${+m[1]}-${+m[2]}` : null
}

/** Which side a team name in a pick is ("Arsenal" → home), or null. */
/** @param {unknown} text @param {unknown} home @param {unknown} away @returns {'home' | 'away' | null} */
function sideOf(text, home, away) {
  const n = normName(text)
  if (!n) return null
  if (n === normName(home)) return 'home'
  if (n === normName(away)) return 'away'
  return null
}

/**
 * An Asian handicap pick: "<team> <line>", the line a multiple of 0.25 ("Arsenal -1.5",
 * "Chelsea +0.25", "Arsenal 0"), or split notation "Arsenal -0.5, -1" (= −0.75).
 * Returns { side, line } or null.
 * @param {unknown} pick @param {unknown} home @param {unknown} away
 */
export function parseHandicap(pick, home, away) {
  const m = String(pick ?? '').trim().match(/^(.*?)\s+([+-]?\d+(?:\.\d+)?)(?:\s*,\s*([+-]?\d+(?:\.\d+)?))?$/)
  if (!m) return null
  const side = sideOf(m[1], home, away)
  let line = Number(m[2])
  if (m[3] != null) {
    const b = Number(m[3])
    if (Math.abs(Math.abs(line - b) - 0.5) > 1e-9) return null
    line = (line + b) / 2
  }
  if (!side || !Number.isFinite(line) || !Number.isInteger(line * 4) || Math.abs(line) > 10) return null
  return { side, line }
}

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

/** Which outcomes a Double Chance pick covers ("Arsenal or Draw" → home, draw). */
/** @param {unknown} pick @param {unknown} home @param {unknown} away */
function dcOutcomes(pick, home, away) {
  const p = String(pick).toLowerCase()
  const parts = p.split(/\s+or\s+/)
  /** @type {Set<'home' | 'draw' | 'away'>} */
  const out = new Set()
  for (const part of parts) {
    const n = normName(part)
    if (part.trim() === 'draw') out.add('draw')
    else if (n && n === normName(home)) out.add('home')
    else if (n && n === normName(away)) out.add('away')
  }
  return out.size === 2 ? out : null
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
 * The match's market goal rates as a leg snapshot { lambda, mu, rho }, when the market
 * priced the totals (so the matrix is market evidence) and the rates are admissible.
 * @param {unknown} input
 * @returns {GoalRates | null}
 */
export function goalRates(input) {
  if (!input || typeof input !== 'object') return null
  const g = /** @type {{ lambda?: unknown, mu?: unknown, rho?: unknown, totalsAssumed?: unknown }} */ (input)
  if (g.totalsAssumed === true) return null
  const { lambda, mu } = g
  const rho = g.rho ?? 0
  if (typeof lambda !== 'number' || typeof mu !== 'number' || typeof rho !== 'number') return null
  if (![lambda, mu].every((x) => Number.isFinite(x) && x > 0 && x <= 10) || !Number.isFinite(rho)) return null
  const [lo, hi] = rhoBounds(lambda, mu)
  return rho >= lo && rho <= hi ? { lambda, mu, rho } : null
}

/**
 * A slip leg as a score-matrix spec (result, double chance, BTTS, half-line totals), or null.
 * @param {SlipLeg} l
 * @returns {MarketSpec | null}
 */
export function legSpec(l) {
  if (l.market === DRAW_NO_BET) {
    const side = sideOf(l.pick, l.home, l.away)
    return side ? { market: 'dnb', pick: side } : null
  }
  if (isCorrectScore(l.market)) {
    const cs = csPick(l.pick)
    return cs ? { market: 'cs', pick: cs } : null
  }
  if (isAsianHandicap(l.market)) {
    const h = parseHandicap(l.pick, l.home, l.away)
    return h ? { market: 'ah', pick: h.side, line: h.line } : null
  }
  if (l.market === DOUBLE_CHANCE) {
    const o = dcOutcomes(l.pick, l.home, l.away)
    if (!o) return null
    return { market: 'dc', pick: !o.has('away') ? '1X' : !o.has('home') ? 'X2' : '12' }
  }
  if (isResultMarket(l.market)) {
    const o = pickOutcome({ market: l.market, pick: l.pick }, l.home, l.away)
    // (a result pick is graded by the side it names)
    return o ? { market: '1x2', pick: o } : null
  }
  return goalSpec(l.market ?? '', l.pick)
}

/** @param {Array<MarketSpec | null>} xs @returns {xs is MarketSpec[]} */
const allSpecs = (xs) => xs.every(Boolean)

/** @param {GoalRates | null} a @param {GoalRates | null} b */
const sameRates = (a, b) => Boolean(a && b && a.lambda === b.lambda && a.mu === b.mu && a.rho === b.rho)

/**
 * Chance that every leg of one match wins: the leg's own estimate for a single leg;
 * for several, the joint probability over the match's score matrix (legs of one match
 * are not independent, so their chances are never multiplied). Null when it cannot be
 * computed honestly.
 * @param {SlipLeg[]} group
 * @returns {number | null}
 */
export function groupChance(group) {
  if (group.length === 1) { const p = group[0].prob; return typeof p === 'number' && Number.isFinite(p) ? p : null }
  // Legs that cannot all win on any score (home win and away win): 0, with or without a model.
  const logical = group.map(legSpec)
  if (allSpecs(logical) && compatible(logical) === false) return 0
  const g = goalRates(group[0].goals)
  if (!g || !group.every((l) => sameRates(goalRates(l.goals), g))) return null
  const specs = group.map(legSpec)
  if (!allSpecs(specs)) return null
  try {
    return jointProb(scoreMatrix(g.lambda, g.mu, g.rho), specs)
  } catch {
    return null
  }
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
  const goals = goalRates(match.goals)
  return opts.map((o) => {
    /** @type {Omit<Selection, 'key'>} */
    const leg = {
      ...o, date, sport, matchId: match.id, home: match.home, away: match.away,
      kickoff: match.kickoff || null, ...(match.kickoffUtc ? { kickoffUtc: match.kickoffUtc } : {}), group: slipGroup(o.market), ...(goals ? { goals } : {}),
    }
    return { ...leg, key: selectionKey(leg) }
  })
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

/** A match by id, also by an id it had in an earlier fetch run (`formerIds`, I-05). */
/**
 * @template {{ id?: string, formerIds?: string[] }} M
 * @param {M[] | null | undefined} matches @param {unknown} id
 * @returns {M | null}
 */
export const matchById = (matches, id) => matches?.find((x) => x.id === id) ?? matches?.find((x) => x.formerIds?.includes(String(id))) ?? null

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

/** Effective price for a leg: the user's own price when set, otherwise the slate's. @param {SlipLeg} l */
export const legOdds = (l) => (isValidOdds(l.userOdds) ? l.userOdds : l.odds)

/**
 * Combined odds, returns, estimated chance and warnings for a slip.
 * @param {{ legs?: SlipLeg[], stake?: number | null }} [slip]
 */
export function slipSummary({ legs = [], stake = null } = {}) {
  const prices = legs.map(legOdds)
  const priced = prices.filter(isValidOdds).length
  const complete = legs.length > 0 && priced === legs.length
  // Every price is valid when complete.
  const valid = /** @type {number[]} */ (prices)
  const product = complete ? valid.reduce((p, o) => p * o, 1) : null
  const s = isValidStake(stake) ? stake : null
  const returns = product != null && s != null ? fromCents(payoutCents(s, valid.map((o) => /** @type {[string, number]} */ (['won', o])))) : null

  // Chance: independent across matches, joint within a match (A5).
  /** @type {Map<string, SlipLeg[]>} */
  const groups = new Map()
  for (const l of legs) groups.set(matchKey(l), [...(groups.get(matchKey(l)) || []), l])
  const multi = [...groups.values()].filter((g) => g.length > 1)
  const groupChances = [...groups.values()].map(groupChance)
  const chance = legs.length && groupChances.every((c) => c != null) ? /** @type {number[]} */ (groupChances).reduce((p, c) => p * c, 1) : null

  /** @type {Array<{ code: string, text: string }>} */
  const warnings = []
  const clashes = multi.filter((g) => { const specs = g.map(legSpec); return groupChance(g) === 0 && allSpecs(specs) && compatible(specs) === false })
  for (const g of clashes) {
    warnings.push({ code: 'contradiction', text: `${g[0].home} v ${g[0].away}: ${g.map((l) => l.pick).join(' and ')} cannot all win on any final score, so this accumulator cannot win.` })
  }
  const repeats = multi.length - clashes.length
  if (repeats) {
    const head = `${repeats} match${repeats > 1 ? 'es have' : ' has'} more than one leg. Legs from the same match are linked, so the combined odds overstate the real price`
    const allJoint = multi.filter((g) => !clashes.includes(g)).every((g) => groupChance(g) != null)
    warnings.push({
      code: 'same_match',
      text: allJoint
        ? `${head}; their chance is computed jointly from the match's score matrix.`
        : `${head}, and without a goal model for ${repeats > 1 ? 'those matches' : 'that match'} there is no estimated chance.`,
    })
  }
  if (legs.length && !complete) warnings.push({ code: 'unpriced', text: `${legs.length - priced} leg${legs.length - priced > 1 ? 's have' : ' has'} no price. Enter your bookmaker's price to see combined odds.` })
  const fair = (/** @type {SlipLeg} */ l) => !isValidOdds(l.userOdds) && ['model-fair', 'estimate'].includes(l.oddsKind ?? '')
  const estimated = legs.filter(fair).length
  // Only a bookmaker's price carries a margin, so fair prices are left out of it (B-1, 2026-12-22).
  const bookPriced = legs.filter((l) => isValidOdds(legOdds(l)) && !fair(l)).length
  if (estimated) warnings.push({ code: 'estimated_prices', text: `${estimated} of ${legs.length} prices are model or estimated fair prices, not bookmaker odds. Enter your bookmaker's prices for an accurate return.` })

  return {
    legs: legs.length,
    combinedOdds: product != null ? r2(product) : null,
    stake: s,
    returns,
    profit: returns != null && s != null ? subMoney(returns, s) : null,
    chance,
    chanceMethod: chance == null ? null : repeats ? 'joint' : 'independent',
    // With fair prices only, this is the estimate again, not something a bookmaker's prices imply.
    impliedChance: complete && bookPriced ? impliedChance(valid) : null,
    bookPriced,
    riskBand: chance == null ? null : riskBand(chance)?.label ?? null,
    oneInN: chance == null ? null : oneInN(chance),
    marginPerLeg: TYPICAL_MARGIN,
    compoundedMargin: bookPriced ? compoundedMargin(TYPICAL_MARGIN, bookPriced) : null,
    userPriced: legs.filter((l) => isValidOdds(l.userOdds)).length,
    warnings,
  }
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
 * A settled fraction { win, push, lose } as a grade; quarter lines give half grades.
 * @param {{ win: number, push: number, lose: number }} s
 * @returns {SlipGrade}
 */
function fractionGrade(s) {
  if (s.win === 1) return 'won'
  if (s.lose === 1) return 'lost'
  if (s.push === 1) return 'void'
  return s.win > 0 ? 'half-won' : 'half-lost'
}

/** What a leg pays per unit staked on it, by grade (void = 1; a half win pays half at the odds and refunds half). @param {string} grade @param {number} odds */
export function legFactor(grade, odds) {
  switch (grade) {
    case 'won': return odds
    case 'half-won': return (odds + 1) / 2
    case 'void': return 1
    case 'half-lost': return 0.5
    default: return 0
  }
}

/**
 * Grade one leg against a match from the ledger: 'won' | 'lost' | 'void' | 'pending', or
 * for quarter-line handicaps 'half-won' | 'half-lost'. Draw No Bet: a draw is void. An
 * unsettled leg whose match a source says was postponed is 'postponed' (still undecided), and
 * one no result source lists, 48 h past kick-off, is 'no_source' (with `slateDate`, its slate's
 * day): it will never be graded (2026-12-15, as a BetPredict ticket's leg).
 * @param {SlipLeg} leg
 * @param {SlipMatch | null | undefined} match
 * @param {{ slateDate?: string | null, now?: Date }} [opts]
 * @returns {SlipGrade}
 */
export function gradeSlipLeg(leg, match, { slateDate = null, now = new Date() } = {}) {
  if (!match || !match.result) {
    if (match?.postponed) return 'postponed'
    return slateDate && isNoResultSource(match, slateDate, now) ? 'no_source' : 'pending'
  }
  const mm = String(match.result.score || '').match(/^(\d+)-(\d+)$/)
  if (!mm) return /** @type {{ status?: string }} */ (match.result).status === 'void' ? 'void' : 'pending'
  const hg = +mm[1]
  const ag = +mm[2]
  if (leg.market === DOUBLE_CHANCE) {
    const outs = dcOutcomes(leg.pick, match.home, match.away)
    if (!outs) return 'void'
    return outs.has(hg > ag ? 'home' : ag > hg ? 'away' : 'draw') ? 'won' : 'lost'
  }
  if (leg.market === DRAW_NO_BET || isAsianHandicap(leg.market) || isCorrectScore(leg.market)) {
    const spec = legSpec({ ...leg, home: match.home, away: match.away })
    return spec ? fractionGrade(settleScore(spec, hg, ag)) : 'void'
  }
  // Graded as the ledger grades the same tip (iteration 87, code review F3): settleTip paid a
  // quarter total ("Over 2.75" at 2-1) as a whole win and voided a European handicap.
  return gradeTip(/** @type {Tip} */ (leg), hg, ag, match.home, match.away)
}

/**
 * Slip status from its leg grades: lost if any leg lost; won when settled with a (half)
 * win. A slip whose best leg was a half loss is 'lost' with a partial return.
 * @param {string[]} grades
 */
export function slipStatus(grades) {
  if (grades.includes('lost')) return 'lost'
  if (grades.length === 0 || grades.some((g) => g === 'pending' || g === 'postponed' || g === 'no_source')) return 'pending'
  if (grades.includes('won') || grades.includes('half-won')) return 'won'
  return grades.includes('half-lost') ? 'lost' : 'void'
}

const FINAL = new Set(['won', 'lost', 'void', 'half-won', 'half-lost'])

/**
 * Keep only final leg results ({ legKey: won | lost | void }) for legs still on the slip.
 * Results are stored on a tracked bet so it stays graded after its slates age out.
 * @param {unknown} results @param {SlipLeg[] | null | undefined} legs
 * @returns {Record<string, string>}
 */
export function cleanResults(results, legs) {
  if (!results || typeof results !== 'object' || Array.isArray(results)) return {}
  const keys = new Set((legs || []).map((l) => l.key))
  return Object.fromEntries(Object.entries(results).filter(([k, v]) => keys.has(k) && FINAL.has(v)))
}

/**
 * @typedef {{ legs?: SlipLeg[], stake?: number | null, results?: unknown, cashOut?: unknown }} Slip
 * @typedef {Map<string | null | undefined, SlipSlate>} SlatesByDate
 */
/**
 * Leg grades from live slates, falling back to stored results where a slate is no
 * longer available. Returns the grades and the results to store (null when unchanged).
 * @param {Slip} slip @param {SlatesByDate} slatesByDate
 */
export function gradeWithStored(slip, slatesByDate) {
  const stored = cleanResults(slip.results, slip.legs)
  const live = gradeSlip(slip, slatesByDate).grades
  const grades = (slip.legs || []).map((l, i) => (FINAL.has(live[i]) ? live[i] : stored[String(l.key)] ?? live[i]))
  const next = { ...stored }
  ;(slip.legs || []).forEach((l, i) => { if (FINAL.has(grades[i])) next[String(l.key)] = grades[i] })
  const changed = Object.keys(next).length !== Object.keys(stored).length || Object.keys(next).some((k) => next[k] !== stored[k])
  return { grades, results: changed ? next : null }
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
 * The match as the leg saw it: a row the leg's match was merged into (found by an earlier id)
 * may spell the teams otherwise or list them the other way (live 2026-12-14: "Al Ahly v Asyut
 * Petrol" became "Al Ahly Cairo v Asyut Petroleum"), and the leg's pick uses its own names:
 * the leg's names, with the score turned to its order. Otherwise the match as it is.
 * @template {SlipMatch} M
 * @param {SlipLeg} leg @param {M | null | undefined} m
 * @returns {M | null | undefined}
 */
export function asLegSaw(leg, m) {
  if (!m || m.id === leg.matchId || !leg.home || !leg.away) return m
  const fx = { home: leg.home, away: leg.away, kickoffUtc: leg.kickoffUtc }
  const how = sameFixture(fx, m) ?? (leg.sport === 'football' ? sameFixtureOnDay(fx, m) : null)
  if (!how) return m
  const sc = /^(\d+)-(\d+)$/.exec(String(m.result?.score ?? ''))
  const score = sc && how === 'reversed' ? `${sc[2]}-${sc[1]}` : m.result?.score
  return { ...m, home: leg.home, away: leg.away, ...(m.result ? { result: { ...m.result, score } } : {}) }
}

/**
 * Grade every leg whose slate is available. `slatesByDate`: Map date → slate.
 * @param {Slip} slip @param {SlatesByDate} slatesByDate
 */
export function gradeSlip(slip, slatesByDate, now = new Date()) {
  const grades = (slip.legs || []).map((l) => {
    const s = slatesByDate.get(l.date)
    const m = matchById(s?.sports.find((x) => x.key === l.sport)?.matches, l.matchId)
    return gradeSlipLeg(l, asLegSaw(l, m), { slateDate: s?.slateDate ?? null, now })
  })
  return { status: slipStatus(grades), grades }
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
    return { legs: [], available, error: `No ${n}-leg combination has an estimated combined chance in the ${risk} band (${tier.label}); the nearest is ${pct(p)}, ${way} the band. ${p > tier.max ? 'More legs, or a more conservative level,' : 'Fewer legs, or a bolder level,'} would fit.` }
  }
  if (logGap(o, minTotalOdds, maxTotalOdds) > 0) {
    return { legs: [], available, error: `No ${n}-leg combination found with combined odds ${minTotalOdds ?? '…'}–${maxTotalOdds ?? '…'}${tier ? ` in the ${risk} band` : ''}; the closest was ${r2(o)}.` }
  }
  return { legs: picked, combinedProb: p, band: riskBand(p)?.label ?? null }
}

/** Plain-text slip for the clipboard. */
/** Money with thousands separators and 2 dp: fmtMoney(2700, 'R') → "R2,700.00"; "—" when not a number. */
/** @param {unknown} n @param {string} [currency] */
export const fmtMoney = (n, currency = '') => (typeof n === 'number' && Number.isFinite(n) ? `${currency}${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—')

/** Shown wherever combined odds are: on screen and in copied text (CALC-08). */
export const INDEPENDENCE_NOTE = 'Combined odds multiply the prices as if the selections were independent. An estimate, not a guarantee. 18+.'

/**
 * Plain-text accumulator for copying: legs, combined odds, stake and return, and the independence note.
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
  return [head, ...legs, ...money, ...(sum.combinedOdds != null ? [INDEPENDENCE_NOTE] : [])].join('\n')
}

/** Is this a result-type selection (for labelling)? */
/** @param {SlipLeg} l */
export const isResultLeg = (l) => isResultMarket(l.market) || l.market === DOUBLE_CHANCE || l.market === DRAW_NO_BET

/**
 * Clean a slip received from a browser or storage: known fields only, bounded
 * strings and numbers. Unknown legs are kept (they belong to the user) but cannot
 * gain fields the server did not set.
 * @param {unknown} input
 */
export function sanitizeSlip(input) {
  const raw = /** @type {{ legs?: unknown, stake?: unknown, currency?: unknown } | null | undefined} */ (input && typeof input === 'object' ? input : null)
  /** @param {unknown} v @param {number} [n] */
  const str = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : null)
  /** @param {unknown} v */
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  /** @param {unknown} v @param {string[]} allowed */
  const oneOf = (v, allowed) => (typeof v === 'string' && allowed.includes(v) ? v : null)
  const legs = (Array.isArray(raw?.legs) ? raw.legs : []).slice(0, MAX_LEGS).flatMap((/** @type {unknown} */ input) => {
    if (!input || typeof input !== 'object') return []
    const l = /** @type {Record<string, unknown>} */ (input)
    if (!str(l.matchId) || !str(l.market) || !str(l.pick)) return []
    const prob = num(l.prob)
    const backers = Array.isArray(l.backers) ? l.backers.filter((b) => typeof b === 'string').slice(0, 10).map((b) => b.slice(0, 40)) : []
    const leg = {
      date: str(l.date, 10), sport: str(l.sport, 40), matchId: str(l.matchId, 200), home: str(l.home), away: str(l.away),
      kickoff: str(l.kickoff, 20), market: str(l.market, 60), pick: str(l.pick), group: str(l.group, 40),
      backers,
      tier: shownTier(oneOf(l.tier, ['agree', 'expert', 'model', 'market', 'derived']) ?? 'model', backers),
      prob: prob != null && prob > 0 && prob < 1 ? prob : null,
      probFrom: oneOf(l.probFrom, ['market', 'model', 'market-goals']),
      odds: isValidOdds(l.odds) ? l.odds : null,
      oddsKind: oneOf(l.oddsKind, ['bookmaker', 'quoted', 'model-fair', 'estimate']),
      userOdds: isValidOdds(l.userOdds) ? l.userOdds : null,
    }
    /** @type {{ kickoffUtc?: string, goals?: GoalRates }} */
    const extra = {}
    const ko = str(l.kickoffUtc, 30)
    if (ko && typeof l.kickoffUtc === 'string' && Number.isFinite(Date.parse(l.kickoffUtc))) extra.kickoffUtc = l.kickoffUtc
    const goals = goalRates(l.goals)
    if (goals) extra.goals = goals
    const full = { ...leg, ...extra }
    return [{ ...full, key: selectionKey(full) }]
  })
  return {
    legs,
    // Stored in whole cents (B-01): 10.125 → 10.13; an amount that rounds to 0 is no stake.
    stake: isValidStake(raw?.stake) && isValidStake(normalizeMoney(raw.stake)) ? normalizeMoney(raw.stake) : null,
    currency: oneOf(raw?.currency, CURRENCIES) ?? '',
  }
}

/**
 * Settle a placed bet from its leg grades. Bookmaker convention: a void leg counts
 * at 1.00, so the return is stake × the product of the winning legs' prices. A bet
 * with no valid stake (or an unpriced winning leg) has no money figures.
 * Returns { status, returns, profit } (money figures null while pending).
 * @param {Slip | null | undefined} slip @param {string[]} grades
 * @returns {{ status: string, returns: number | null, profit: number | null }}
 */
export function settleSlip(slip, grades) {
  const status = slipStatus(grades)
  const stake = isValidStake(slip?.stake) ? slip.stake : null
  if (stake == null || status === 'pending') return { status, returns: null, profit: null }
  if (grades.includes('lost')) return { status, returns: 0, profit: -stake }
  /** @type {Array<[string, number]>} */
  const legs = []
  for (let i = 0; i < grades.length; i++) {
    const g = grades[i]
    const o = legOdds((slip?.legs ?? [])[i] ?? {})
    if ((g === 'won' || g === 'half-won') && !isValidOdds(o)) return { status, returns: null, profit: null }
    legs.push([g, /** @type {number} */ (o)])
  }
  const returns = fromCents(payoutCents(stake, legs))
  return { status, returns, profit: subMoney(returns, stake) }
}

/**
 * Win highlights for tracked bets: the biggest win by profit, the longest odds that
 * won, the best winning streak and the current run. Streaks follow the order placed
 * and count won / lost bets only (void and cashed-out bets are skipped).
 * @template {TrackedBet} B
 * @param {B[]} bets
 */
export function betHighlights(bets) {
  const won = bets.filter((b) => b.status === 'won')
  /** @param {B} b */
  const profitOf = (b) => (typeof b.profit === 'number' ? b.profit : NaN)
  /** @param {B} b */
  const oddsOf = (b) => (typeof b.summary?.combinedOdds === 'number' ? b.summary.combinedOdds : NaN)
  const biggestWin = won.filter((b) => Number.isFinite(profitOf(b))).reduce((/** @type {B | null} */ m, b) => (!m || profitOf(b) > profitOf(m) ? b : m), null)
  const longestOdds = won.filter((b) => Number.isFinite(oddsOf(b))).reduce((/** @type {B | null} */ m, b) => (!m || oddsOf(b) > oddsOf(m) ? b : m), null)
  const decided = bets.filter((b) => b.status === 'won' || b.status === 'lost')
    .sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
  let best = 0
  let run = 0
  for (const b of decided) {
    run = b.status === 'won' ? run + 1 : 0
    best = Math.max(best, run)
  }
  /** @type {{ status: string, length: number } | null} */
  let current = null
  for (let i = decided.length - 1; i >= 0; i--) {
    if (!current) current = { status: decided[i].status, length: 1 }
    else if (decided[i].status === current.status) current.length++
    else break
  }
  return { biggestWin, longestOdds, bestStreak: best, current }
}

/** Tracker reporting periods: days back from now (null = all time). */
export const BET_PERIODS = [
  { key: 'all', label: 'All time', days: null },
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
]

/**
 * @typedef {{ id?: string, name?: string, status: string, stake?: number | null, returns?: number | null, profit?: number | null, placedAt?: string | null, summary?: { combinedOdds?: number | null } | null, legs?: unknown[] }} TrackedBet
 */

/**
 * Bets placed within the last `days` days of `now` (all bets when days is null).
 * @template {{ placedAt?: string | null }} B
 * @param {B[]} bets @param {number | null | undefined} days
 */
export function betsInPeriod(bets, days, now = Date.now()) {
  if (days == null) return bets
  const from = now - days * 86400000
  return bets.filter((b) => { const t = Date.parse(b.placedAt ?? ''); return Number.isFinite(t) && t >= from && t <= now + 60000 })
}

/** A cash-out amount (gross, what the bookmaker paid): a finite amount ≥ 0, 2 dp. @param {unknown} v @returns {v is number} */
export function isValidCashOut(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e9
}

/**
 * Settle a tracked bet, honouring a recorded cash-out: the bet is then 'cashed', its
 * return is the amount received, whatever the legs did. Needs a stake.
 * @param {Slip | null | undefined} slip @param {string[]} grades
 */
export function settleTracked(slip, grades) {
  if (slip && isValidCashOut(slip.cashOut) && isValidStake(slip.stake)) {
    const returns = normalizeMoney(slip.cashOut)
    return { status: 'cashed', returns, profit: subMoney(returns, slip.stake) }
  }
  return settleSlip(slip, grades)
}

/**
 * Totals for a list of settled-or-pending bets ({ status, stake, returns, profit }).
 * Hit rate = won / (won + lost); voids and pending are counted separately. Money
 * totals use settled bets with a stake only, so ROI = profit / settled stake.
 * @template {TrackedBet} B
 * @param {B[]} bets
 */
export function trackerSummary(bets) {
  /** @param {string} s */
  const n = (s) => bets.filter((b) => b.status === s).length
  // Cashed-out bets count in the money totals, not in the hit rate (neither won nor lost).
  const settled = bets.filter((b) => ['won', 'lost', 'void', 'cashed'].includes(b.status) && typeof b.returns === 'number' && Number.isFinite(b.returns))
  const staked = sumMoney(settled.map((b) => /** @type {number} */ (b.stake)))
  const returned = sumMoney(settled.map((b) => /** @type {number} */ (b.returns)))
  const won = n('won')
  const lost = n('lost')
  return {
    bets: bets.length, won, lost, void: n('void'), pending: n('pending'), cashed: n('cashed'),
    hitRate: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : null,
    settledWithStake: settled.length,
    staked, returned, profit: subMoney(returned, staked),
    roi: staked > 0 ? Math.round(((returned - staked) / staked) * 1000) / 10 : null,
    bestWin: settled.filter((b) => b.status === 'won').reduce((/** @type {B | null} */ m, b) => ((b.profit ?? NaN) > (m?.profit ?? -Infinity) ? b : m), null),
  }
}

/**
 * Running profit / loss over the user's settled bets that have a stake, in the
 * order they were placed. Returns [{ id, name, status, profit, cumulative }].
 * @param {TrackedBet[]} bets
 */
export function profitSeries(bets) {
  let total = 0 // cents
  return bets
    .filter((b) => ['won', 'lost', 'void', 'cashed'].includes(b.status) && typeof b.profit === 'number' && Number.isFinite(b.profit))
    .sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
    .map((b) => {
      total += toCents(/** @type {number} */ (b.profit))
      return { id: b.id, name: b.name, status: b.status, profit: /** @type {number} */ (b.profit), cumulative: fromCents(total) }
    })
}

export const SIZE_BANDS = [
  { key: 'single', label: 'Singles', min: 1, max: 1 },
  { key: '2-4', label: '2–4 legs', min: 2, max: 4 },
  { key: '5-9', label: '5–9 legs', min: 5, max: 9 },
  { key: '10+', label: '10+ legs', min: 10, max: Infinity },
]

/**
 * Tracked bets grouped by number of legs, each band summarised like trackerSummary. Empty bands are left out.
 * @template {TrackedBet & { legs: unknown[] }} B
 * @param {B[]} bets
 */
export function summaryBySize(bets) {
  return SIZE_BANDS.flatMap((band) => {
    const inBand = bets.filter((b) => b.legs.length >= band.min && b.legs.length <= band.max)
    return inBand.length ? [{ ...band, ...trackerSummary(inBand) }] : []
  })
}

// ---------------------------------------------------------------------------
// Categories and outcome history (B11 API, B15 Tracker)

/** Size band by leg count: ≤ 3 low-leg, 4–6 medium, ≥ 7 high-variance. */
/** @param {number} n */
export const sizeCategory = (n) => (n <= 3 ? 'low-leg' : n <= 6 ? 'medium' : 'high-variance')

/**
 * Categories of an accumulator: its size band; `daily` when every leg is on one date;
 * `weekend` when every leg's date is a Saturday or Sunday (leg dates are calendar dates,
 * so no time-zone conversion is involved); and its origin (`custom` or `betpredict`).
 * @param {{ legs?: Array<{ date?: string | null }>, source?: string }} acca
 */
export function accaCategories(acca) {
  const legs = acca.legs || []
  const out = [sizeCategory(legs.length)]
  const dates = [...new Set(legs.map((l) => l.date).filter(Boolean))]
  if (legs.length && dates.length === 1 && legs.every((l) => l.date)) out.push('daily')
  /** @param {string} d */
  const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay()
  if (legs.length && legs.every((l) => l.date && [0, 6].includes(weekday(l.date)))) out.push('weekend')
  out.push(acca.source === 'betpredict' ? 'betpredict' : 'custom')
  return out
}

/** @type {Record<string, string>} */
export const CATEGORY_LABELS = {
  'low-leg': 'Low-leg (1–3)', medium: 'Medium (4–6)', 'high-variance': 'High-variance (7+)',
  daily: 'Daily (one date)', weekend: 'Weekend', custom: 'Your own', betpredict: 'From BetPredict',
}

/**
 * Outcome history of accumulators by status and by category (TRK-03). `items`:
 * [{ status, categories }]. Win rate = won ÷ (won + lost); void, cashed and pending are
 * counted separately and never in the rate.
 * @param {Array<{ status: string, categories?: string[] }>} items
 */
export function outcomeHistory(items) {
  /** @typedef {{ total: number, won: number, lost: number, void: number, cashed: number, pending: number }} Tally */
  /** @returns {Tally} */
  const empty = () => ({ total: 0, won: 0, lost: 0, void: 0, cashed: 0, pending: 0 })
  /** @param {Tally} o @param {string} st */
  const add = (o, st) => { o.total++; if (st in o) o[/** @type {keyof Tally} */ (st)]++ }
  /** @param {Tally} o */
  const rate = (o) => ({ ...o, settled: o.won + o.lost, winRate: o.won + o.lost ? Math.round((o.won / (o.won + o.lost)) * 1000) / 10 : null })
  const all = empty()
  /** @type {Record<string, Tally>} */
  const by = {}
  for (const it of items) {
    add(all, it.status)
    for (const c of it.categories ?? []) add((by[c] ??= empty()), it.status)
  }
  const order = Object.keys(CATEGORY_LABELS)
  return {
    overall: rate(all),
    byCategory: Object.entries(by).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)).map(([key, o]) => ({ key, label: CATEGORY_LABELS[key] ?? key, ...rate(o) })),
  }
}
