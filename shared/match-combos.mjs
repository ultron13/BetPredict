// Same-match combos (iteration 157; owner, 2026-12-27: tickets like a bookmaker's "Build a Bet", from
// the statistics of previous matches). Each football match gets three selections, and two or three
// matches make a ticket.
//
// The chances come from this season's results in the match's own competition: how much each side has
// scored and conceded against the average, drawn towards the average while games are few, gives the
// goals to expect, and those the chance of every score. The three selections share those goals, so
// their chance is added up over the scores where all three win, never multiplied.
//
// Only selections a final score settles: no source BetPredict may use lists cards, corners or when
// a goal was scored ("2 up"), so such a selection could be neither estimated nor graded.
import { scoreMatrix, jointProb } from './models/score-matrix.mjs'
import { selectionKey } from './slip.mjs'
import { slipGroup } from './selections.mjs'

/** Games each side must have played this season before its results say much. */
export const MIN_GAMES = 6
/** Average games mixed into each side's record (walk-forward test, Premier League 2023-2026). */
export const PRIOR_GAMES = 14
/** Every selection is likelier than not, and each must make the combo harder, or it adds nothing. */
const MIN_PROB = 0.5
const MUST_ADD = 1.05
/** Three selections less likely than this together are left out. */
export const MIN_COMBO = 0.35
export const COMBO_MATCHES = [2, 3]
/** Tickets a day when there are matches enough: a match is in one ticket only (owner, 2026-12-28), so 16. */
export const DAY_TICKETS = 8

/**
 * @typedef {{ home: number, away: number, hg: number, ag: number }} PastResult team ids and the 90-minute score
 * @typedef {{ games: number, scored: number, conceded: number }} SideRecord goals in total
 * @typedef {{ lambda: number, mu: number, avgHome: number, avgAway: number, home: SideRecord, away: SideRecord }} SeasonRates `lambda`, `mu`: goals to expect, home and away; `avgHome`, `avgAway`: in the competition's average match
 * @typedef {import('./models/score-matrix.mjs').MarketSpec} MarketSpec
 * @typedef {{ market: string, pick: string, prob: number }} ComboPick
 * @typedef {{ matchId: string, sport: 'football', home: string, away: string, kickoff: string | null, kickoffUtc?: string }} ComboMatch
 * @typedef {ComboMatch & { prob: number, goals?: { lambda: number, mu: number, rho: number }, competition: string | null, records: { home: SideRecord, away: SideRecord } }} ComboPart
 * @typedef {{ id: string, status: 'built', size: number, ticket: number, legs: Array<ComboMatch & ComboPick>, parts: ComboPart[],
 *   combinedProb: number, fairOdds: number, addedAt?: string }} ComboTicket `size`: its matches; `addedAt`: when it was added to those posted
 * @typedef {{ builtAt: string, tickets: ComboTicket[], last?: Record<string, number> }} Combos `last`: the highest ticket number given per size, once a ticket was lost
 * @typedef {{ slateDate: string, sports?: Array<{ key: string, matches: Array<{ id: string, formerIds?: string[], home: string, away: string, kickoff?: string | null,
 *   kickoffUtc?: string | null, result?: unknown, postponed?: unknown, stats?: unknown }> }> }} ComboSlate
 */

/**
 * The goals to expect in home v away from earlier results of the competition; null while either
 * side has played too few games.
 * @param {PastResult[]} results @param {number} home @param {number} away @returns {SeasonRates | null}
 */
export function seasonRates(results, home, away) {
  const n = results.length
  const avgHome = results.reduce((s, r) => s + r.hg, 0) / n
  const avgAway = results.reduce((s, r) => s + r.ag, 0) / n
  if (!(avgHome > 0) || !(avgAway > 0)) return null
  const side = (/** @type {number} */ id) => {
    const record = { games: 0, scored: 0, conceded: 0 }
    let expScored = PRIOR_GAMES
    let expConceded = PRIOR_GAMES
    for (const r of results) {
      if (r.home !== id && r.away !== id) continue
      const atHome = r.home === id
      record.games++
      record.scored += atHome ? r.hg : r.ag
      record.conceded += atHome ? r.ag : r.hg
      expScored += atHome ? avgHome : avgAway
      expConceded += atHome ? avgAway : avgHome
    }
    return { record, attack: (record.scored + PRIOR_GAMES) / expScored, defence: (record.conceded + PRIOR_GAMES) / expConceded }
  }
  const h = side(home)
  const a = side(away)
  if (Math.min(h.record.games, a.record.games) < MIN_GAMES) return null
  const r3 = (/** @type {number} */ x) => Math.round(x * 1000) / 1000
  return { avgHome: r3(avgHome), avgAway: r3(avgAway), lambda: r3(avgHome * h.attack * a.defence), mu: r3(avgAway * a.attack * h.defence), home: h.record, away: a.record }
}

/**
 * A combo's selections for the bet tracker. They carry no price: their fair odds cannot be
 * multiplied (three linked selections), and the bookmaker gives one price for the whole ticket.
 * The goals behind the estimate go along, so the bet shows the same joint chance.
 * @param {ComboTicket} ticket @param {string} date its slate's
 */
export function comboSlipLegs(ticket, date) {
  return ticket.legs.map((l) => {
    const goals = ticket.parts.find((p) => p.matchId === l.matchId)?.goals
    const leg = { ...l, date, group: slipGroup(l.market), backers: [], tier: 'derived', probFrom: 'season', odds: null, oddsKind: null, ...(goals ? { goals } : {}) }
    return { ...leg, key: selectionKey(leg) }
  })
}

/** @typedef {{ spec: MarketSpec, market: string, pick: string }} Option */
/** @param {string} home @param {string} away @returns {{ result: Option[], goals: Option[] }} */
export function comboMenu(home, away) {
  const total = (/** @type {'over' | 'under'} */ side, /** @type {number} */ line) => ({ spec: { market: 'totals', pick: side, line }, market: 'Total Goals', pick: `${side === 'over' ? 'Over' : 'Under'} ${line}` })
  return {
    result: [
      { spec: { market: '1x2', pick: 'home' }, market: 'Match Result', pick: `${home} to win` },
      { spec: { market: '1x2', pick: 'away' }, market: 'Match Result', pick: `${away} to win` },
      { spec: { market: 'dc', pick: '1X' }, market: 'Double Chance', pick: `${home} or draw` },
      { spec: { market: 'dc', pick: 'X2' }, market: 'Double Chance', pick: `${away} or draw` },
    ],
    goals: [
      total('over', 1.5), total('over', 2.5), total('under', 2.5), total('under', 3.5), total('under', 4.5),
      { spec: { market: 'btts', pick: 'yes' }, market: 'Both Teams To Score', pick: 'Yes' },
      { spec: { market: 'btts', pick: 'no' }, market: 'Both Teams To Score', pick: 'No' },
    ],
  }
}

/**
 * Three selections for a match, a result and two on goals, with the chance that all win: of those
 * likely enough, the three these teams' results raise most above the competition's average match.
 * (The likeliest three were "or draw, over 1.5, under 4.5" for 97 % of matches, whoever played.)
 * @param {string} home @param {string} away @param {Pick<SeasonRates, 'lambda' | 'mu' | 'avgHome' | 'avgAway'>} rates
 * @returns {{ prob: number, picks: ComboPick[], specs: MarketSpec[] } | null}
 */
export function bestCombo(home, away, rates) {
  const matrix = scoreMatrix(rates.lambda, rates.mu, 0)
  const average = scoreMatrix(rates.avgHome, rates.avgAway, 0)
  const { result, goals } = comboMenu(home, away)
  const likely = (/** @type {Option[]} */ list) => list.map((o) => ({ ...o, prob: jointProb(matrix, [o.spec]) })).filter((o) => o.prob >= MIN_PROB)
  const g = likely(goals)
  let best = null
  let bestLift = 0
  for (const r of likely(result)) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const picks = [r, g[i], g[j]]
        const specs = picks.map((p) => p.spec)
        const prob = jointProb(matrix, specs)
        const lift = prob / jointProb(average, specs)
        if (prob < MIN_COMBO || lift <= bestLift) continue
        if (specs.some((_, k) => jointProb(matrix, specs.filter((_s, x) => x !== k)) < prob * MUST_ADD)) continue
        bestLift = lift
        best = { prob, picks: picks.map(({ market, pick, prob: p }) => ({ market, pick, prob: p })), specs }
      }
    }
  }
  return best
}

/**
 * The sizes of the tickets `n` matches make, each match in one ticket only: pairs first, for as many
 * tickets as can be; from 17 matches the spare ones make some of the eight threes; from 22 there are
 * up to five of each size.
 * @param {number} n @returns {number[]}
 */
function ticketSizes(n) {
  const threes = n >= 25 ? 5 : Math.min(4, Math.max(0, n - 2 * DAY_TICKETS))
  const twos = n >= 22 ? 5 : Math.min(DAY_TICKETS - threes, Math.floor(n / 2))
  return [...Array(twos).fill(2), ...Array(threes).fill(3)]
}

/**
 * The day's combo tickets, matches in order of their combo's chance, none in two tickets. Empty with
 * fewer than two matches to choose from.
 * @param {ComboSlate} slate
 * @param {{ now: Date, beside?: { taken: Set<string>, room: number } | null, last?: Record<string, number> }} opts `beside`: tickets that
 *   stand have `taken` these matches and leave `room` for this many more, pairs; `last`: the highest number given per size
 * @returns {ComboTicket[]} the new ones
 */
export function buildCombos(slate, { now, beside = null, last = {} }) {
  const found = (slate.sports ?? []).filter((s) => s.key === 'football').flatMap((s) => s.matches).flatMap((m) => {
    const stats = /** @type {{ rates?: SeasonRates | null, competition?: { name?: string } } | null | undefined} */ (m.stats)
    // A stated start only: without one, the match may be under way.
    if (beside?.taken.has(m.id)) return []
    if (!stats?.rates || m.result || m.postponed || !m.kickoffUtc || !(Date.parse(m.kickoffUtc) > now.getTime())) return []
    const combo = bestCombo(m.home, m.away, stats.rates)
    if (!combo) return []
    /** @type {ComboMatch} */
    const match = { matchId: m.id, sport: 'football', home: m.home, away: m.away, kickoff: m.kickoff ?? null, kickoffUtc: m.kickoffUtc }
    return [{ part: { ...match, prob: combo.prob, goals: { lambda: stats.rates.lambda, mu: stats.rates.mu, rho: 0 }, competition: stats.competition?.name ?? null, records: { home: stats.rates.home, away: stats.rates.away } }, legs: combo.picks.map((p) => ({ ...match, ...p })) }]
  }).sort((a, b) => b.part.prob - a.part.prob || a.part.matchId.localeCompare(b.part.matchId))
  const sizes = beside ? Array(Math.min(beside.room, Math.floor(found.length / 2))).fill(2) : ticketSizes(found.length)
  const given = { ...last }
  return sizes.map((/** @type {number} */ size) => {
    const chosen = found.splice(0, size)
    const ticket = given[size] = (given[size] ?? 0) + 1
    const combinedProb = chosen.reduce((p, c) => p * c.part.prob, 1)
    return {
      id: `${slate.slateDate}-combo${size}-${ticket}`, status: /** @type {const} */ ('built'), size, ticket,
      legs: chosen.flatMap((c) => c.legs), parts: chosen.map((c) => c.part),
      combinedProb, fairOdds: Math.round(100 / combinedProb) / 100,
    }
  })
}

/**
 * The posted combos on a later run of their day (iteration 176). A ticket goes when a match of it is
 * no longer on the slate; the others stay as posted, also one with a postponed match, which can be
 * played later. When fewer than DAY_TICKETS are left that can be decided on the day, pairs are added
 * from matches still to start that are in no ticket. A number is never given twice, so a shared link
 * cannot open another ticket. The same object when nothing changes.
 * @param {Combos} combos @param {ComboSlate} slate @param {{ now: Date }} opts @returns {Combos}
 */
export function refillCombos(combos, slate, { now }) {
  const byId = new Map((slate.sports ?? []).filter((s) => s.key === 'football').flatMap((s) => s.matches).flatMap((m) => [m.id, ...(m.formerIds ?? [])].map((id) => [id, m])))
  const matchesOf = (/** @type {ComboTicket} */ t) => t.parts.map((p) => byId.get(p.matchId))
  const stand = combos.tickets.filter((t) => { const ms = matchesOf(t); return ms.every(Boolean) && new Set(ms).size === ms.length })
  const whole = stand.filter((t) => !matchesOf(t).some((m) => m?.postponed))
  const lost = stand.length < combos.tickets.length
  if (!lost && !combos.last && whole.length === stand.length) return combos
  const last = Object.fromEntries(COMBO_MATCHES.map((size) => [size, Math.max(combos.last?.[size] ?? 0, ...combos.tickets.filter((t) => t.size === size).map((t) => t.ticket))]))
  const taken = new Set(stand.flatMap((t) => matchesOf(t).map((m) => m?.id ?? '')))
  const added = buildCombos(slate, { now, last, beside: { taken, room: Math.max(0, DAY_TICKETS - whole.length) } })
  if (!lost && !added.length) return combos
  const tickets = [...stand, ...added.map((t) => ({ ...t, addedAt: now.toISOString() }))].sort((a, b) => a.size - b.size || a.ticket - b.ticket)
  return { ...combos, tickets, last }
}
