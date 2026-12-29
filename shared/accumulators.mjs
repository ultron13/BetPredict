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
import { isResultMarket, pickOutcome, sourceKind, settleTip, unsettleable } from './predictions.mjs'
import { sameFixture, sameFixtureOnDay } from './identity.mjs'
import { scoreMatrix, marketProb } from './models/score-matrix.mjs'
import { riskBand, oneInN } from './acca-math.mjs'
import { isNoResultSource } from './coverage.mjs'

/**
 * @typedef {import('./predictions.mjs').Tip & { prob?: number | null }} AccTip
 * @typedef {{ lambda: number, mu: number, rho?: number, totalsAssumed?: boolean }} GoalModel
 * @typedef {Omit<import('./predictions.mjs').PredMatch, 'tips'> & { id: string, kickoff?: string | null, kickoffUtc?: string | null, goals?: GoalModel | null, tips?: AccTip[], result?: { score?: string, tipResults?: Array<string | null> } | null, postponed?: { source?: string, competition?: string | null, abandoned?: boolean, rescheduledTo?: string | null, checkedAt?: string } | null, day?: string, formerIds?: string[], resultSource?: import('./coverage.mjs').ResultSource }} AccMatch
 * @typedef {{ slateDate?: string, sports: Array<{ key: string, matches: AccMatch[] }> }} AccSlate
 * @typedef {'agree' | 'expert' | 'model' | 'market'} Tier
 * @typedef {{ matchId: string, sport: string, home?: string | null, away?: string | null, kickoff: string | null, kickoffUtc?: string, link: string | null, market?: string | null, pick?: unknown, group: string, backers: string[], tier: Tier, prob: number | null, probFrom: string | null, date?: string }} Leg
 * @typedef {{ sport: string, matchId: string, home?: string | null, away?: string | null, kickoffUtc?: string | null, market?: string | null, pick?: unknown, date?: string | null, result?: string }} LegRef a leg as stored on a ticket or a slip
 * @typedef {'won' | 'lost' | 'void' | 'pending' | 'postponed' | 'no_source'} LegGrade
 */

export const ACCA_SIZES = [2, 4, 5, 6, 8, 10, 13, 16, 20, 25, 30]
// The size the Accumulators page opens on (links without ?size= keep meaning 6 legs).
export const ACCA_DEFAULT_SIZE = 6
/** A leg must be likelier than not by its estimate to join a daily accumulator (eligibility, not risk). */
export const MIN_LEG_PROB = 0.5
/** Where a leg's probability came from, in words. */
/** @type {Record<string, string>} */
export const PROB_FROM_LABEL = { market: 'market', model: 'model', 'market-goals': 'market goal model', season: 'season results' }
/** @param {string | null | undefined} from */
export const probFromLabel = (from) => (from == null ? undefined : PROB_FROM_LABEL[from]) ?? from ?? ''
/** Who backs a leg, in words. @type {Record<Tier, string>} */
export const TIER_LABEL = { agree: 'Expert + model agree', expert: 'Expert only', model: 'Model only', market: 'Bookmaker market only' }
/** @type {Record<Tier, number>} */
const TIER = { agree: 3, expert: 2, model: 1, market: 1 }

/**
 * Who backs a leg: experts and the model, experts, the model, or only the bookmaker market
 * (iteration 89: such a leg was labelled "Model only"). The market ranks with the model.
 * @param {string[]} backers @returns {Tier}
 */
export function legTier(backers) {
  const expert = backers.some((s) => sourceKind(s) === 'expert')
  const model = backers.includes('model')
  return expert && model ? 'agree' : expert ? 'expert' : model || !backers.length ? 'model' : 'market'
}

/**
 * The tier to show for a stored leg: tickets and slips saved before iteration 89 say 'model'
 * for a leg only the bookmaker market backs.
 * @template {string} T
 * @param {T} tier @param {string[] | null | undefined} backers @returns {T | 'market'}
 */
export const shownTier = (tier, backers) => (tier === 'model' && legTier(backers ?? []) === 'market' ? 'market' : tier)

/** Market group used for the "mixture of markets" rule. @param {string | null} [market] */
export function marketGroup(market = '') {
  if (market == null) return market
  if (isResultMarket(market)) return 'Result'
  if (/both teams/i.test(market)) return 'Both teams to score'
  if (/total|over\/under/i.test(market)) return 'Totals'
  return market
}

/** @param {unknown} pick */
const lineOf = (pick) => String(pick).match(/(\d+(?:\.\d+)?)/)?.[1] ?? null

/**
 * Can a final score settle this pick?
 * @param {import('./predictions.mjs').Tip} tip @param {string | null | undefined} home @param {string | null | undefined} away
 */
export function isGradable(tip, home, away) {
  const m = String(tip.market || '')
  const p = String(tip.pick || '').toLowerCase()
  // Iteration 86: a half, a count other than the score, or one team's total cannot be graded.
  if (unsettleable(tip, home, away)) return false
  if (isResultMarket(m)) return pickOutcome(tip, home, away) != null
  if (/both teams/i.test(m)) return /\b(yes|no)\b/.test(p)
  if (/team goals|correct score/i.test(m)) return false
  if (/total|over\/under/i.test(m)) return lineOf(p) != null && /\b(over|under)\b/.test(p)
  return false
}

/** The opposite side of a two-way pick ("Over 2.5" ↔ "Under 2.5", "Yes" ↔ "No"). */
/** @param {unknown} a @param {unknown} b */
function sameSide(a, b) {
  return String(a).toLowerCase().trim() === String(b).toLowerCase().trim()
}
/** @param {unknown} a @param {unknown} b */
function oppositeSide(a, b) {
  const x = String(a).toLowerCase()
  const y = String(b).toLowerCase()
  if (/\byes\b/.test(x)) return /\bno\b/.test(y)
  if (/\bno\b/.test(x)) return /\byes\b/.test(y)
  /** @param {string} s */
  const sides = (s) => (/\bover\b/.test(s) ? 'over' : /\bunder\b/.test(s) ? 'under' : null)
  return Boolean(sides(x) && sides(y) && sides(x) !== sides(y) && lineOf(x) === lineOf(y))
}

/**
 * Probability estimate for a pick, with where it came from. Result markets use
 * the match's probability strip; other markets use the model's own estimate for
 * the same pick (or its complement on a two-way market). Unknown → null.
 * @param {AccMatch} match @param {string | null | undefined} market @param {unknown} pick
 * @returns {{ prob: number, from: string } | null}
 */
export function estimateProb(match, market, pick) {
  if (isResultMarket(market)) {
    const o = pickOutcome({ market, pick }, match.home, match.away)
    const p = o ? match.probs?.[o] : undefined
    return typeof p === 'number' && Number.isFinite(p) && p > 0 ? { prob: p, from: match.probsSource === 'market' ? 'market' : 'model' } : null
  }
  const fromGoals = goalsProb(match.goals, market ?? '', pick)
  if (fromGoals != null) return { prob: fromGoals, from: 'market-goals' }
  for (const t of match.tips || []) {
    const tp = t.prob
    if (t.source !== 'model' || t.market !== market || typeof tp !== 'number' || !Number.isFinite(tp)) continue
    if (sameSide(t.pick, pick)) return { prob: tp, from: 'model' }
    if (oppositeSide(t.pick, pick)) return { prob: Math.round((1 - tp) * 100) / 100, from: 'model' }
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
/**
 * A BTTS or half-line totals pick as a score-matrix spec, or null.
 * @param {string} market @param {unknown} pick
 * @returns {import('./models/score-matrix.mjs').MarketSpec | null}
 */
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

/** @param {GoalModel | null | undefined} goals @param {string} market @param {unknown} pick */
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

/**
 * Every eligible leg for one match, one per distinct (market, pick).
 * @param {AccMatch} match @param {string} sportKey
 * @returns {Leg[]}
 */
export function legCandidates(match, sportKey) {
  /** @type {Map<string, { market?: string | null, pick?: unknown, backers: string[] }>} */
  const byPick = new Map()
  for (const t of match.tips || []) {
    if (!isGradable(t, match.home, match.away)) continue
    const key = `${t.market}|${t.pick}`
    const entry = byPick.get(key) || { market: t.market, pick: t.pick, backers: [] }
    const src = String(t.source)
    if (!entry.backers.includes(src)) entry.backers.push(src)
    byPick.set(key, entry)
  }
  /** @type {Leg[]} */
  const out = []
  for (const e of byPick.values()) {
    const est = estimateProb(match, e.market, e.pick)
    const expert = e.backers.some((s) => sourceKind(s) === 'expert')
    // Eligible: an estimate of at least MIN_LEG_PROB, or no estimate at all but a real
    // expert pick (its chance is then unknown, never guessed). A low estimate excludes.
    if (est ? est.prob < MIN_LEG_PROB : !expert) continue
    out.push({
      matchId: match.id,
      sport: sportKey,
      home: match.home,
      away: match.away,
      kickoff: match.kickoff || null,
      ...(match.kickoffUtc ? { kickoffUtc: match.kickoffUtc } : {}),
      link: match.link || null,
      market: e.market,
      pick: e.pick,
      group: marketGroup(e.market ?? '') ?? '',
      backers: e.backers,
      tier: legTier(e.backers),
      prob: est ? est.prob : null,
      probFrom: est ? est.from : null,
    })
  }
  return out
}

// Strength: tier first, then the estimate (legs without one after those with one), then
// how many sources back the pick. Equal-strength legs are not ordered by name: that put the
// same game (alphabetically first sport) at the top of every ticket. See `buildAccumulators`.
/** @param {Leg} a @param {Leg} b */
const strength = (a, b) => TIER[b.tier] - TIER[a.tier] || (b.prob ?? -1) - (a.prob ?? -1) || b.backers.length - a.backers.length

/** FNV-1a: a stable 32-bit hash, so ties break in an order that differs by date but never by run. */
/** @param {string} str */
function hash(str) {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * The strongest single picks (UX review O-3): the accumulators' order, one per game, and never
 * one that only the bookmaker market backs, which is a price rather than an opinion. Retired
 * placeholder tips are left out. The caller passes matches that have not started.
 * @param {Array<AccMatch & { sportKey: string }>} matches @param {number} [limit] @returns {Leg[]}
 */
export function strongestPicks(matches, limit = 5) {
  const ranked = matches
    .flatMap((m) => legCandidates({ ...m, tips: m.tips?.filter((t) => !t.retired) }, m.sportKey))
    .filter((c) => c.tier !== 'market')
    .sort((a, b) => strength(a, b) || hash(legKey(a)) - hash(legKey(b)))
  /** @type {Leg[]} */
  const out = []
  for (const c of ranked) {
    if (out.length === limit) break
    if (!out.some((l) => legKey(l) === legKey(c)) && !sameGameOnTicket(out, c)) out.push(c)
  }
  return out
}

/** Matches still to be played (settled or postponed ones cannot join a new accumulator). */
/** @param {AccMatch} m */
const open = (m) => !m.result && !m.postponed

export const TICKETS_PER_SIZE = 6

/** @param {{ sport: string, matchId: string }} c */
const legKey = (c) => `${c.sport}|${c.matchId}`

/**
 * Whether `c` is a game already on the ticket under another spelling (live 2026-12-13: "Psv v
 * Telstar" and "PSV Eindhoven v Telstar" were two legs of one ticket). On a mixed ticket over
 * several days only football rules out a rematch (no double-headers); two basketball or hockey
 * games between the same sides days apart are two games.
 */
// Football on one day also by one team the same and the other spelt another way
// (sameFixtureOnDay; live 2026-12-14: "Al Ahly Cairo v Asyut Petroleum" and "Al Ahly v Asyut
// Petrol" were two legs of four mixed tickets).
/** @param {LegRef[]} legs @param {LegRef} c */
export const sameGameOnTicket = (legs, c) => legs.some((l) => {
  if (l.sport !== c.sport) return false
  const sameDay = !l.date || !c.date || l.date === c.date
  if (c.sport === 'football' && sameDay && sameFixtureOnDay(l, c)) return true
  return (c.sport === 'football' || sameDay) && sameFixture({ home: l.home, away: l.away }, { home: c.home, away: c.away }) !== null
})
/**
 * @template X
 * @param {X[]} xs @param {(x: X) => unknown} f
 * @returns {Record<string, number>}
 */
const countBy = (xs, f) => {
  /** @type {Record<string, number>} */
  const o = {}
  for (const x of xs) { const k = String(f(x)); o[k] = (o[k] || 0) + 1 }
  return o
}

/**
 * Fill one ticket greedily from `ordered` candidates: one leg per match, no market group
 * over half the legs, no sport over `sportCap` legs. Returns the legs (possibly short).
 * @param {Leg[]} ordered @param {number} size @param {number} sportCap @param {MixBy} [mixBy]
 */
function fillTicket(ordered, size, sportCap, mixBy = 'sport') {
  const groupCap = Math.ceil(size / 2)
  const used = new Set()
  /** @type {Record<string, number>} */
  const groups = {}
  /** @type {Record<string, number>} */
  const sports = {}
  /** @type {Leg[]} */
  const legs = []
  for (const c of ordered) {
    if (legs.length === size) break
    const key = legKey(c)
    const mix = String(c[mixBy])
    if (used.has(key) || (groups[c.group] || 0) >= groupCap || (sports[mix] || 0) >= sportCap) continue
    if (sameGameOnTicket(legs, c)) continue
    used.add(key)
    groups[c.group] = (groups[c.group] || 0) + 1
    sports[mix] = (sports[mix] || 0) + 1
    legs.push(c)
  }
  return legs
}

/** @typedef {'sport' | 'date'} MixBy */

/** @param {Leg[]} a @param {Leg[]} b */
const sameMatchSet = (a, b) => a.length === b.length && a.every((l) => b.some((x) => legKey(x) === legKey(l)))
/** @param {Leg[]} a @param {Leg[]} b */
const overlap = (a, b) => a.filter((l) => b.some((x) => legKey(x) === legKey(l))).length

/**
 * @param {{ date: string, size: number, n: number, legs: Leg[], sportCapRelaxed: boolean, overlapMax: number }} input
 */
function ticketEntry({ date, size, n, legs, sportCapRelaxed, overlapMax }) {
  const estimated = legs.every((l) => typeof l.prob === 'number' && Number.isFinite(l.prob))
  const combinedProb = estimated ? legs.reduce((p, l) => p * /** @type {number} */ (l.prob), 1) : null
  return {
    id: `${date}-${size}-${n}`,
    size,
    ticket: n,
    label: n === 1 ? 'Strongest selections' : `Alternative selection ${n}`,
    status: 'built',
    legs,
    combinedProb,
    fairOdds: combinedProb ? Math.round((1 / combinedProb) * 100) / 100 : null,
    band: combinedProb != null ? riskBand(combinedProb)?.label ?? null : null,
    oneInN: combinedProb == null ? null : oneInN(combinedProb),
    markets: countBy(legs, (l) => l.group),
    sports: countBy(legs, (l) => l.sport),
    ...(legs.some((l) => l.date) ? { days: countBy(legs, (l) => l.date) } : {}),
    sportCapRelaxed,
    overlapMax,
    expertLegs: legs.filter((l) => l.tier === 'agree' || l.tier === 'expert').length,
    agreeLegs: legs.filter((l) => l.tier === 'agree').length,
    unestimatedLegs: legs.filter((l) => !(typeof l.prob === 'number' && Number.isFinite(l.prob))).length,
  }
}

/**
 * @typedef {ReturnType<typeof ticketEntry> & { ticketsBuilt?: number, reason?: string }} BuiltTicket
 * @typedef {{ id: string, size: number, ticket: number, status: 'insufficient', qualifying: number, legs: Leg[] }} InsufficientTicket
 */

/**
 * Build up to TICKETS_PER_SIZE different tickets per size, as one flat list ordered by
 * size then ticket. Every leg is a real candidate (legCandidates), one per match, with
 * no settled matches. Rules per ticket:
 *   - no market group over half the legs;
 *   - no sport over two-thirds of the legs, so tickets mix sports when at least two sports
 *     have two or more open matches (relaxed, and flagged sportCapRelaxed, only when the
 *     pool cannot fill otherwise); a sport with a single match is never forced in;
 *   - no match in more than half of a size's tickets while the pool can spare it, and
 *     equally strong legs used least today first, so sizes do not repeat the same games;
 *   - ticket k prefers matches used least by tickets 1…k−1 of its size, so tickets differ;
 *     two tickets share at most floor(size / 2) matches unless the pool runs out
 *     (overlapMax records the largest overlap), and never share the same match set.
 * A size that cannot fill a single ticket is one 'insufficient' entry; a size with fewer
 * than TICKETS_PER_SIZE tickets records ticketsBuilt and the reason on each ticket.
 */
// `now` (I-19): a game that has kicked off by then is never a leg (tickets rebuilt during the
// day must not hold games already being played or finished). Without it, only settled games
// are left out (the midnight build, and tests that fix the slate in time).
// `mixBy` (I-21): the leg field the mix cap spreads ('sport'; 'date' for tickets over several
// days, whose matches carry `day`, copied to each leg as `date`).
// `hasResultSource` (optional, (match, sportKey) => boolean): matches it rejects are never
// legs, so a published ticket can always be settled (the midnight build passes coverage's rule).
/**
 * @param {AccSlate} slate
 * @param {{ sizes?: number[], tickets?: number, now?: Date | string | number | null, mixBy?: MixBy, hasResultSource?: ((m: AccMatch, sportKey: string) => boolean) | null }} [opts]
 * @returns {Array<BuiltTicket | InsufficientTicket>}
 */
export function buildAccumulators(slate, { sizes = ACCA_SIZES, tickets = TICKETS_PER_SIZE, now = null, mixBy = 'sport', hasResultSource = null } = {}) {
  const cutoff = now ? new Date(now).getTime() : null
  /** @param {AccMatch} m */
  const notStarted = (m) => cutoff == null || !m.kickoffUtc || !(Date.parse(m.kickoffUtc) <= cutoff)
  const date = slate.slateDate || 'slate'
  /** @type {Map<Leg, number>} */
  const tie = new Map()
  /** @param {Leg} c */
  const tieOf = (c) => {
    let h = tie.get(c)
    if (h === undefined) tie.set(c, (h = hash(`${date}|${legKey(c)}|${c.market}|${c.pick}`)))
    return h
  }
  const candidates = slate.sports
    .flatMap((s) => s.matches.filter((m) => open(m) && notStarted(m) && (!hasResultSource || hasResultSource(m, s.key))).flatMap((m) => legCandidates(m, s.key).map((c) => (m.day ? { ...c, date: m.day } : c))))
    .sort((a, b) => strength(a, b) || tieOf(a) - tieOf(b))
  const matchesAvailable = new Set(candidates.map(legKey)).size
  // Sports that can take turns in the mix: at least two open matches. A sport with a single
  // match is not forced into tickets (it would sit in every one of them); it competes on
  // strength like any other leg.
  const matchesBySport = countBy([...new Map(candidates.map((c) => [legKey(c), c])).values()], (c) => c[mixBy])
  const mixable = Object.values(matchesBySport).filter((n) => n >= 2).length >= 2
  // How often each match is used today, across every size built so far.
  /** @type {Record<string, number>} */
  const dayUse = {}
  const maxPerSize = Math.ceil(tickets / 2)

  return sizes.flatMap(/** @returns {Array<BuiltTicket | InsufficientTicket>} */ (size) => {
    /** @type {BuiltTicket[]} */
    const built = []
    /** @type {string | null} */
    let reason = null
    while (built.length < tickets) {
      /** @type {Record<string, number>} */
      const usage = {}
      for (const t of built) for (const l of t.legs) usage[legKey(l)] = (usage[legKey(l)] || 0) + 1
      // Least used in this size first (so tickets differ), then the strongest, then the
      // least used today (so sizes differ), then the date-seeded tie-break.
      /** @param {Leg} a @param {Leg} b */
      const byUse = (a, b) => (usage[legKey(a)] || 0) - (usage[legKey(b)] || 0) || strength(a, b)
        || (dayUse[legKey(a)] || 0) - (dayUse[legKey(b)] || 0) || tieOf(a) - tieOf(b)
      const sorted = [...candidates].sort(byUse)
      // No match in more than half of this size's tickets, while the pool can spare it.
      const spread = sorted.filter((c) => (usage[legKey(c)] || 0) < maxPerSize)
      let ordered = new Set(spread.map(legKey)).size >= size ? spread : sorted
      // Sport cap ladder: two-thirds of the legs; failing that, all but one leg (so a
      // second sport still gets in); failing that, none.
      /** @param {Leg[]} pool */
      const fill = (pool) => {
        let relaxed = false
        /** @type {Leg[]} */
        let picked = []
        // For the "all but one" rung, the best leg of another sport goes first, so the
        // market cap cannot crowd it out.
        const counts = countBy(pool, (c) => c[mixBy])
        const major = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0]
        const other = pool.find((c) => String(c[mixBy]) !== major)
        const seeded = other ? [other, ...pool.filter((c) => c !== other)] : pool
        for (const cap of mixable ? [Math.floor((2 * size) / 3), size - 1, size] : [size]) {
          picked = fillTicket(cap === size - 1 ? seeded : pool, size, Math.max(1, cap), mixBy)
          if (picked.length === size) break
          relaxed = true
        }
        return { legs: picked, sportCapRelaxed: relaxed }
      }
      let { legs, sportCapRelaxed } = fill(ordered)
      // Enough spare matches by count can still fail the market cap (live 2026-12-14: 25 spare
      // matches gave 17 of 20 legs, so the 20-leg size stopped at 4 tickets while 30 legs made 6):
      // then the spread rule yields, as it does when too few matches are spare.
      if (legs.length < size && ordered !== sorted) {
        ordered = sorted
        ;({ legs, sportCapRelaxed } = fill(ordered))
      }
      if (legs.length < size) {
        if (!built.length) return [/** @type {InsufficientTicket} */ ({ id: `${date}-${size}-1`, size, ticket: 1, status: 'insufficient', qualifying: Math.min(legs.length, matchesAvailable), legs: [] })]
        break
      }
      // A repeat of an earlier ticket's match set: leave out that ticket's matches one at a
      // time, weakest first, until the set is new or the pool can no longer fill a ticket.
      const excluded = new Set()
      /** @type {BuiltTicket | null | undefined} */
      let dup = built.find((t) => sameMatchSet(t.legs, legs))
      while (dup) {
        // Leave out the majority sport's matches first, so the sport mix survives.
        const top = Object.entries(countBy(dup.legs, (l) => l[mixBy])).sort((a, b) => b[1] - a[1])[0][0]
        const order = [...dup.legs].reverse().sort((a, b) => Number(String(b[mixBy]) === top) - Number(String(a[mixBy]) === top))
        const next = order.map(legKey).find((k) => !excluded.has(k))
        if (!next) break
        excluded.add(next)
        ;({ legs, sportCapRelaxed } = fill(ordered.filter((c) => !excluded.has(legKey(c)))))
        dup = legs.length === size ? built.find((t) => sameMatchSet(t.legs, legs)) : null
      }
      if (legs.length < size || dup) {
        reason = `only ${matchesAvailable} qualifying matches, too few for more different accumulators`
        break
      }
      const overlapMax = Math.max(0, ...built.map((t) => overlap(t.legs, legs)))
      built.push(ticketEntry({ date, size, n: built.length + 1, legs, sportCapRelaxed, overlapMax }))
      for (const l of legs) dayUse[legKey(l)] = (dayUse[legKey(l)] || 0) + 1
    }
    if (built.length < tickets) {
      const why = reason ?? `only ${matchesAvailable} qualifying matches`
      for (const t of built) Object.assign(t, { ticketsBuilt: built.length, reason: why })
    } else for (const t of built) t.ticketsBuilt = built.length
    return built
  })
}

export { normalizeAccumulators } from './predictions.mjs'

/**
 * The leg's match: by id, else (2026-12-13) the one fixture of the leg's sport with the same
 * teams in the same order. A rebuilt slate can give a match another id ("bologna-vs-como"
 * became "como-vs-bologna" on 12 Dec), and the leg then stayed pending although its match was
 * settled. More than one candidate is ambiguous and finds none.
 * @param {LegRef} leg
 * @param {Map<string, AccMatch> | null | undefined} matchesById
 * @returns {AccMatch | undefined}
 */
export function legMatch(leg, matchesById) {
  const direct = matchesById?.get(`${leg.sport}|${leg.matchId}`)
  if (direct || !matchesById) return direct
  const prefix = `${leg.sport}|`
  const inSport = [...matchesById].filter(([k]) => k.startsWith(prefix)).map(([, m]) => m)
  // A later fetch merged the leg's match into another row and kept its id (`formerIds`; live
  // 2026-12-14: "Al Ahly v Asyut Petrol" became "Al Ahly Cairo v Asyut Petroleum", a leg of four
  // mixed tickets). By id first, then by teams.
  const merged = inSport.filter((m) => m.formerIds?.includes(leg.matchId))
  if (merged.length === 1) return merged[0]
  if (!leg.home || !leg.away) return undefined
  const hits = inSport.filter((m) => legFixture(leg, m))
  return hits.length === 1 ? hits[0] : undefined
}

/** Whether `m` is the leg's own game, in the leg's order: by teams, or one football game a day per team. */
/** @param {LegRef} leg @param {AccMatch} m */
const legFixture = (leg, m) => sameFixture(leg, m) === 'same' || (leg.sport === 'football' && sameFixtureOnDay(leg, m) === 'same')

/**
 * Grade one leg: 'won' | 'lost' | 'void' | 'pending' | 'postponed' (unsettled, its match
 * postponed) | 'no_source' (unsettled: no result source lists its match, 48 h past kick-off;
 * only with `slateDate`, the day of the slate holding the match). A leg on another day's slate (a mixed ticket, I-21) carries the grade
 * settlement gave it and is not looked for by teams on this slate, which never holds it
 * (that scan made /api/stats take 9 s, 2026-12-13); `byTeams` turns the search on for the
 * caller that grades it against its own day's slate.
 * @param {LegRef} leg
 * @param {Map<string, AccMatch> | null | undefined} matchesById
 * @param {{ byTeams?: boolean, slateDate?: string | null, now?: Date }} [opts]
 * @returns {LegGrade}
 */
export function gradeLeg(leg, matchesById, { byTeams = !leg.date, slateDate = null, now = new Date() } = {}) {
  const direct = matchesById?.get(`${leg.sport}|${leg.matchId}`)
  if (!direct && (leg.result === 'won' || leg.result === 'lost' || leg.result === 'void')) return leg.result
  const m = direct ?? (byTeams ? legMatch(leg, matchesById) : undefined)
  // A source says the match was postponed: still unsettled, shown as such (2026-12-13: nine of
  // the 12 Dec tickets held one, each leg reading "Pending" with no reason).
  if (!m || !m.result) {
    if (m?.postponed) return 'postponed'
    // No source will ever give its score (live 2026-12-15: five tickets of 10-13 Dec held a
    // Sportskeeda-only game, such as Anderlecht v Charleroi, and read "pending" for good).
    return slateDate && isNoResultSource(m, slateDate, now) ? 'no_source' : 'pending'
  }
  const i = (m.tips || []).findIndex((t) => t.market === leg.market && t.pick === leg.pick)
  if (i < 0) {
    // The tip's pick was renamed when its row merged with another source's (2026-12-14:
    // "Neftchi Baku to win" became "FK Neftchi to win"), so no tip has the leg's text: grade
    // the leg from the score, by team, as a saved slip's leg is.
    // Only for the leg's own fixture: an id reused by the reversed fixture is another game.
    const sc = /^(\d+)-(\d+)$/.exec(String(m.result.score ?? ''))
    // Graded with the leg's own team names, which its pick uses, and the score turned round when
    // the row lists them the other way (a merged row, 2026-12-14).
    if (!sc) return 'pending'
    // The other way round only for a row the leg's match was merged into: an id reused by the
    // reversed fixture is another game.
    const how = legFixture(leg, m) ? 'same'
      : m.formerIds?.includes(leg.matchId) ? (sameFixture(leg, m) ?? (leg.sport === 'football' ? sameFixtureOnDay(leg, m) : null)) : null
    if (!how) return 'pending'
    const [hg, ag] = how === 'same' ? [+sc[1], +sc[2]] : [+sc[2], +sc[1]]
    return settleTip({ market: leg.market, pick: leg.pick }, hg, ag, leg.home ?? m.home, leg.away ?? m.away)
  }
  const g = m.result.tipResults?.[i]
  if (g === 'won' || g === 'lost' || g === 'void') return g
  // A quarter line's half grade: a ticket pays whole legs, graded as before from the score.
  const sc = /^(\d+)-(\d+)$/.exec(String(m.result.score ?? ''))
  if ((g === 'half-won' || g === 'half-lost') && sc) return settleTip({ market: leg.market, pick: leg.pick }, +sc[1], +sc[2], m.home, m.away)
  return 'pending'
}

/** Grade a built accumulator against its slate's settlement ledger. */
// One id index per slate object, not one per ticket graded (66+ tickets a slate).
/** @type {WeakMap<AccSlate, Map<string, AccMatch>>} */
const SLATE_INDEX = new WeakMap()
/** @param {AccSlate} slate */
const slateIndex = (slate) => {
  let byId = SLATE_INDEX.get(slate)
  if (!byId) SLATE_INDEX.set(slate, (byId = new Map(slate.sports.flatMap((s) => s.matches.map((m) => /** @type {[string, AccMatch]} */ ([`${s.key}|${m.id}`, m]))))))
  return byId
}

/**
 * @param {{ legs: LegRef[] }} acca
 * @param {AccSlate} slate
 */
export function gradeAccumulator(acca, slate, now = new Date()) {
  const byId = slateIndex(slate)
  // A leg dated on this slate (or undated) is looked for by teams too; a leg for another day is not.
  const legResults = acca.legs.map((l) => {
    const here = !l.date || l.date === slate.slateDate
    return gradeLeg(l, byId, { byTeams: here, slateDate: here ? slate.slateDate : null, now })
  })
  /** @param {LegGrade} s */
  const n = (s) => legResults.filter((r) => r === s).length
  // `pending` includes the postponed legs and those with no result source; `postponed` and
  // `noSource` say how many of them are.
  const counts = { won: n('won'), lost: n('lost'), void: n('void'), pending: n('pending') + n('postponed') + n('no_source'), postponed: n('postponed'), noSource: n('no_source') }
  let status = 'pending'
  if (counts.lost > 0) status = 'lost'
  else if (counts.pending === 0) status = counts.won > 0 ? 'won' : 'void'
  return { status, legResults, ...counts }
}

/** Plain-language risk label for a selection count. */

/** "about 1 in 4,500" for a probability. @param {number | null | undefined} p */
export function oneIn(p) {
  if (p == null || !(p > 0)) return '—'
  const n = 1 / p
  const rounded = n < 100 ? Math.round(n) : Number(n.toPrecision(2))
  return `about 1 in ${rounded.toLocaleString('en-GB')}`
}

/**
 * Whether any match on these slates carries a fitted model's output. None is published until
 * a model is validated, and then "expert and model agree: 0 of 6" reads as six disagreements
 * though there was no model to agree with (2026-12-14).
 */
/** @param {Array<{ sports?: Array<{ matches?: object[] }> } | null | undefined> | null | undefined} slates */
export const hasModelOn = (slates) => (slates ?? []).some((sl) => sl?.sports?.some((sp) => sp.matches?.some((m) => 'modelVersion' in m && Boolean(m.modelVersion))))
