// Mixed accumulators (I-21, user 2026-12-08: "mix the accumulators with today, tomorrow and
// the day after tomorrow into multiple accumulators; if the predictions are there add them
// already, and add new ones when the day gets there").
//
// A batch of tickets is built from the open games of today's, tomorrow's and the day after's
// slates, spreading legs over the days like single-day tickets spread them over sports. A
// posted batch never changes. A later run adds a new batch when at least MIN_NEW_MATCHES games
// have appeared since the last one (previews for a later day, games added to today), up to
// MAX_BATCHES a day. Batches live on today's slate (`mixed.batches`); each leg names its day
// (`date`), and settlement stamps the grade on legs from other days' slates (`leg.result`).
import { buildAccumulators, legCandidates, gradeLeg, legMatch, ACCA_SIZES } from './accumulators.mjs'

export const MIXED_DAYS = 3
export const MIXED_TICKETS_PER_SIZE = 3
export const MIN_NEW_MATCHES = 3
// I-22: a later batch needs this share of the last batch's pool to be new (or a day that
// was not in it); 6-11 games came and went every hour, and a fixed 3 posted a batch an hour.
export const NEW_SHARE = 0.15
export const MAX_BATCHES = 6

/**
 * @typedef {import('./accumulators.mjs').AccMatch} AccMatch
 * @typedef {import('./accumulators.mjs').LegRef} LegRef
 * @typedef {{ slateDate: string, sports?: Array<{ key: string, name?: string, matches?: AccMatch[] }> }} DaySlate
 * @typedef {{ id?: string, matchKeys?: string[], days?: string[], matches?: number, tickets?: Array<{ size: number, legs: LegRef[], [k: string]: unknown }> }} Batch
 */

/** @type {Set<unknown>} */
const SETTLED = new Set(['won', 'lost', 'void'])

/**
 * Open games with at least one possible leg, as `date|sport|id` keys, from the given slates.
 * @param {Array<DaySlate | null | undefined>} slates @param {Date | string | number | null} now
 */
function poolOf(slates, now) {
  const cutoff = now ? new Date(now).getTime() : null
  /** @type {Map<string, { key: string, name?: string, matches: AccMatch[] }>} */
  const sports = new Map()
  /** @type {string[]} */
  const keys = []
  for (const s of slates) {
    if (!s?.sports) continue
    for (const sp of s.sports) {
      for (const m of sp.matches || []) {
        if (m.result) continue
        if (cutoff != null && m.kickoffUtc && Date.parse(m.kickoffUtc) <= cutoff) continue
        if (!legCandidates(m, sp.key).length) continue
        const entry = sports.get(sp.key) ?? /** @type {{ key: string, name?: string, matches: AccMatch[] }} */ (sports.set(sp.key, { key: sp.key, name: sp.name, matches: [] }).get(sp.key))
        entry.matches.push({ ...m, day: s.slateDate })
        keys.push(`${s.slateDate}|${sp.key}|${m.id}`)
      }
    }
  }
  return { sports: [...sports.values()], keys, days: [...new Set(slates.flatMap((s) => (s?.sports ? [s.slateDate] : [])))] }
}

/**
 * The batches after this run: `batches` unchanged, plus a new one when the pool (today first,
 * then the following days) spans two days or more and is new enough. Pure; `now` leaves out
 * games that have kicked off.
 * @template {Batch} B
 * @param {B[] | undefined} batches
 * @param {Array<DaySlate | null | undefined>} slates
 * @param {{ now?: Date | string | number | null, sizes?: number[], tickets?: number }} [opts]
 */
export function addMixedBatch(batches = [], slates, { now = null, sizes = ACCA_SIZES, tickets = MIXED_TICKETS_PER_SIZE } = {}) {
  const pool = poolOf(slates, now)
  const daysWithGames = new Set(pool.keys.map((k) => k.slice(0, 10)))
  if (daysWithGames.size < 2 || batches.length >= MAX_BATCHES) return { batches, added: null }
  const seen = new Set(batches.flatMap((b) => b.matchKeys || []))
  const fresh = pool.keys.filter((k) => !seen.has(k))
  const last = batches.at(-1)
  const newDay = last && [...daysWithGames].some((d) => !last.days?.includes(d))
  if (last && !newDay && fresh.length < Math.max(MIN_NEW_MATCHES, Math.ceil(NEW_SHARE * (last.matches || 0)))) return { batches, added: null }
  const today = slates[0]?.slateDate ?? pool.days[0]
  const n = batches.length + 1
  const id = `${today}-mix${n}`
  const built = buildAccumulators({ slateDate: id, sports: pool.sports }, { sizes, tickets, now, mixBy: 'date' })
  const batch = {
    id,
    batch: n,
    builtAt: (now ? new Date(now) : new Date()).toISOString(),
    days: [...daysWithGames].sort(),
    matches: pool.keys.length,
    newMatches: batches.length ? fresh.length : pool.keys.length,
    matchKeys: pool.keys,
    tickets: built,
  }
  return { batches: [...batches, batch], added: batch }
}

/**
 * Settlement for mixed tickets (I-21): each leg on another day's slate gets that slate's
 * grade as `leg.result`. `slatesByDate` maps a date to its slate. Returns the number of legs
 * whose grade changed (so the caller knows to save).
 * @param {{ mixed?: { batches?: Batch[] } } | null | undefined} slate
 * @param {Map<string, { sports: Array<{ key: string, matches: AccMatch[] }> }>} slatesByDate
 */
export function stampMixedResults(slate, slatesByDate) {
  let changed = 0
  /** @type {Map<string, Map<string, AccMatch> | null>} */
  const index = new Map()
  // Every slate's matches, for a game that moved to another day's slate after the batch was
  // posted (a date stated later, I-22).
  /** @param {{ sports: Array<{ key: string, matches: AccMatch[] }> }} s */
  const entriesOf = (s) => s.sports.flatMap((sp) => sp.matches.map((m) => /** @type {[string, AccMatch]} */ ([`${sp.key}|${m.id}`, m])))
  /** @type {Map<string, AccMatch> | null} */
  let anywhere = null
  const findAnywhere = () => {
    anywhere ??= new Map([...slatesByDate.values()].flatMap(entriesOf))
    return anywhere
  }
  /** @param {string} date */
  const byId = (date) => {
    if (!index.has(date)) {
      const s = slatesByDate.get(date)
      index.set(date, s ? new Map(entriesOf(s)) : null)
    }
    return index.get(date) ?? null
  }
  for (const b of slate?.mixed?.batches || []) {
    for (const t of b.tickets || []) {
      for (const leg of t.legs || []) {
        if (!leg.date || SETTLED.has(leg.result)) continue
        let map = byId(leg.date)
        // Its own day first, by id, earlier id or teams (a merged row, 2026-12-14); then anywhere.
        if (!map || !legMatch(leg, map)) map = findAnywhere()
        const g = gradeLeg({ ...leg, result: undefined }, map, { byTeams: true })
        if (SETTLED.has(g)) { leg.result = g; changed++ }
      }
    }
  }
  return changed
}
