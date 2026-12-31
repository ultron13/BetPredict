// Sample days for running the whole app on one machine (npm run demo, iteration 186): invented
// teams with invented prices, picks and scores, built by the same code as real days. Everything
// but the kick-offs follows from the date alone, so a later run gives a day's games the same
// scores. Nothing here is a real match, and nothing here reads another site.
import { scoreMatrix, marketProb } from '../../shared/models/score-matrix.mjs'
import { addDays, zonedToUtc } from '../../shared/dates.mjs'
import { seasonRates } from '../../shared/match-combos.mjs'
import { normName } from '../../shared/predictions.mjs'
import { stampClosing } from '../../shared/closing.mjs'
import { teamForm, headToHead, goalTrends, pastResults } from './match-stats.mjs'
import { eventToEntry } from './odds-api.mjs'
import { buildSlate, addOddsEntry } from './slate.mjs'

/** Ten teams each; a round pairs each with one other, so a pairing returns after nine days. */
export const DEMO_LEAGUES = {
  'Sample League North': ['Alderwick', 'Brackenford', 'Cindermoor', 'Dunmarsh', 'Eskerby', 'Fallowmere', 'Grimsdale', 'Harrowgill', 'Inverleck', 'Junipervale'],
  'Sample League South': ['Kestrelton', 'Larkhaven', 'Mossbridge', 'Netherquay', 'Oakenshaw', 'Pemberwick', 'Quillsea', 'Ravenport', 'Saltmarsh', 'Thistledown'],
  'Sample League East': ['Umberfield', 'Veldmoor', 'Westerholt', 'Yarrowdene', 'Zephyrton', 'Ashcombe Vale', 'Birchmere', 'Copperhill', 'Drakesmouth', 'Elmsworth'],
}
export const DEMO_BASKETBALL = ['Marble Bay', 'Copper Creek', 'Silver Pines', 'Granite Falls', 'Amber Ridge', 'Cobalt Harbor', 'Scarlet Mesa', 'Ivory Point', 'Juniper Flats', 'Onyx Valley']
const TIMES = ['13:00', '15:00', '16:00', '17:30', '19:00', '20:00', '21:00']

/**
 * A repeatable stream of numbers in [0, 1) for a text (FNV-1a into mulberry32).
 * @param {string} text @returns {() => number}
 */
export function seeded(text) {
  let h = 2166136261
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The day's pairings of ten teams (circle method); home and away swap from one cycle to the next.
 * @param {string[]} teams @param {string} date @returns {Array<[string, string]>}
 */
export function pairings(teams, date) {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)
  const n = teams.length - 1
  const at = (/** @type {number} */ i) => teams[1 + ((i + day) % n)]
  const swap = Math.floor(day / n) % 2 === 1
  return Array.from({ length: teams.length / 2 }, (_, i) => {
    const pair = /** @type {[string, string]} */ (i === 0 ? [teams[0], at(0)] : [at(i), at(n - i)])
    return swap ? /** @type {[string, string]} */ ([pair[1], pair[0]]) : pair
  })
}

/** How a team attacks and defends, the same every day. @param {string} team */
const strength = (team) => { const r = seeded(`team ${team}`); return { attack: 0.65 + r() * 0.8, defence: 0.7 + r() * 0.65 } }
/** @param {string} home @param {string} away */
const goalRates = (home, away) => ({ lambda: 1.5 * strength(home).attack * strength(away).defence, mu: 1.15 * strength(away).attack * strength(home).defence })

/** Goals drawn from a mean. @param {() => number} rand @param {number} mean */
function poisson(rand, mean) {
  let k = 0
  for (let p = rand(); p > Math.exp(-mean); p *= rand()) k++
  return k
}

/** @param {string} home @param {string} away */
const homeWin = (home, away) => 0.55 + (seeded(`team ${home}`)() - seeded(`team ${away}`)()) * 0.5

/**
 * The final score of a sample game.
 * @param {string} date @param {string} sport @param {string} home @param {string} away
 */
export function demoScore(date, sport, home, away) {
  const rand = seeded(`score ${date} ${home} ${away}`)
  if (sport === 'football') {
    const { lambda, mu } = goalRates(home, away)
    return { hg: poisson(rand, lambda), ag: poisson(rand, mu) }
  }
  const low = 88 + Math.floor(rand() * 25)
  const high = low + 1 + Math.floor(rand() * 18)
  return rand() < homeWin(home, away) ? { hg: high, ag: low } : { hg: low, ag: high }
}

/**
 * Three made-up bookmakers' prices for the outcomes, in The Odds API's shape.
 * @param {() => number} rand @param {string} at @param {Array<{ key: string, outcomes: Array<{ name: string, prob: number, point?: number }> }>} markets
 */
function books(rand, at, markets) {
  return ['A', 'B', 'C'].map((letter) => ({
    key: `sample_${letter.toLowerCase()}`, title: `Sample Book ${letter}`, last_update: at,
    markets: markets.map((m) => ({
      key: m.key,
      outcomes: m.outcomes.map(({ name, prob, point }) => ({
        name, price: Math.max(1.02, Math.round((1 / (prob * (1.03 + rand() * 0.04))) * 100) / 100), ...(point === undefined ? {} : { point }),
      })),
    })),
  }))
}

/** One of the options, by its chance. @template T @param {() => number} rand @param {Array<[T, number]>} options @returns {T} */
function draw(rand, options) {
  let x = rand() * options.reduce((s, [, p]) => s + p, 0)
  for (const [value, p] of options) if ((x -= p) < 0) return value
  return options[0][0]
}

/**
 * A season's 16 earlier rounds of a league, the last four days before `date`, in football-data.org's shape.
 * @param {string[]} teams @param {string} date @returns {import('./match-stats.mjs').FdMatch[]}
 */
function seasonResults(teams, date) {
  const team = (/** @type {string} */ name) => ({ id: teams.indexOf(name), name })
  return Array.from({ length: 16 }, (_, i) => addDays('2026-08-01', i)).flatMap((round, i) =>
    pairings(teams, round).map(([home, away]) => {
      const { hg, ag } = demoScore(round, 'football', home, away)
      return { utcDate: `${addDays(date, (i - 16) * 4)}T15:00:00Z`, homeTeam: team(home), awayTeam: team(away), score: { fullTime: { home: hg, away: ag } } }
    }))
}

/**
 * The sample slate of `date`, as a fetch at `now` would build it. A game is never given a kick-off
 * within half an hour of `now` or before it: today's start later instead (the last at 23:55).
 * @param {string} date @param {{ now: Date, tz: string }} opts
 */
export function demoSlate(date, { now, tz }) {
  const at = now.toISOString()
  const earlier = new Date(now.getTime() - 6 * 3_600_000).toISOString()
  const last = Date.parse(String(zonedToUtc(date, '23:55', tz)))
  const rand = seeded(`day ${date}`)
  const kickoff = (/** @type {number} */ i) => {
    const usual = Date.parse(String(zonedToUtc(date, TIMES[i % TIMES.length], tz)))
    const earliest = Math.ceil((now.getTime() + 30 * 60_000) / 300_000) * 300_000
    return new Date(Math.min(last, usual >= earliest ? usual : earliest + (i % 6) * 20 * 60_000)).toISOString()
  }
  /** @type {Map<string, import('./slate.mjs').Extra>} */
  const football = new Map()
  /** @type {Map<string, import('./slate.mjs').Extra>} */
  const basketball = new Map()
  /** @type {Map<string, object>} */
  const stats = new Map()
  let n = 0
  for (const [league, teams] of Object.entries(DEMO_LEAGUES)) {
    const season = seasonResults(teams, date)
    for (const [home, away] of pairings(teams, date)) {
      const { lambda, mu } = goalRates(home, away)
      const m = scoreMatrix(lambda, mu, 0)
      const p = { home: marketProb(m, { market: '1x2', pick: 'home' }), draw: marketProb(m, { market: '1x2', pick: 'draw' }), away: marketProb(m, { market: '1x2', pick: 'away' }), over: marketProb(m, { market: 'totals', pick: 'over', line: 2.5 }), btts: marketProb(m, { market: 'btts', pick: 'yes' }) }
      const kickoffUtc = kickoff(n++)
      const entry = eventToEntry({
        home_team: home, away_team: away, commence_time: kickoffUtc,
        bookmakers: books(rand, at, [
          { key: 'h2h', outcomes: [{ name: home, prob: p.home }, { name: 'Draw', prob: p.draw }, { name: away, prob: p.away }] },
          { key: 'totals', outcomes: [{ name: 'Over', prob: p.over, point: 2.5 }, { name: 'Under', prob: 1 - p.over, point: 2.5 }] },
        ]),
      }, { now })
      if (!entry) continue
      /** @type {import('./slate.mjs').SlTip[]} */
      const tips = [...entry.tips]
      /** @type {Array<[string, number]>} */
      const results = [[`${home} to win`, p.home ** 2], ['Draw', p.draw ** 2], [`${away} to win`, p.away ** 2]]
      const pick = (/** @type {string} */ source, /** @type {string} */ market, /** @type {string} */ text) => ({ source, market, pick: text, odds: null, oddsKind: null, confidence: null })
      if (rand() < 0.75) tips.push(pick('sa', 'Match Result', draw(rand, results)))
      if (rand() < 0.6) {
        tips.push(pick('sk', 'Match Result', draw(rand, results)))
        tips.push(rand() < 0.5
          ? pick('sk', 'Total Goals', draw(rand, [['Over 2.5', p.over ** 2], ['Under 2.5', (1 - p.over) ** 2]]))
          : pick('sk', 'Both Teams To Score', draw(rand, [['Yes', p.btts ** 2], ['No', (1 - p.btts) ** 2]])))
      }
      addOddsEntry(football, { ...entry, tips, league, kickoffUtc })
      const [h, a] = [teams.indexOf(home), teams.indexOf(away)]
      const side = (/** @type {number} */ id, /** @type {'H' | 'A'} */ venue) => ({ team: teams[id], table: null, form: teamForm(season, id, kickoffUtc), trends: goalTrends(season, id, venue, kickoffUtc) })
      stats.set(`${home}|${away}`, {
        provider: 'Sample data', retrievedAt: at, competition: { code: 'SMP', name: league }, home: side(h, 'H'), away: side(a, 'A'),
        rates: seasonRates(pastResults(season, kickoffUtc), h, a), h2h: headToHead(season, h, a, kickoffUtc),
      })
    }
  }
  for (const [home, away] of pairings(DEMO_BASKETBALL, date)) {
    const p = homeWin(home, away)
    const kickoffUtc = kickoff(n++)
    const entry = eventToEntry({ home_team: home, away_team: away, commence_time: kickoffUtc, bookmakers: books(rand, at, [{ key: 'h2h', outcomes: [{ name: home, prob: p }, { name: away, prob: 1 - p }] }]) }, { now })
    if (entry) addOddsEntry(basketball, { ...entry, league: 'Sample Basketball League', kickoffUtc })
  }
  const ok = (/** @type {number} */ count) => ({ status: 'ok', count, at, note: 'Sample data' })
  const slate = buildSlate({
    dateISO: date, fixturesBySport: {}, extras: { football, basketball }, startedAt: at, now,
    providers: { oddsapi: ok(n), sa: ok(football.size), sk: ok(football.size) },
  })
  // As if the prices had been read once before, six hours earlier, a little different.
  const early = seeded(`early ${date}`)
  for (const market of slate.sports.flatMap((s) => s.matches).map((m) => m.forecasts?.market)) {
    if (!market) continue
    const probs = market.probs.map((p) => p * (0.94 + early() * 0.12))
    const sum = probs.reduce((a, b) => a + b, 0)
    Object.assign(market, { probs: probs.map((p) => p / sum), createdAt: earlier, snapshotAt: earlier })
  }
  for (const m of slate.sports.find((s) => s.key === 'football')?.matches ?? []) {
    const s = stats.get(`${m.home}|${m.away}`)
    if (s) m.stats = s
  }
  stampClosing(slate)
  return slate
}

/** Every sample team, normalised as results are matched. */
export const demoTeams = () => [...Object.values(DEMO_LEAGUES).flat(), ...DEMO_BASKETBALL].map(normName)
