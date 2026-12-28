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
import { selectionKey, slipGroup } from './slip.mjs'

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
/** Tickets of one size without using a match twice. */
export const COMBO_TICKETS = 5
/** Tickets a day at least, when enough matches can be paired (owner, 2026-12-28): four matches are. */
export const MIN_TICKETS = 8

/**
 * @typedef {{ home: number, away: number, hg: number, ag: number }} PastResult team ids and the 90-minute score
 * @typedef {{ games: number, scored: number, conceded: number }} SideRecord goals in total
 * @typedef {{ lambda: number, mu: number, avgHome: number, avgAway: number, home: SideRecord, away: SideRecord }} SeasonRates `lambda`, `mu`: goals to expect, home and away; `avgHome`, `avgAway`: in the competition's average match
 * @typedef {import('./models/score-matrix.mjs').MarketSpec} MarketSpec
 * @typedef {{ market: string, pick: string, prob: number }} ComboPick
 * @typedef {{ matchId: string, sport: 'football', home: string, away: string, kickoff: string | null, kickoffUtc?: string }} ComboMatch
 * @typedef {ComboMatch & { prob: number, goals?: { lambda: number, mu: number, rho: number }, competition: string | null, records: { home: SideRecord, away: SideRecord } }} ComboPart
 * @typedef {{ id: string, status: 'built', size: number, ticket: number, legs: Array<ComboMatch & ComboPick>, parts: ComboPart[],
 *   combinedProb: number, fairOdds: number }} ComboTicket `size`: its matches
 * @typedef {{ builtAt: string, tickets: ComboTicket[] }} Combos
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

/** Is a match in more than one of these tickets? They can then lose together. @param {ComboTicket[]} tickets */
export function repeatsMatch(tickets) {
  const ids = tickets.flatMap((t) => t.parts.map((p) => p.matchId))
  return new Set(ids).size < ids.length
}

/** Every way to take `size` of the positions 0 to n - 1, in order. @param {number} n @param {number} size @returns {number[][]} */
const choices = (n, size) => (size === 0 ? [[]] : choices(n, size - 1).flatMap((c) => Array.from({ length: n }, (_, i) => i).filter((i) => i > (c.at(-1) ?? -1)).map((i) => [...c, i])))

/**
 * Which of `n` matches, likeliest first, go into each ticket. First tickets that use no match twice
 * in their size. A quiet day has too few for MIN_TICKETS that way, so matches are then paired anew:
 * for the size with fewer tickets, the matches used least so far, then the likeliest.
 * @param {number} n @returns {Map<number, number[][]>} by size
 */
function pairings(n) {
  const bySize = new Map(COMBO_MATCHES.map((size) => [size, Array.from({ length: Math.min(COMBO_TICKETS, Math.floor(n / size)) }, (_, i) => Array.from({ length: size }, (_x, k) => i * size + k))]))
  const count = () => [...bySize.values()].reduce((s, t) => s + t.length, 0)
  if (count() >= MIN_TICKETS) return bySize
  const left = new Map(COMBO_MATCHES.map((size) => [size, choices(n, size).filter((c) => !bySize.get(size)?.some((t) => t.join() === c.join()))]))
  while (count() < MIN_TICKETS) {
    const size = COMBO_MATCHES.filter((s) => left.get(s)?.length).sort((a, b) => (bySize.get(a)?.length ?? 0) - (bySize.get(b)?.length ?? 0))[0]
    if (size === undefined) break
    const tickets = bySize.get(size) ?? []
    const uses = (/** @type {number} */ i) => tickets.filter((t) => t.includes(i)).length
    // The matches' own order is by chance, so a lower sum of positions is a likelier ticket.
    const rank = (/** @type {number[]} */ c) => [Math.max(...c.map(uses)), c.reduce((s, i) => s + uses(i), 0), c.reduce((s, i) => s + i, 0)]
    const [next] = (left.get(size) ?? []).map((c) => ({ c, r: rank(c) })).sort((a, b) => a.r.reduce((d, x, k) => d || x - (b.r[k] ?? 0), 0))
    if (!next) break
    tickets.push(next.c)
    left.set(size, (left.get(size) ?? []).filter((c) => c !== next.c))
  }
  return bySize
}

/**
 * The day's combo tickets, matches in order of their combo's chance (see `pairings`). Empty with
 * fewer than two matches to choose from.
 * @param {{ slateDate: string, sports?: Array<{ key: string, matches: Array<{ id: string, home: string, away: string, kickoff?: string | null,
 *   kickoffUtc?: string | null, result?: unknown, postponed?: unknown, stats?: unknown }> }> }} slate
 * @param {{ now: Date }} opts @returns {ComboTicket[]}
 */
export function buildCombos(slate, { now }) {
  const found = (slate.sports ?? []).filter((s) => s.key === 'football').flatMap((s) => s.matches).flatMap((m) => {
    const stats = /** @type {{ rates?: SeasonRates | null, competition?: { name?: string } } | null | undefined} */ (m.stats)
    // A stated start only: without one, the match may be under way.
    if (!stats?.rates || m.result || m.postponed || !m.kickoffUtc || !(Date.parse(m.kickoffUtc) > now.getTime())) return []
    const combo = bestCombo(m.home, m.away, stats.rates)
    if (!combo) return []
    /** @type {ComboMatch} */
    const match = { matchId: m.id, sport: 'football', home: m.home, away: m.away, kickoff: m.kickoff ?? null, kickoffUtc: m.kickoffUtc }
    return [{ part: { ...match, prob: combo.prob, goals: { lambda: stats.rates.lambda, mu: stats.rates.mu, rho: 0 }, competition: stats.competition?.name ?? null, records: { home: stats.rates.home, away: stats.rates.away } }, legs: combo.picks.map((p) => ({ ...match, ...p })) }]
  }).sort((a, b) => b.part.prob - a.part.prob || a.part.matchId.localeCompare(b.part.matchId))
  return [...pairings(found.length)].flatMap(([size, tickets]) => tickets.map((positions, i) => {
    const chosen = found.filter((_, k) => positions.includes(k))
    const combinedProb = chosen.reduce((p, c) => p * c.part.prob, 1)
    return {
      id: `${slate.slateDate}-combo${size}-${i + 1}`, status: /** @type {const} */ ('built'), size, ticket: i + 1,
      legs: chosen.flatMap((c) => c.legs), parts: chosen.map((c) => c.part),
      combinedProb, fairOdds: Math.round(100 / combinedProb) / 100,
    }
  }))
}
