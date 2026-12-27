// Matches taken off every slate by hand (config/excluded-matches.json): e.g. a game that has
// already been played but whose stale preview article a source still links as today's.
// The fetch and `rebuild-accas` both apply the list, so the hourly refresh cannot bring
// an excluded match back.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { localDate, slateZone } from '../../shared/dates.mjs'

export const EXCLUDED_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'config', 'excluded-matches.json')

/**
 * The parts of a slate these functions read and change; the rest is carried through untouched.
 * @typedef {{ id: string, home?: string, away?: string, kickoffUtc?: string | null, matchDate?: string | null,
 *   tips?: Array<{ source?: string }>, [k: string]: unknown }} ExMatch
 * @typedef {{ key: string, name?: string, icon?: string, count?: number, matches: ExMatch[], [k: string]: unknown }} ExSport
 * @typedef {{ sport: { key: string, name?: string, icon?: string }, match: ExMatch }} Taken
 * @typedef {{
 *   sports?: ExSport[], totals?: { sports: number, matches: number, tips: number },
 *   ingest?: { tipsBySource?: object },
 *   accumulators?: Array<{ size: number, legs?: Array<{ sport: string, matchId: string }> }>,
 *   [k: string]: unknown
 * }} ExSlate
 * @typedef {{ id: string, sport: string, reason?: string, added?: string }} Excluded
 */

const key = (/** @type {string} */ sport, /** @type {string} */ id) => `${sport}|${id}`

/**
 * The list as [{ id, sport, reason?, added? }]; [] when the file does not exist. A malformed entry is an error.
 * @returns {Promise<Excluded[]>}
 */
export async function loadExcludedMatches(file = EXCLUDED_FILE) {
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT') return []
    throw e
  }
  /** @type {Excluded[]} */
  const list = JSON.parse(raw).matches ?? []
  for (const m of list) {
    if (typeof m?.id !== 'string' || !m.id || typeof m.sport !== 'string' || !m.sport) {
      throw new Error(`${file}: every excluded match needs an "id" and a "sport" (got ${JSON.stringify(m)})`)
    }
  }
  return list
}

/**
 * Remove the listed matches from `slate`, in place: from their sport (dropping a sport left
 * empty), the sport counts, `totals` and `ingest.tipsBySource`. Accumulators are not changed;
 * `sizesHit` names the ticket sizes holding an excluded match, for the caller to rebuild.
 * `drop(sportKey, match)` names the matches to remove; `removed` lists their keys and `taken`
 * the matches themselves.
 * @param {ExSlate} slate
 * @param {(sportKey: string, m: ExMatch) => boolean} drop
 */
function removeMatches(slate, drop) {
  /** @type {{ removed: string[], sizesHit: number[], taken: Taken[] }} */
  const out = { removed: [], sizesHit: [], taken: [] }
  // Tip counts per source; built as `{}` and filled by source name.
  const bySource = /** @type {Record<string, number> | undefined} */ (slate.ingest?.tipsBySource)
  for (const sport of slate.sports || []) {
    sport.matches = sport.matches.filter((m) => {
      if (!drop(sport.key, m)) return true
      out.removed.push(key(sport.key, m.id))
      out.taken.push({ sport: { key: sport.key, name: sport.name, icon: sport.icon }, match: m })
      for (const t of m.tips || []) if (t.source && bySource?.[t.source]) bySource[t.source]--
      return false
    })
    if ('count' in sport) sport.count = sport.matches.length
  }
  if (!out.removed.length) return out
  const sports = (slate.sports ?? []).filter((s) => s.matches.length)
  slate.sports = sports
  if (slate.totals) {
    slate.totals.sports = sports.length
    slate.totals.matches = sports.reduce((n, s) => n + s.matches.length, 0)
    slate.totals.tips = sports.reduce((n, s) => n + s.matches.reduce((a, m) => a + (m.tips?.length || 0), 0), 0)
  }
  const gone = new Set(out.removed)
  const sizes = new Set((slate.accumulators || []).filter((a) => a.legs?.some((l) => gone.has(key(l.sport, l.matchId)))).map((a) => a.size))
  out.sizesHit = [...sizes].sort((a, b) => a - b)
  return out
}

/**
 * Remove the hand-excluded matches (`loadExcludedMatches`) from `slate`, in place.
 * @param {ExSlate} slate
 * @param {Excluded[] | null | undefined} list
 * @returns {{ removed: string[], sizesHit: number[] }}
 */
export function dropExcludedMatches(slate, list) {
  if (!list?.length) return { removed: [], sizesHit: [] }
  const banned = new Set(list.map((m) => key(m.sport, m.id)))
  const { removed, sizesHit } = removeMatches(slate, (sport, m) => banned.has(key(sport, m.id)))
  return { removed, sizesHit }
}

/**
 * A day's slate holds that day's games (I-19): a match whose stated kick-off falls on another
 * local date (`tz`) is removed (previews published ahead put them there; tickets holding one
 * are then rebuilt). With no kick-off time, a stated match date (`matchDate`, from a
 * Sportskeeda slug) decides (2026-12-12: games played on 10 and 11 Dec were graded on the
 * 12 Dec slate). A match with neither stays: nothing says it is another day's.
 */
export const matchDay = (/** @type {ExMatch} */ m, tz = slateZone()) => (m.kickoffUtc ? localDate(m.kickoffUtc, tz) : m.matchDate ?? null)

/** @param {ExSlate} slate @param {string} dateISO */
export function dropOtherDayMatches(slate, dateISO, tz = slateZone()) {
  return removeMatches(slate, (_sport, m) => {
    const day = matchDay(m, tz)
    return day != null && day !== dateISO
  })
}

/**
 * The games `dropOtherDayMatches` took off today's slate that no slate keeps: dated before today
 * or after the last day saved ahead. Named in the fetch log (live 2026-12-15: Sportskeeda gave two
 * basketball verdicts and no basketball match on any slate carried them, with nothing said).
 * @param {Taken[]} taken
 * @param {Array<string | null>} aheadDays
 */
export function gamesOnNoSlate(taken, aheadDays, tz = slateZone()) {
  return taken
    .filter(({ match }) => !aheadDays.includes(matchDay(match, tz)))
    .map(({ sport, match }) => `${sport.key}: ${match.home} v ${match.away} (${matchDay(match, tz)})`)
}

/**
 * Tomorrow's slate from the games `dropOtherDayMatches` took off today's (I-20): those whose
 * kick-off is on `nextISO` locally, grouped by sport, with today's provenance fields. Null when
 * none is dated tomorrow. It has no tickets: the caller builds provisional ones.
 * @param {ExSlate} today
 * @param {Taken[]} taken
 * @param {string} nextISO
 * @returns {ExSlate | null} today's other fields carried over, with the new date and sports
 */
export function nextDaySlate(today, taken, nextISO, tz = slateZone()) {
  /** @type {Map<string, ExSport>} */
  const sports = new Map()
  for (const { sport, match } of taken) {
    if (matchDay(match, tz) !== nextISO) continue
    if (!sports.has(sport.key)) sports.set(sport.key, { ...sport, count: 0, matches: [] })
    const s = /** @type {ExSport} */ (sports.get(sport.key))
    s.matches.push(match)
    s.count = s.matches.length
  }
  if (!sports.size) return null
  // Today's tickets and mixed batches are today's (I-22: 8 Dec's batch was copied to 9 Dec).
  const { accumulators: _a, accumulatorsMeta: _m, mixed: _x, combos: _c, sports: _s, totals: _t, ...rest } = today
  const list = [...sports.values()]
  return {
    ...rest,
    slateDate: nextISO,
    sports: list,
    totals: {
      sports: list.length,
      matches: list.reduce((n, s) => n + s.matches.length, 0),
      tips: list.reduce((n, s) => n + s.matches.reduce((a, m) => a + (m.tips?.length || 0), 0), 0),
    },
  }
}
