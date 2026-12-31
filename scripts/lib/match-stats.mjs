// Match statistics from football-data.org v4 (backlog B12): league table, recent form,
// goals for and against, and this season's meetings. Only documented endpoints are used
// (docs.football-data.org, read 2026-12-05):
//   GET /v4/matches?dateFrom=D&dateTo=D+4                   the slate date and the 3 days after
//                                                           (dateTo is exclusive), all covered competitions
//   GET /v4/competitions/{code}/standings                   league table (404 for cups)
//   GET /v4/competitions/{code}/matches                     this season's matches; the finished
//                                                           ones are kept here (?status=FINISHED
//                                                           returned 104 of 228 ELC results, 2026-12-07)
// Form and head-to-head are computed from those results, so both are "this season, this
// competition" and are labelled so. Nothing is estimated: a field the data cannot fill is
// `null` and the UI says "Not available". Without FOOTBALL_DATA_API_KEY nothing is requested.
//
// Free plan: 10 requests a minute, 12 competitions. The client paces itself on the
// X-RequestsAvailable / X-RequestCounter-Reset headers, caches every response, and stops at
// a request budget, keeping what it has.
import { sameTeam, kickoffsAgree, kickoffDate, PREVIEW_DAYS } from '../../shared/identity.mjs'
import { addDays } from '../../shared/dates.mjs'
import { seasonRates } from '../../shared/match-combos.mjs'

/**
 * The parts of football-data.org's v4 answers this module reads.
 * @typedef {{ id: number, name: string, shortName?: string | null }} FdTeam
 * @typedef {{ home: number | null, away: number | null }} FdGoals
 * @typedef {{ id?: number, utcDate: string, status?: string, homeTeam: FdTeam, awayTeam: FdTeam,
 *   score?: { duration?: string | null, fullTime?: FdGoals | null, regularTime?: FdGoals | null },
 *   competition?: { code: string, name?: string } }} FdMatch
 * @typedef {{ position: number, playedGames: number, won: number, draw: number, lost: number, points: number,
 *   goalsFor: number, goalsAgainst: number, goalDifference: number, team?: { id: number } }} FdTableRow
 * @typedef {{ standings?: Array<{ type: string, group?: string | null, table?: FdTableRow[] }> }} FdStandings
 * @typedef {{ matches?: FdMatch[] } & FdStandings} FdBody one answer: a match list or a table
 * @typedef {{ get(k: string): Promise<unknown>, set(k: string, v: unknown, ttlSec: number): Promise<unknown> }} StatsCache
 * @typedef {(url: string, init: { headers: Record<string, string>, signal: AbortSignal }) => Promise<{
 *   ok: boolean, status: number, headers?: { get?(name: string): string | null }, json(): Promise<unknown> }>} StatsFetch
 * @typedef {{ home?: string | null, away?: string | null, kickoffUtc?: string | null, kickoff?: string | null,
 *   hasExpert?: unknown, stats?: unknown, [k: string]: unknown }} StatsSlateMatch
 * @typedef {ReturnType<typeof createStatsClient>} StatsClient
 */

const message = (/** @type {unknown} */ e) => (e instanceof Error ? e.message : String(e))

/**
 * The day list asked for: the slate date and PREVIEW_DAYS after it, since previews are
 * published days ahead (I-05). football-data.org's dateTo is exclusive (checked 2026-12-07).
 */
export const fdSeasonPath = (/** @type {string | undefined} */ code) => `/competitions/${code}/matches`
export const fdWindowPath = (/** @type {string} */ dateISO) => `/matches?dateFrom=${dateISO}&dateTo=${addDays(dateISO, PREVIEW_DAYS + 1)}`

export const FD_BASE = 'https://api.football-data.org/v4'
export const FD_PROVIDER = 'football-data.org'
export const FORM_LENGTH = 5
export const H2H_LENGTH = 5
const TTL = { day: 3600, standings: 6 * 3600, results: 6 * 3600 }

export class StatsError extends Error {
  /** @param {string} message @param {number | null} [status] */
  constructor(message, status = null) {
    super(message)
    /** HTTP status of the failed answer; null for network, budget and parse failures. */
    this.status = status
  }
}

/**
 * A Map-backed cache with the db cache's interface (used when the database is down).
 * @returns {StatsCache}
 */
export function memoryCache() {
  /** @type {Map<string, { v: unknown, until: number }>} */
  const m = new Map()
  return {
    get: async (k) => { const e = m.get(k); return e && e.until > Date.now() ? e.v : null },
    set: async (k, v, ttlSec) => { m.set(k, { v, until: Date.now() + ttlSec * 1000 }) },
  }
}

/**
 * Keyed, cached, paced GET client. `maxRequests` bounds the network calls of one run
 * (cache hits are free). Throws StatsError; a 429 waits for the reset once and retries.
 * @param {{ apiKey?: string, fetchImpl?: StatsFetch, cache?: StatsCache, maxRequests?: number,
 *   sleep?: (ms: number) => Promise<unknown>, timeoutMs?: number }} [opts]
 */
export function createStatsClient({ apiKey = undefined, fetchImpl = fetch, cache = memoryCache(), maxRequests = 30, sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms)), timeoutMs = 20_000 } = {}) {
  let requests = 0
  let waitMs = 0
  /** @param {string} path @returns {Promise<unknown>} */
  async function call(path, retried = false) {
    if (waitMs) { await sleep(waitMs); waitMs = 0 }
    requests++
    let res
    try {
      res = await fetchImpl(`${FD_BASE}${path}`, { headers: { 'X-Auth-Token': String(apiKey), Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
    } catch (e) {
      throw new StatsError(`network: ${message(e)}`)
    }
    const reset = Number(res.headers?.get?.('X-RequestCounter-Reset'))
    const left = res.headers?.get?.('X-RequestsAvailable')
    if (left === '0' && Number.isFinite(reset)) waitMs = (reset + 1) * 1000
    if (res.status === 429 && !retried && requests < maxRequests) {
      waitMs = ((Number.isFinite(reset) ? reset : 60) + 1) * 1000
      return call(path, true)
    }
    if (!res.ok) throw new StatsError(`HTTP ${res.status} for ${path}`, res.status)
    try {
      return await res.json()
    } catch {
      throw new StatsError(`not JSON for ${path}`, res.status)
    }
  }
  return {
    requests: () => requests,
    /**
     * Cached GET; `ttlSec` for a fresh answer. The parsed body, typed as the fields this
     * module and its callers read.
     * @param {string} path @param {number} ttlSec @returns {Promise<FdBody>}
     */
    async get(path, ttlSec) {
      const key = `stats:fd:${path}`
      const hit = await cache.get(key)
      if (hit != null) return /** @type {FdBody} */ (hit)
      if (requests >= maxRequests) throw new StatsError('request budget for this run used up')
      const body = await call(path)
      await cache.set(key, body, ttlSec)
      return /** @type {FdBody} */ (body)
    },
  }
}

/**
 * The 90-minute score, which the markets are graded on (iteration 88, code review F4). A game
 * decided in extra time or on penalties (`duration` other than REGULAR) has those goals in
 * `fullTime` and its 90-minute score in `regularTime`; null when that is missing, as the
 * 90-minute score is then unknown. No duration stated is read as a normal game.
 * @param {FdMatch} m @returns {FdGoals | null}
 */
export function ninetyMinuteScore(m) {
  const extra = m.score?.duration != null && m.score.duration !== 'REGULAR'
  return (extra ? m.score?.regularTime : m.score?.fullTime) ?? null
}

/** @param {FdMatch} m @param {number} teamId */
const resultFor = (m, teamId) => {
  const score = ninetyMinuteScore(m)
  const h = score?.home
  const a = score?.away
  if (typeof h !== 'number' || typeof a !== 'number' || !Number.isInteger(h) || !Number.isInteger(a)) return null
  const home = m.homeTeam?.id === teamId
  const [gf, ga] = home ? [h, a] : [a, h]
  return { date: String(m.utcDate).slice(0, 10), venue: home ? 'H' : 'A', opponent: (home ? m.awayTeam : m.homeTeam)?.shortName || (home ? m.awayTeam : m.homeTeam)?.name, goalsFor: gf, goalsAgainst: ga, result: gf > ga ? 'W' : gf < ga ? 'L' : 'D' }
}
const newestFirst = (/** @type {FdMatch} */ a, /** @type {FdMatch} */ b) => String(b.utcDate).localeCompare(String(a.utcDate))

/**
 * Results that ended before `beforeIso` as the combos' estimate reads them (iteration 157).
 * @param {FdMatch[]} finished @param {string} beforeIso @returns {import('../../shared/match-combos.mjs').PastResult[]}
 */
export const pastResults = (finished, beforeIso) => finished.flatMap((m) => {
  const s = m.utcDate < beforeIso ? ninetyMinuteScore(m) : null
  return s && s.home != null && s.away != null ? [{ home: m.homeTeam.id, away: m.awayTeam.id, hg: s.home, ag: s.away }] : []
})

/**
 * A team's last FORM_LENGTH results in `finished` (newest first), with totals; null without any.
 * @param {FdMatch[]} finished @param {number} teamId @param {string} [beforeIso]
 */
export function teamForm(finished, teamId, beforeIso) {
  const games = finished
    .filter((m) => (m.homeTeam?.id === teamId || m.awayTeam?.id === teamId) && (!beforeIso || m.utcDate < beforeIso))
    .sort(newestFirst).map((m) => resultFor(m, teamId)).filter((g) => g != null).slice(0, FORM_LENGTH)
  if (!games.length) return null
  return {
    games,
    won: games.filter((g) => g.result === 'W').length,
    drawn: games.filter((g) => g.result === 'D').length,
    lost: games.filter((g) => g.result === 'L').length,
    goalsFor: games.reduce((n, g) => n + g.goalsFor, 0),
    goalsAgainst: games.reduce((n, g) => n + g.goalsAgainst, 0),
  }
}

/** Competitions played on neutral grounds: "home" is only the side listed first. */
const NEUTRAL = new Set(['WC', 'EC'])

/**
 * How many of a team's games before `beforeIso` went over 2.5 goals, saw both teams score, and were a
 * clean sheet, on the 90-minute score (iteration 191): all of them, and those at `venue` (null without
 * one). `rest`: days since the last, even one whose 90-minute score is unknown. Null without a game.
 * @param {FdMatch[]} finished @param {number} teamId @param {'H' | 'A' | null} venue @param {string} beforeIso
 */
export function goalTrends(finished, teamId, venue, beforeIso) {
  const played = finished.filter((m) => (m.homeTeam?.id === teamId || m.awayTeam?.id === teamId) && m.utcDate < beforeIso).sort(newestFirst)
  if (!played.length) return null
  const games = played.map((m) => resultFor(m, teamId)).filter((g) => g != null)
  const count = (/** @type {typeof games} */ gs) => ({
    games: gs.length,
    over25: gs.filter((g) => g.goalsFor + g.goalsAgainst > 2.5).length,
    btts: gs.filter((g) => g.goalsFor > 0 && g.goalsAgainst > 0).length,
    cleanSheets: gs.filter((g) => g.goalsAgainst === 0).length,
  })
  const day = (/** @type {string} */ iso) => Date.parse(iso.slice(0, 10))
  return { all: count(games), venue: venue ? count(games.filter((g) => g.venue === venue)) : null, rest: Math.round((day(beforeIso) - day(played[0].utcDate)) / 86_400_000) }
}

/**
 * This season's meetings of the two teams (either venue), newest first, from the home side's view.
 * @param {FdMatch[]} finished @param {number} homeId @param {number} awayId @param {string} [beforeIso]
 */
export function headToHead(finished, homeId, awayId, beforeIso) {
  const meetings = finished
    .filter((m) => ((m.homeTeam?.id === homeId && m.awayTeam?.id === awayId) || (m.homeTeam?.id === awayId && m.awayTeam?.id === homeId)) && (!beforeIso || m.utcDate < beforeIso))
    .sort(newestFirst).filter((m) => resultFor(m, homeId)).slice(0, H2H_LENGTH)
  const rows = meetings.map((m) => ({ date: String(m.utcDate).slice(0, 10), home: m.homeTeam.shortName || m.homeTeam.name, away: m.awayTeam.shortName || m.awayTeam.name, score: `${ninetyMinuteScore(m)?.home}-${ninetyMinuteScore(m)?.away}`, r: resultFor(m, homeId) }))
  return {
    matches: rows.map(({ r: _r, ...x }) => x),
    homeWins: rows.filter((x) => x.r?.result === 'W').length,
    draws: rows.filter((x) => x.r?.result === 'D').length,
    awayWins: rows.filter((x) => x.r?.result === 'L').length,
  }
}

/**
 * The TOTAL league-table row for a team (any group); null for cups or an unknown team.
 * @param {FdStandings | null | undefined} standings @param {number} teamId
 */
export function tableRow(standings, teamId) {
  for (const s of standings?.standings ?? []) {
    if (s.type !== 'TOTAL') continue
    const r = (s.table ?? []).find((x) => x.team?.id === teamId)
    if (r) {
      return {
        position: r.position, played: r.playedGames, won: r.won, drawn: r.draw, lost: r.lost, points: r.points,
        goalsFor: r.goalsFor, goalsAgainst: r.goalsAgainst, goalDifference: r.goalDifference, group: s.group ?? null,
        tableSize: (s.table ?? []).length,
      }
    }
  }
  return null
}

/**
 * The provider's match for a slate match: both teams the same way round. With a UTC kick-off
 * the provider's start must be on the same date and within two hours (a source's time can be
 * an hour out: bettingexpert listed Arsenal v Bournemouth at 15:00 UTC on 2026-12-13, the
 * official start was 14:00); without one, a match on the slate date (`dateISO`) is preferred
 * over a later one.
 */
export const FD_KICKOFF_SLACK = 120
/**
 * @param {StatsSlateMatch} m @param {FdMatch[]} fdMatches @param {string | null} [dateISO]
 * @returns {FdMatch | null}
 */
export function findFdMatch(m, fdMatches, dateISO = null) {
  const kd = kickoffDate(m)
  /** @param {FdMatch} x @param {'name' | 'shortName'} side */
  const fits = (x, side) => sameTeam(m.home, x.homeTeam?.[side]) && sameTeam(m.away, x.awayTeam?.[side])
    && (!kd || (String(x.utcDate).slice(0, 10) === kd && kickoffsAgree(m.kickoffUtc, x.utcDate, FD_KICKOFF_SLACK)))
  for (const side of /** @type {const} */ (['name', 'shortName'])) {
    const hits = fdMatches.filter((x) => fits(x, side))
    if (hits.length) return hits.find((x) => String(x.utcDate).slice(0, 10) === dateISO) ?? hits[0]
  }
  return null
}

/**
 * Attach `stats` to the slate's football matches that the provider covers. Returns the
 * source report { status, count, covered, requests, error? }. Matches with expert tips are
 * served first, so a used-up budget costs the least-watched matches.
 * @param {{ sports?: Array<{ key: string, matches?: StatsSlateMatch[] }> }} slate
 * @param {{ client: StatsClient, dateISO: string, now?: () => Date }} opts
 */
export async function addMatchStats(slate, { client, dateISO, now = () => new Date() }) {
  const football = (slate.sports ?? []).find((s) => s.key === 'football')?.matches ?? []
  const at = now().toISOString()
  /** @type {FdMatch[]} */
  let day
  try {
    day = (await client.get(fdWindowPath(dateISO), TTL.day)).matches ?? []
  } catch (e) {
    return { status: 'error', count: 0, covered: 0, requests: client.requests(), error: message(e), at }
  }
  const pairs = football.flatMap((m) => {
    const fd = findFdMatch(m, day, dateISO)
    return fd ? [{ m, fd }] : []
  })
  // Kick-off times (I-02): the provider is the competitions' own schedule, in UTC. Fill the
  // start where no source stated one, and correct one a source stated wrongly (live
  // 2026-12-13: three of bettingexpert's featured games were an hour late).
  let kickoffs = 0
  let corrected = 0
  for (const { m, fd } of pairs) {
    const start = Date.parse(fd.utcDate)
    if (!Number.isFinite(start)) continue
    const official = new Date(start).toISOString()
    if (m.kickoffUtc && Date.parse(m.kickoffUtc) === start) continue
    if (m.kickoffUtc) corrected++
    else kickoffs++
    const wasClock = m.kickoffUtc ? m.kickoffUtc.slice(11, 16) : null
    m.kickoffUtc = official
    if (!m.kickoff || m.kickoff === 'TBD' || m.kickoff === wasClock) m.kickoff = official.slice(11, 16)
  }
  pairs.sort((a, b) => Number(Boolean(b.m.hasExpert)) - Number(Boolean(a.m.hasExpert)))
  /** @type {Map<string | undefined, { standings: FdStandings | null, finished: FdMatch[] | null }>} */
  const comps = new Map() // code → { standings, finished } (or the error)
  /** @type {string[]} */
  const errors = []
  let count = 0
  for (const { m, fd } of pairs) {
    const code = fd.competition?.code
    if (!comps.has(code)) {
      /** @type {{ standings: FdStandings | null, finished: FdMatch[] | null }} */
      const c = { standings: null, finished: null }
      try {
        c.finished = ((await client.get(fdSeasonPath(code), TTL.results)).matches ?? []).filter((x) => x.status === 'FINISHED')
      } catch (e) { errors.push(`${code} results: ${message(e)}`) }
      try {
        c.standings = await client.get(`/competitions/${code}/standings`, TTL.standings)
      } catch (e) {
        if (!(e instanceof StatsError && e.status === 404)) errors.push(`${code} table: ${message(e)}`) // 404: a cup, which has no table
      }
      comps.set(code, c)
    }
    const c = comps.get(code)
    if (!c || (!c.finished && !c.standings)) continue
    const finished = c.finished
    const standings = c.standings
    const side = (/** @type {FdTeam} */ team, /** @type {'H' | 'A'} */ venue) => ({
      team: team.name,
      table: standings ? tableRow(standings, team.id) : null,
      form: finished ? teamForm(finished, team.id, fd.utcDate) : null,
      trends: finished ? goalTrends(finished, team.id, NEUTRAL.has(String(code)) ? null : venue, fd.utcDate) : null,
    })
    m.stats = {
      provider: FD_PROVIDER, retrievedAt: at,
      competition: { code, name: fd.competition?.name ?? code },
      home: side(fd.homeTeam, 'H'), away: side(fd.awayTeam, 'A'),
      rates: finished ? seasonRates(pastResults(finished, fd.utcDate), fd.homeTeam.id, fd.awayTeam.id) : null,
      h2h: finished ? headToHead(finished, fd.homeTeam.id, fd.awayTeam.id, fd.utcDate) : null,
    }
    count++
  }
  const status = errors.length ? (count ? 'partial' : 'error') : count || !pairs.length ? 'ok' : 'empty'
  return { status, count, covered: pairs.length, kickoffs, ...(corrected ? { kickoffsCorrected: corrected } : {}), requests: client.requests(), ...(errors.length ? { error: [...new Set(errors)].join('; ') } : {}), at }
}
