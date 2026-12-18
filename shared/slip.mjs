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
import { isResultMarket, normName, settleTip, sourceKind, pickOutcome } from './predictions.mjs'
import { isGradable, estimateProb, marketGroup, goalSpec } from './accumulators.mjs'
import { scoreMatrix, jointProb, rhoBounds, compatible, marketOutcome, settleScore } from './models/score-matrix.mjs'
import { compoundedMargin, impliedChance, riskBand, oneInN, RISK_TIERS } from './acca-math.mjs'
import { sameFixture, sameFixtureOnDay, teamKey } from './identity.mjs'
import { localDate, slateZone } from './dates.mjs'
import { isNoResultSource } from './coverage.mjs'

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
 */
export function parseDecimal(text) {
  const t = String(text ?? '').trim()
  if (!/^\d+([.,]\d+)?$/.test(t) || /^\d+,\d{3}$/.test(t)) return null
  return Number(t.replace(',', '.'))
}

export const CURRENCIES = ['', 'R', '£', '$', '€', '₦', 'KSh']
export const DOUBLE_CHANCE = 'Double Chance'
export const DRAW_NO_BET = 'Draw No Bet'
export const isCorrectScore = (market) => /correct score/i.test(String(market))
export const isAsianHandicap = (market) => /asian handicap/i.test(String(market))
/** Correct score: one exact score among dozens, so a pick wins rarely even when well judged. */
export const isHighUncertainty = (market) => isCorrectScore(market)

export { RISK_TIERS }

/** Market filters accepted by the builder and the assistant. */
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
const r2 = (n) => Math.round(n * 100) / 100
const TIER = { agree: 3, expert: 2, model: 1, derived: 1 }
const PRICE_RANK = { bookmaker: 3, quoted: 2, 'model-fair': 1 }

export const isValidOdds = (o) => Number.isFinite(o) && o >= MIN_ODDS && o <= MAX_ODDS
export const isValidStake = (s) => Number.isFinite(s) && s > 0 && s <= MAX_STAKE

export const selectionKey = (s) => [s.date, s.sport, s.matchId, s.market, s.pick].join('|')
export const matchKey = (l) => `${l.date}|${l.sport}|${l.matchId}`

/** Group a market for filtering (adds Double Chance to the accumulator groups). */
export const slipGroup = (market) => (market === DOUBLE_CHANCE || market === DRAW_NO_BET ? market
  : isCorrectScore(market) ? 'Correct score' : isAsianHandicap(market) ? 'Asian handicap' : marketGroup(market))

/** "2-1", "2 - 1" or "2:1" → "2-1"; null otherwise. */
export function csPick(pick) {
  const m = String(pick ?? '').trim().match(/^(\d{1,2})\s*[-:–]\s*(\d{1,2})$/)
  return m ? `${+m[1]}-${+m[2]}` : null
}

/** Which side a team name in a pick is ("Arsenal" → home), or null. */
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

/** The best price published for this pick on the slate: bookmaker > quoted > model fair. */
function bestPrice(match, market, pick) {
  let best = null
  for (const t of match.tips || []) {
    if (t.market !== market || String(t.pick).trim().toLowerCase() !== String(pick).trim().toLowerCase()) continue
    if (!isValidOdds(t.odds) || !PRICE_RANK[t.oddsKind]) continue
    if (!best || PRICE_RANK[t.oddsKind] > PRICE_RANK[best.kind]) best = { odds: t.odds, kind: t.oddsKind }
  }
  // The bookmaker Over/Under consensus (match.totals, A4) prices a totals pick at its line.
  const tot = match.totals
  if (tot && /total|over\/under/i.test(market) && !/team goals/i.test(market)) {
    const p = String(pick).toLowerCase()
    const line = Number(p.match(/(\d+(?:\.\d+)?)/)?.[1])
    const side = /\bover\b/.test(p) ? 'over' : /\bunder\b/.test(p) ? 'under' : null
    const odds = side && line === tot.line ? tot[side] : null
    if (isValidOdds(odds) && (!best || PRICE_RANK.bookmaker > PRICE_RANK[best.kind])) best = { odds, kind: 'bookmaker' }
  }
  return best
}

/** Which outcomes a Double Chance pick covers ("Arsenal or Draw" → home, draw). */
function dcOutcomes(pick, home, away) {
  const p = String(pick).toLowerCase()
  const parts = p.split(/\s+or\s+/)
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
 */
function drawNoBetOptions(match) {
  const p = match.probs
  if (!p || ![p.home, p.draw, p.away].every((x) => Number.isFinite(x) && x > 0)) return []
  const from = match.probsSource === 'market' ? 'market' : 'model'
  return [[match.home, p.home], [match.away, p.away]].map(([pick, x]) => {
    const pr = r2(Math.min(x / (p.home + p.away), 0.99))
    return { market: DRAW_NO_BET, pick, backers: [], tier: 'derived', prob: pr, probFrom: from, odds: r2(1 / pr), oddsKind: 'estimate' }
  })
}

function doubleChanceOptions(match) {
  const p = match.probs
  if (!p || ![p.home, p.draw, p.away].every((x) => Number.isFinite(x) && x > 0)) return []
  const from = match.probsSource === 'market' ? 'market' : 'model'
  return [
    [`${match.home} or Draw`, p.home + p.draw],
    [`Draw or ${match.away}`, p.draw + p.away],
    [`${match.home} or ${match.away}`, p.home + p.away],
  ].map(([pick, prob]) => {
    const pr = r2(Math.min(prob, 0.99))
    return { market: DOUBLE_CHANCE, pick, backers: [], tier: 'derived', prob: pr, probFrom: from, odds: r2(1 / pr), oddsKind: 'estimate' }
  })
}

/**
 * The match's market goal rates as a leg snapshot { lambda, mu, rho }, when the market
 * priced the totals (so the matrix is market evidence) and the rates are admissible.
 */
export function goalRates(g) {
  if (!g || typeof g !== 'object' || g.totalsAssumed === true) return null
  const { lambda, mu } = g
  const rho = g.rho ?? 0
  if (![lambda, mu].every((x) => Number.isFinite(x) && x > 0 && x <= 10) || !Number.isFinite(rho)) return null
  const [lo, hi] = rhoBounds(lambda, mu)
  return rho >= lo && rho <= hi ? { lambda, mu, rho } : null
}

/** A slip leg as a score-matrix spec (result, double chance, BTTS, half-line totals), or null. */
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
    return o ? { market: '1x2', pick: o } : null
  }
  return goalSpec(l.market, l.pick)
}

const sameRates = (a, b) => a && b && a.lambda === b.lambda && a.mu === b.mu && a.rho === b.rho

/**
 * Chance that every leg of one match wins: the leg's own estimate for a single leg;
 * for several, the joint probability over the match's score matrix (legs of one match
 * are not independent, so their chances are never multiplied). Null when it cannot be
 * computed honestly.
 */
export function groupChance(group) {
  if (group.length === 1) return Number.isFinite(group[0].prob) ? group[0].prob : null
  // Legs that cannot all win on any score (home win and away win): 0, with or without a model.
  const logical = group.map(legSpec)
  if (logical.every(Boolean) && compatible(logical) === false) return 0
  const g = goalRates(group[0].goals)
  if (!g || !group.every((l) => sameRates(goalRates(l.goals), g))) return null
  const specs = group.map(legSpec)
  if (specs.some((s) => !s)) return null
  try {
    return jointProb(scoreMatrix(g.lambda, g.mu, g.rho), specs)
  } catch {
    return null
  }
}

/**
 * Every selection a user can put on a slip for one match: each gradable prediction
 * (one per distinct market + pick, with all providers backing it) and Double Chance.
 */
export function selectionOptions(match, sport, date) {
  const byPick = new Map()
  for (const t of match.tips || []) {
    if (t.retired) continue
    const extra = (isCorrectScore(t.market) && csPick(t.pick)) || (isAsianHandicap(t.market) && parseHandicap(t.pick, match.home, match.away))
    if (!extra && !isGradable(t, match.home, match.away)) continue
    // One option per pick however a source capitalises it ("over 2.5" = "Over 2.5").
    const k = `${t.market}|${String(t.pick).trim().toLowerCase()}`
    const e = byPick.get(k) || { market: t.market, pick: String(t.pick).trim(), backers: [] }
    if (!e.backers.includes(t.source)) e.backers.push(t.source)
    byPick.set(k, e)
  }
  const rates = goalRates(match.goals)
  const opts = [...byPick.values()].map((e) => {
    const est = isCorrectScore(e.market) || isAsianHandicap(e.market) ? matrixEstimate(rates, legSpec({ ...e, home: match.home, away: match.away })) : estimateProb(match, e.market, e.pick)
    const price = bestPrice(match, e.market, e.pick)
    const expert = e.backers.some((s) => sourceKind(s) === 'expert')
    const model = e.backers.includes('model')
    let odds = price?.odds ?? null
    let oddsKind = price?.kind ?? null
    if (odds == null && est) { odds = r2(est.fairOdds ?? 1 / est.prob); oddsKind = 'estimate' }
    return {
      market: e.market, pick: e.pick, backers: e.backers,
      tier: expert && model ? 'agree' : expert ? 'expert' : 'model',
      prob: est?.prob ?? null, probFrom: est?.from ?? null, odds, oddsKind,
      ...(isHighUncertainty(e.market) ? { highUncertainty: true } : {}),
    }
  })
  opts.push(...doubleChanceOptions(match), ...drawNoBetOptions(match))
  const goals = goalRates(match.goals)
  return opts.map((o) => {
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
 */
export function dedupeByOutcome(options, keepKey = null) {
  const outcomeOf = (x) => (isResultMarket(x.market) ? pickOutcome(x, x.home, x.away) : null)
  const groups = new Map()
  for (const x of options) {
    const out = outcomeOf(x)
    if (!out) continue
    const g = `${x.market}|${out}`
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g).push(x)
  }
  const kept = new Map()
  for (const [g, xs] of groups) {
    if (xs.length < 2) continue
    const keep = xs.find((x) => x.key === keepKey) ?? xs[0]
    const backers = [...keep.backers]
    for (const x of xs) for (const b of x.backers) if (!backers.includes(b)) backers.push(b)
    kept.set(g, { ...keep, backers })
  }
  if (!kept.size) return options
  const out = []
  for (const x of options) {
    const o = outcomeOf(x)
    const g = o && `${x.market}|${o}`
    if (!g || !kept.has(g)) { out.push(x); continue }
    const k = kept.get(g)
    if (x.key === k.key) out.push(k)
  }
  return out
}

/** A match by id, also by an id it had in an earlier fetch run (`formerIds`, I-05). */
export const matchById = (matches, id) => matches?.find((x) => x.id === id) ?? matches?.find((x) => x.formerIds?.includes(id)) ?? null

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
 */
export const hasStarted = (m, now, slateDate = m?.date) => {
  if (now == null || !m) return false
  if (m.kickoffUtc) return Date.parse(m.kickoffUtc) <= +now
  // A clock time without its zone ("15:00", older slates) is left as it was: open.
  if (/^\d{1,2}:\d{2}$/.test(String(m.kickoff ?? '').trim())) return false
  return Boolean(slateDate) && localDate(new Date(+now), slateZone()) > slateDate
}

/** Matches open for selection: not settled and, given `now`, not kicked off. */
const openMatches = (slate, now = null) => slate.sports.flatMap((s) => s.matches.filter((m) => !m.result && !hasStarted(m, now, slate.slateDate)).map((m) => ({ m, sport: s.key })))

/** Find one selection on a slate by its key. */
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
const nameLetters = (s) => normName(String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
// "Home v Away" as people and the assistant write it: v, vs, versus, x, @, at, -.
const FIXTURE_SIDES = /\s+(?:v|vs\.?|versus|x|@|at|-|–)\s+/i

/**
 * Whether a team name fits what was asked: part of the name as listed, or the same team by its
 * full name or a short form ("Tottenham" for a slate's "Spurs").
 */
export function teamFits(name, text) {
  const t = nameLetters(text)
  if (!t) return false
  return nameLetters(name).includes(t) || teamKey(name) === teamKey(text) || nameLetters(teamKey(name)).includes(nameLetters(teamKey(text)))
}

/**
 * Whether a match fits a name: "Home v Away" in either order, or one team (2026-12-14: only one
 * team's listed name worked, so "Espanyol v Celta Vigo" and "Tottenham" for "Spurs" did not).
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
 */
export function findSelections(slate, f = {}) {
  const group = MARKET_FILTERS[f.market ?? 'any']
  const team = nameLetters(f.team) ? f.team : null
  const out = []
  for (const { m, sport } of openMatches(slate, f.now ?? null)) {
    if (f.sport && sport !== f.sport) continue
    if (team && !matchFitsName(m, team)) continue
    for (const o of selectionOptions(m, sport, slate.slateDate)) {
      if (group && o.group !== group) continue
      if (f.minProb != null && !(o.prob >= f.minProb)) continue
      if (f.agreement === 'agree' && o.tier !== 'agree') continue
      if (f.agreement === 'expert' && !['agree', 'expert'].includes(o.tier)) continue
      if (f.minOdds != null && !(o.odds >= f.minOdds)) continue
      if (f.maxOdds != null && !(o.odds <= f.maxOdds)) continue
      out.push(o)
    }
  }
  return out.sort(rankSelections)
}

export function rankSelections(a, b) {
  return TIER[b.tier] - TIER[a.tier] || (b.prob ?? 0) - (a.prob ?? 0) || a.key.localeCompare(b.key)
}

/** Effective price for a leg: the user's own price when set, otherwise the slate's. */
export const legOdds = (l) => (isValidOdds(l.userOdds) ? l.userOdds : l.odds)

/** Combined odds, returns, estimated chance and warnings for a slip. */
export function slipSummary({ legs = [], stake = null } = {}) {
  const prices = legs.map(legOdds)
  const priced = prices.filter(isValidOdds).length
  const complete = legs.length > 0 && priced === legs.length
  const product = complete ? prices.reduce((p, o) => p * o, 1) : null
  const s = isValidStake(stake) ? stake : null
  const returns = product != null && s != null ? fromCents(payoutCents(s, prices.map((o) => ['won', o]))) : null

  // Chance: independent across matches, joint within a match (A5).
  const groups = new Map()
  for (const l of legs) groups.set(matchKey(l), [...(groups.get(matchKey(l)) || []), l])
  const multi = [...groups.values()].filter((g) => g.length > 1)
  const groupChances = [...groups.values()].map(groupChance)
  const chance = legs.length && groupChances.every((c) => c != null) ? groupChances.reduce((p, c) => p * c, 1) : null

  const warnings = []
  const clashes = multi.filter((g) => groupChance(g) === 0 && compatible(g.map(legSpec)) === false)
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
  const estimated = legs.filter((l) => !isValidOdds(l.userOdds) && ['model-fair', 'estimate'].includes(l.oddsKind)).length
  if (estimated) warnings.push({ code: 'estimated_prices', text: `${estimated} of ${legs.length} prices are model or estimated fair prices, not bookmaker odds. Enter your bookmaker's prices for an accurate return.` })

  return {
    legs: legs.length,
    combinedOdds: product != null ? r2(product) : null,
    stake: s,
    returns,
    profit: returns != null ? subMoney(returns, s) : null,
    chance,
    chanceMethod: chance == null ? null : repeats ? 'joint' : 'independent',
    impliedChance: complete ? impliedChance(prices) : null,
    riskBand: riskBand(chance)?.label ?? null,
    oneInN: oneInN(chance),
    marginPerLeg: TYPICAL_MARGIN,
    compoundedMargin: legs.length ? compoundedMargin(TYPICAL_MARGIN, legs.length) : null,
    userPriced: legs.filter((l) => isValidOdds(l.userOdds)).length,
    warnings,
  }
}

/**
 * Chance (and fair price) of a correct-score or handicap pick from the market goal model,
 * or null without one. A handicap's chance is given it is settled (pushes refund).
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

/** A settled fraction { win, push, lose } as a grade; quarter lines give half grades. */
function fractionGrade(s) {
  if (s.win === 1) return 'won'
  if (s.lose === 1) return 'lost'
  if (s.push === 1) return 'void'
  return s.win > 0 ? 'half-won' : 'half-lost'
}

/** What a leg pays per unit staked on it, by grade (void = 1; a half win pays half at the odds and refunds half). */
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
 */
export function gradeSlipLeg(leg, match, { slateDate = null, now = new Date() } = {}) {
  if (!match?.result) {
    if (match?.postponed) return 'postponed'
    return slateDate && isNoResultSource(match, slateDate, now) ? 'no_source' : 'pending'
  }
  const mm = String(match.result.score || '').match(/^(\d+)-(\d+)$/)
  if (!mm) return match.result.status === 'void' ? 'void' : 'pending'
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
  return settleTip(leg, hg, ag, match.home, match.away)
}

/**
 * Slip status from its leg grades: lost if any leg lost; won when settled with a (half)
 * win. A slip whose best leg was a half loss is 'lost' with a partial return.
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
 */
export function cleanResults(results, legs) {
  if (!results || typeof results !== 'object' || Array.isArray(results)) return {}
  const keys = new Set((legs || []).map((l) => l.key))
  return Object.fromEntries(Object.entries(results).filter(([k, v]) => keys.has(k) && FINAL.has(v)))
}

/**
 * Leg grades from live slates, falling back to stored results where a slate is no
 * longer available. Returns the grades and the results to store (null when unchanged).
 */
export function gradeWithStored(slip, slatesByDate) {
  const stored = cleanResults(slip.results, slip.legs)
  const live = gradeSlip(slip, slatesByDate).grades
  const grades = (slip.legs || []).map((l, i) => (FINAL.has(live[i]) ? live[i] : stored[l.key] ?? live[i]))
  const next = { ...stored }
  ;(slip.legs || []).forEach((l, i) => { if (FINAL.has(grades[i])) next[l.key] = grades[i] })
  const changed = Object.keys(next).length !== Object.keys(stored).length || Object.keys(next).some((k) => next[k] !== stored[k])
  return { grades, results: changed ? next : null }
}

/**
 * Unsettled legs whose match settlement found no result source for (its last check recorded
 * `resultSource.provider` null): a slip holding one may never settle (2026-12-14: published
 * tickets with such legs stayed pending for days). A match not checked yet is not counted.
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
 */
export function asLegSaw(leg, m) {
  if (!m || m.id === leg.matchId || !leg.home || !leg.away) return m
  const how = sameFixture(leg, m) ?? (leg.sport === 'football' ? sameFixtureOnDay(leg, m) : null)
  if (!how) return m
  const sc = /^(\d+)-(\d+)$/.exec(String(m.result?.score ?? ''))
  const score = sc && how === 'reversed' ? `${sc[2]}-${sc[1]}` : m.result?.score
  return { ...m, home: leg.home, away: leg.away, ...(m.result ? { result: { ...m.result, score } } : {}) }
}

/** Grade every leg whose slate is available. `slatesByDate`: Map date → slate. */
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
const pct = (p) => `${Math.round(p * 1000) / 10}%`
/** How far x is outside [lo, hi] on a log scale (0 inside); a missing bound is open. */
const logGap = (x, lo, hi) => (lo != null && x < lo ? Math.log(lo / x) : 0) + (hi != null && x > hi ? Math.log(x / hi) : 0)

/**
 * Expert picks for an automatic build when no leg has an estimated chance: one per match,
 * most expert sources backing the outcome first (a team's spellings merged), ties by kick-off.
 */
function expertBuild(slate, filters, n, cap) {
  const byMatch = new Map()
  for (const o of findSelections(slate, filters)) {
    if (o.highUncertainty || !['agree', 'expert'].includes(o.tier)) continue
    byMatch.set(matchKey(o), [...(byMatch.get(matchKey(o)) || []), o])
  }
  const experts = (o) => o.backers.filter((b) => sourceKind(b) === 'expert').length
  const best = [...byMatch.values()]
    .flatMap((opts) => dedupeByOutcome(opts))
    .sort((a, b) => experts(b) - experts(a) || TIER[b.tier] - TIER[a.tier] || (a.kickoff || '').localeCompare(b.kickoff || '') || a.key.localeCompare(b.key))
  const legs = []
  const used = new Set()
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
 * @param {any} slate
 * @param {Record<string, any>} [opts]
 */
export function autoBuild(slate, { legs: size, risk, minTotalOdds, maxTotalOdds, ...filters } = {}) {
  const n = Math.max(1, Math.min(MAX_LEGS, Math.round(size) || 0))
  const tier = RISK_TIERS[risk] ?? null
  // Correct score is never chosen automatically (high uncertainty); a user can add one by hand.
  const pool = findSelections(slate, filters).filter((o) => isValidOdds(o.odds) && !o.highUncertainty && Number.isFinite(o.prob) && o.prob > 0)
  const cap = (filters.market ?? 'any') === 'any' && n > 1 ? Math.ceil(n / 2) : n
  const ask = [
    filters.minProb != null ? `estimated chance at least ${Math.round(filters.minProb * 100)}%` : 'an estimated chance',
    filters.market && filters.market !== 'any' ? `market ${filters.market}` : null,
    filters.sport ? `sport ${filters.sport}` : null,
  ].filter(Boolean).join(', ')

  const picked = []
  const used = new Set()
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
  const gap = (o, p) => logGap(o, minTotalOdds, maxTotalOdds) + (tier ? logGap(p, tier.min, tier.max) : 0)
  for (let step = 0; step < 4 * MAX_LEGS && gap(odds(), prob()) > 0; step++) {
    const [o0, p0] = [odds(), prob()]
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
export const fmtMoney = (n, currency = '') => (Number.isFinite(n) ? `${currency}${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—')

/** Shown wherever combined odds are: on screen and in copied text (CALC-08). */
export const INDEPENDENCE_NOTE = 'Combined odds multiply the prices as if the selections were independent. An estimate, not a guarantee. 18+.'

/** Plain-text accumulator for copying: legs, combined odds, stake and return, and the independence note. */
export function slipText(slip, { currency = '' } = {}) {
  const sum = slipSummary(slip)
  const head = `BetPredict accumulator — ${sum.legs} selection${sum.legs === 1 ? '' : 's'}${sum.combinedOdds ? `, combined odds ${sum.combinedOdds.toFixed(2)}` : ''}`
  const legs = (slip.legs || []).map((l, i) => {
    const o = legOdds(l)
    return `${i + 1}. ${l.home} v ${l.away}: ${l.market} — ${l.pick}${isValidOdds(o) ? ` @ ${o.toFixed(2)}` : ''}`
  })
  const money = sum.returns != null ? [`Stake ${fmtMoney(sum.stake, currency)} → potential return ${fmtMoney(sum.returns, currency)}`] : []
  return [head, ...legs, ...money, ...(sum.combinedOdds != null ? [INDEPENDENCE_NOTE] : [])].join('\n')
}

/** Is this a result-type selection (for labelling)? */
export const isResultLeg = (l) => isResultMarket(l.market) || l.market === DOUBLE_CHANCE || l.market === DRAW_NO_BET

/**
 * Clean a slip received from a browser or storage: known fields only, bounded
 * strings and numbers. Unknown legs are kept (they belong to the user) but cannot
 * gain fields the server did not set.
 */
export function sanitizeSlip(raw) {
  const str = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : null)
  const num = (v) => (Number.isFinite(v) ? v : null)
  const legs = (Array.isArray(raw?.legs) ? raw.legs : []).slice(0, MAX_LEGS).flatMap((l) => {
    if (!l || typeof l !== 'object' || !str(l.matchId) || !str(l.market) || !str(l.pick)) return []
    const leg = {
      date: str(l.date, 10), sport: str(l.sport, 40), matchId: str(l.matchId, 200), home: str(l.home), away: str(l.away),
      kickoff: str(l.kickoff, 20), market: str(l.market, 60), pick: str(l.pick), group: str(l.group, 40),
      backers: Array.isArray(l.backers) ? l.backers.filter((b) => typeof b === 'string').slice(0, 10).map((b) => b.slice(0, 40)) : [],
      tier: ['agree', 'expert', 'model', 'derived'].includes(l.tier) ? l.tier : 'model',
      prob: num(l.prob) != null && l.prob > 0 && l.prob < 1 ? l.prob : null,
      probFrom: ['market', 'model', 'market-goals'].includes(l.probFrom) ? l.probFrom : null,
      odds: isValidOdds(l.odds) ? l.odds : null,
      oddsKind: ['bookmaker', 'quoted', 'model-fair', 'estimate'].includes(l.oddsKind) ? l.oddsKind : null,
      userOdds: isValidOdds(l.userOdds) ? l.userOdds : null,
    }
    /** @type {Record<string, any>} */
    const extra = {}
    if (str(l.kickoffUtc, 30) && Number.isFinite(Date.parse(l.kickoffUtc))) extra.kickoffUtc = l.kickoffUtc
    const goals = goalRates(l.goals)
    if (goals) extra.goals = goals
    const full = { ...leg, ...extra }
    return [{ ...full, key: selectionKey(full) }]
  })
  return {
    legs,
    // Stored in whole cents (B-01): 10.125 → 10.13; an amount that rounds to 0 is no stake.
    stake: isValidStake(raw?.stake) && isValidStake(normalizeMoney(raw.stake)) ? normalizeMoney(raw.stake) : null,
    currency: CURRENCIES.includes(raw?.currency) ? raw.currency : '',
  }
}

/**
 * Settle a placed bet from its leg grades. Bookmaker convention: a void leg counts
 * at 1.00, so the return is stake × the product of the winning legs' prices. A bet
 * with no valid stake (or an unpriced winning leg) has no money figures.
 * Returns { status, returns, profit } (money figures null while pending).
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
    const o = legOdds(slip.legs[i])
    if ((g === 'won' || g === 'half-won') && !isValidOdds(o)) return { status, returns: null, profit: null }
    legs.push([g, o])
  }
  const returns = fromCents(payoutCents(stake, legs))
  return { status, returns, profit: subMoney(returns, stake) }
}

/**
 * Win highlights for tracked bets: the biggest win by profit, the longest odds that
 * won, the best winning streak and the current run. Streaks follow the order placed
 * and count won / lost bets only (void and cashed-out bets are skipped).
 */
export function betHighlights(bets) {
  const won = bets.filter((b) => b.status === 'won')
  const biggestWin = won.filter((b) => Number.isFinite(b.profit)).reduce((m, b) => (!m || b.profit > m.profit ? b : m), null)
  const longestOdds = won.filter((b) => Number.isFinite(b.summary?.combinedOdds)).reduce((m, b) => (!m || b.summary.combinedOdds > m.summary.combinedOdds ? b : m), null)
  const decided = bets.filter((b) => b.status === 'won' || b.status === 'lost')
    .sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
  let best = 0
  let run = 0
  for (const b of decided) {
    run = b.status === 'won' ? run + 1 : 0
    best = Math.max(best, run)
  }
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

/** Bets placed within the last `days` days of `now` (all bets when days is null). */
export function betsInPeriod(bets, days, now = Date.now()) {
  if (days == null) return bets
  const from = now - days * 86400000
  return bets.filter((b) => { const t = Date.parse(b.placedAt); return Number.isFinite(t) && t >= from && t <= now + 60000 })
}

/** A cash-out amount (gross, what the bookmaker paid): a finite amount ≥ 0, 2 dp. */
export function isValidCashOut(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e9
}

/**
 * Settle a tracked bet, honouring a recorded cash-out: the bet is then 'cashed', its
 * return is the amount received, whatever the legs did. Needs a stake.
 */
export function settleTracked(slip, grades) {
  if (isValidCashOut(slip?.cashOut) && isValidStake(slip?.stake)) {
    const returns = normalizeMoney(slip.cashOut)
    return { status: 'cashed', returns, profit: subMoney(returns, slip.stake) }
  }
  return settleSlip(slip, grades)
}

/**
 * Totals for a list of settled-or-pending bets ({ status, stake, returns, profit }).
 * Hit rate = won / (won + lost); voids and pending are counted separately. Money
 * totals use settled bets with a stake only, so ROI = profit / settled stake.
 */
export function trackerSummary(bets) {
  const n = (s) => bets.filter((b) => b.status === s).length
  // Cashed-out bets count in the money totals, not in the hit rate (neither won nor lost).
  const settled = bets.filter((b) => ['won', 'lost', 'void', 'cashed'].includes(b.status) && Number.isFinite(b.returns))
  const staked = sumMoney(settled.map((b) => b.stake))
  const returned = sumMoney(settled.map((b) => b.returns))
  const won = n('won')
  const lost = n('lost')
  return {
    bets: bets.length, won, lost, void: n('void'), pending: n('pending'), cashed: n('cashed'),
    hitRate: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : null,
    settledWithStake: settled.length,
    staked, returned, profit: subMoney(returned, staked),
    roi: staked > 0 ? Math.round(((returned - staked) / staked) * 1000) / 10 : null,
    bestWin: settled.filter((b) => b.status === 'won').reduce((m, b) => (b.profit > (m?.profit ?? -Infinity) ? b : m), null),
  }
}

/**
 * Running profit / loss over the user's settled bets that have a stake, in the
 * order they were placed. Returns [{ id, name, status, profit, cumulative }].
 */
export function profitSeries(bets) {
  let total = 0 // cents
  return bets
    .filter((b) => ['won', 'lost', 'void', 'cashed'].includes(b.status) && Number.isFinite(b.profit))
    .sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
    .map((b) => {
      total += toCents(b.profit)
      return { id: b.id, name: b.name, status: b.status, profit: b.profit, cumulative: fromCents(total) }
    })
}

export const SIZE_BANDS = [
  { key: 'single', label: 'Singles', min: 1, max: 1 },
  { key: '2-4', label: '2–4 legs', min: 2, max: 4 },
  { key: '5-9', label: '5–9 legs', min: 5, max: 9 },
  { key: '10+', label: '10+ legs', min: 10, max: Infinity },
]

/** Tracked bets grouped by number of legs, each band summarised like trackerSummary. Empty bands are left out. */
export function summaryBySize(bets) {
  return SIZE_BANDS.flatMap((band) => {
    const inBand = bets.filter((b) => b.legs.length >= band.min && b.legs.length <= band.max)
    return inBand.length ? [{ ...band, ...trackerSummary(inBand) }] : []
  })
}

// ---------------------------------------------------------------------------
// Categories and outcome history (B11 API, B15 Tracker)

/** Size band by leg count: ≤ 3 low-leg, 4–6 medium, ≥ 7 high-variance. */
export const sizeCategory = (n) => (n <= 3 ? 'low-leg' : n <= 6 ? 'medium' : 'high-variance')

/**
 * Categories of an accumulator: its size band; `daily` when every leg is on one date;
 * `weekend` when every leg's date is a Saturday or Sunday (leg dates are calendar dates,
 * so no time-zone conversion is involved); and its origin (`custom` or `betpredict`).
 */
export function accaCategories(acca) {
  const legs = acca.legs || []
  const out = [sizeCategory(legs.length)]
  const dates = [...new Set(legs.map((l) => l.date).filter(Boolean))]
  if (legs.length && dates.length === 1 && legs.every((l) => l.date)) out.push('daily')
  const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay()
  if (legs.length && legs.every((l) => l.date && [0, 6].includes(weekday(l.date)))) out.push('weekend')
  out.push(acca.source === 'betpredict' ? 'betpredict' : 'custom')
  return out
}

export const CATEGORY_LABELS = {
  'low-leg': 'Low-leg (1–3)', medium: 'Medium (4–6)', 'high-variance': 'High-variance (7+)',
  daily: 'Daily (one date)', weekend: 'Weekend', custom: 'Your own', betpredict: 'From BetPredict',
}

/**
 * Outcome history of accumulators by status and by category (TRK-03). `items`:
 * [{ status, categories }]. Win rate = won ÷ (won + lost); void, cashed and pending are
 * counted separately and never in the rate.
 */
export function outcomeHistory(items) {
  const empty = () => ({ total: 0, won: 0, lost: 0, void: 0, cashed: 0, pending: 0 })
  const add = (o, st) => { o.total++; if (st in o) o[st]++ }
  const rate = (o) => ({ ...o, settled: o.won + o.lost, winRate: o.won + o.lost ? Math.round((o.won / (o.won + o.lost)) * 1000) / 10 : null })
  const all = empty()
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
