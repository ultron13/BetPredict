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

// B-13 (user 2026-12-17: "ticket 1, latest batch"): one mixed batch a day gets AI summaries,
// for ticket 1 of each size (11 requests, against a free allowance of 50 a day shared with the
// daily tickets and the assistant). The batch is the latest once it has stood this long without
// a newer one, so a batch replaced within the hour costs nothing.
export const MIXED_AI_SETTLE_MS = 2 * 3_600_000
const AI_UNFINISHED = new Set(['pending', 'partial', 'error'])

/**
 * The mixed batch whose summaries to write now, or null. A batch with an `ai` report has been
 * chosen for the day: it is kept until its work is done (then null), even if newer batches came.
 * Otherwise the latest batch, once MIXED_AI_SETTLE_MS have passed since it was posted.
 */
export function mixedBatchForSummaries(batches = [], now = Date.now()) {
  const list = batches || []
  const chosen = list.find((b) => b.ai)
  if (chosen) return AI_UNFINISHED.has(chosen.ai.status) ? chosen : null
  const latest = list.at(-1)
  if (!latest) return null
  const posted = Date.parse(latest.builtAt ?? '')
  return Number.isFinite(posted) && now - posted >= MIXED_AI_SETTLE_MS ? latest : null
}

const SETTLED = new Set(['won', 'lost', 'void'])

/** Open games with at least one possible leg, as `date|sport|id` keys, from the given slates. */
function poolOf(slates, now) {
  const cutoff = now ? new Date(now).getTime() : null
  const sports = new Map()
  const keys = []
  for (const s of slates) {
    if (!s?.sports) continue
    for (const sp of s.sports) {
      for (const m of sp.matches || []) {
        if (m.result) continue
        if (cutoff != null && m.kickoffUtc && Date.parse(m.kickoffUtc) <= cutoff) continue
        if (!legCandidates(m, sp.key).length) continue
        if (!sports.has(sp.key)) sports.set(sp.key, { key: sp.key, name: sp.name, matches: [] })
        sports.get(sp.key).matches.push({ ...m, day: s.slateDate })
        keys.push(`${s.slateDate}|${sp.key}|${m.id}`)
      }
    }
  }
  return { sports: [...sports.values()], keys, days: [...new Set(slates.filter((s) => s?.sports).map((s) => s.slateDate))] }
}

/**
 * The batches after this run: `batches` unchanged, plus a new one when the pool (today first,
 * then the following days) spans two days or more and is new enough. Pure; `now` leaves out
 * games that have kicked off.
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
 */
export function stampMixedResults(slate, slatesByDate) {
  let changed = 0
  const index = new Map()
  // Every slate's matches, for a game that moved to another day's slate after the batch was
  // posted (a date stated later, I-22).
  let anywhere = null
  const findAnywhere = () => {
    anywhere ??= new Map([...slatesByDate.values()].flatMap((s) => s.sports.flatMap((sp) => sp.matches.map((m) => [`${sp.key}|${m.id}`, m]))))
    return anywhere
  }
  const byId = (date) => {
    if (!index.has(date)) {
      const s = slatesByDate.get(date)
      index.set(date, s ? new Map(s.sports.flatMap((sp) => sp.matches.map((m) => [`${sp.key}|${m.id}`, m]))) : null)
    }
    return index.get(date)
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
