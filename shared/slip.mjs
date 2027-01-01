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
import { fromCents, payoutCents, sumMoney, subMoney, normalizeMoney } from './money.mjs'
import { isResultMarket, normName, gradeTip, pickOutcome } from './predictions.mjs'
import { goalSpec, shownTier } from './accumulators.mjs'
import { scoreMatrix, jointProb, rhoBounds, compatible, settleScore } from './models/score-matrix.mjs'
import { compoundedMargin, impliedChance, riskBand, oneInN } from './acca-math.mjs'
import { sameFixture, sameFixtureOnDay } from './identity.mjs'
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

// Money: exact decimal arithmetic (B-01). r2 stays for non-money display figures (combined odds).
/** @param {number} n */
export const r2 = (n) => Math.round(n * 100) / 100

/** @param {unknown} o @returns {o is number} */
export const isValidOdds = (o) => typeof o === 'number' && Number.isFinite(o) && o >= MIN_ODDS && o <= MAX_ODDS
/** One price for a whole bet: a long accumulator's goes far beyond one selection's. */
export const MAX_TOTAL_ODDS = 1_000_000
/** @param {unknown} o @returns {o is number} */
export const isValidTotalOdds = (o) => typeof o === 'number' && Number.isFinite(o) && o >= MIN_ODDS && o <= MAX_TOTAL_ODDS
/** @param {unknown} s @returns {s is number} */
export const isValidStake = (s) => typeof s === 'number' && Number.isFinite(s) && s > 0 && s <= MAX_STAKE

/** @param {{ date?: unknown, sport?: unknown, matchId?: unknown, market?: unknown, pick?: unknown }} s */
export const selectionKey = (s) => [s.date, s.sport, s.matchId, s.market, s.pick].join('|')
/** @param {{ date?: unknown, sport?: unknown, matchId?: unknown }} l */
export const matchKey = (l) => `${l.date}|${l.sport}|${l.matchId}`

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

/** A match by id, also by an id it had in an earlier fetch run (`formerIds`, I-05). */
/**
 * @template {{ id?: string, formerIds?: string[] }} M
 * @param {M[] | null | undefined} matches @param {unknown} id
 * @returns {M | null}
 */
export const matchById = (matches, id) => matches?.find((x) => x.id === id) ?? matches?.find((x) => x.formerIds?.includes(String(id))) ?? null

/** Effective price for a leg: the user's own price when set, otherwise the slate's. @param {SlipLeg} l */
export const legOdds = (l) => (isValidOdds(l.userOdds) ? l.userOdds : l.odds)

/**
 * Combined odds, returns, estimated chance and warnings for a slip.
 * With `totalOdds`, one price for the whole bet, the legs' own prices are not used.
 * @param {{ legs?: SlipLeg[], stake?: number | null, totalOdds?: number | null }} [slip]
 */
export function slipSummary({ legs = [], stake = null, totalOdds = null } = {}) {
  const prices = legs.map(legOdds)
  const priced = prices.filter(isValidOdds).length
  const total = legs.length > 0 && isValidTotalOdds(totalOdds) ? totalOdds : null
  const complete = legs.length > 0 && (total != null || priced === legs.length)
  // Every price is valid when complete.
  const valid = total != null ? [total] : /** @type {number[]} */ (prices)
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
    const head = `${repeats} match${repeats > 1 ? 'es have' : ' has'} more than one selection. Selections from the same match are linked${total != null ? '' : ', so the combined odds overstate the real price'}`
    const allJoint = multi.filter((g) => !clashes.includes(g)).every((g) => groupChance(g) != null)
    warnings.push({
      code: 'same_match',
      text: allJoint
        ? `${head}; their chance is computed jointly from the match's score matrix.`
        : `${head}, and without a goal model for ${repeats > 1 ? 'those matches' : 'that match'} there is no estimated chance.`,
    })
  }
  if (legs.length && !complete) warnings.push({ code: 'unpriced', text: `${legs.length - priced} selection${legs.length - priced > 1 ? 's have' : ' has'} no price. ${multi.length ? 'A bookmaker gives linked selections one price together: enter it as Total odds, in the builder or the Bet tracker.' : "Enter your bookmaker's price to see combined odds."}` })
  const fair = (/** @type {SlipLeg} */ l) => !isValidOdds(l.userOdds) && ['model-fair', 'estimate'].includes(l.oddsKind ?? '')
  const estimated = total != null ? 0 : legs.filter(fair).length
  // Only a bookmaker's price carries a margin, so fair prices are left out of it (B-1, 2026-12-22).
  // One price for the whole bet does not say what margin each leg carries.
  const bookPriced = total != null ? 0 : legs.filter((l) => isValidOdds(legOdds(l)) && !fair(l)).length
  if (estimated) warnings.push({ code: 'estimated_prices', text: `${estimated} of ${legs.length} prices are model or estimated fair prices, not bookmaker odds. Enter your bookmaker's prices for an accurate return.` })

  return {
    legs: legs.length,
    combinedOdds: product != null ? r2(product) : null,
    stake: s,
    returns,
    profit: returns != null && s != null ? subMoney(returns, s) : null,
    chance,
    chanceMethod: chance == null ? null : repeats ? 'joint' : 'independent',
    // Not for legs of one match (review U14): the product treats linked legs as unrelated, unless the
    // bookmaker gave one price for the bet. With fair prices only, this is the estimate again, not something a bookmaker's prices imply.
    impliedChance: (total != null || (complete && bookPriced && !multi.length)) ? impliedChance(valid) : null,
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
 * @typedef {{ legs?: SlipLeg[], stake?: number | null, totalOdds?: number | null, results?: unknown, cashOut?: unknown }} Slip `totalOdds`: one price for the whole bet, as a bookmaker gives for linked selections (iteration 158)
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

/** Money with thousands separators and 2 dp: fmtMoney(2700, 'R') → "R2,700.00"; "—" when not a number. */
/** @param {unknown} n @param {string} [currency] */
export const fmtMoney = (n, currency = '') => (typeof n === 'number' && Number.isFinite(n) ? `${currency}${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—')

/**
 * Clean a slip received from a browser or storage: known fields only, bounded
 * strings and numbers. Unknown legs are kept (they belong to the user) but cannot
 * gain fields the server did not set. A selection is kept once, its first time; a bet already placed
 * (`placedAt`) stays as it was recorded.
 * @param {unknown} input
 */
export function sanitizeSlip(input) {
  const raw = /** @type {{ legs?: unknown, stake?: unknown, currency?: unknown, totalOdds?: unknown, placedAt?: unknown } | null | undefined} */ (input && typeof input === 'object' ? input : null)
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
      probFrom: oneOf(l.probFrom, ['market', 'model', 'market-goals', 'season']),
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
  }).filter((l, i, all) => raw?.placedAt || all.findIndex((x) => x.key === l.key) === i)
  return {
    legs,
    // Stored in whole cents (B-01): 10.125 → 10.13; an amount that rounds to 0 is no stake.
    stake: isValidStake(raw?.stake) && isValidStake(normalizeMoney(raw.stake)) ? normalizeMoney(raw.stake) : null,
    currency: oneOf(raw?.currency, CURRENCIES) ?? '',
    .../** @type {{ totalOdds?: number | null }} */ (legs.length && isValidTotalOdds(raw?.totalOdds) ? { totalOdds: raw.totalOdds } : {}),
  }
}

/**
 * Settle a placed bet from its leg grades. Bookmaker convention: a void leg counts
 * at 1.00, so the return is stake × the product of the winning legs' prices. A bet
 * with no valid stake (or an unpriced winning leg) has no money figures. A bet with one price
 * for all of it (`totalOdds`) pays that when every leg won; with a void leg the bookmaker sets a
 * new price, which is not known here, so there are no figures either.
 * Returns { status, returns, profit } (money figures null while pending).
 * @param {Slip | null | undefined} slip @param {string[]} grades
 * @returns {{ status: string, returns: number | null, profit: number | null }}
 */
export function settleSlip(slip, grades) {
  const status = slipStatus(grades)
  const stake = isValidStake(slip?.stake) ? slip.stake : null
  if (stake == null || status === 'pending') return { status, returns: null, profit: null }
  if (grades.includes('lost')) return { status, returns: 0, profit: -stake }
  if (isValidTotalOdds(slip?.totalOdds) && grades.some((g) => g !== 'void')) {
    if (grades.some((g) => g !== 'won')) return { status, returns: null, profit: null }
    const returns = fromCents(payoutCents(stake, [['won', slip.totalOdds]]))
    return { status, returns, profit: subMoney(returns, stake) }
  }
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
 * @typedef {{ id?: string, name?: string, status: string, stake?: number | null, returns?: number | null, profit?: number | null, placedAt?: string | null, summary?: { combinedOdds?: number | null } | null, legs?: unknown[] }} TrackedBet
 */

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