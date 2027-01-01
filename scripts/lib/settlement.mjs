// Grading predictions against final scores. The pure grading rules live in
// shared/predictions.mjs so the frontend and the pipeline can never disagree.
import { pickHeadline, settleTip, gradeTip, normalizeMatch, normName } from '../../shared/predictions.mjs'
import { sameFixture, kickoffDate, PREVIEW_DAYS } from '../../shared/identity.mjs'
import { addDays, localDate, slateZone } from '../../shared/dates.mjs'
import { MANUAL, nearDates, resultKey } from './results.mjs'
import { setAsideLate } from './pick-lock.mjs'

export { pickHeadline, settleTip }

/**
 * @typedef {import('./results.mjs').ResultScore} ResultScore
 * @typedef {import('./results.mjs').ResultRow} ResultRow
 * @typedef {'won' | 'lost' | 'void'} Grade the headline pick's grade
 * @typedef {import('../../shared/predictions.mjs').TipGrade} TipGrade a tip's grade (quarter lines can half win or lose)
 * @typedef {{ status?: Grade, score?: string, tip?: { source?: string, market?: string | null, pick?: unknown },
 *   tipResults?: Array<TipGrade | null>, settledAt?: string, source?: string, twinOf?: string }} MatchResult
 * @typedef {import('../../shared/predictions.mjs').PredMatch & { id?: string, kickoffUtc?: string | null,
 *   matchDate?: string | null, result?: MatchResult | null, postponed?: unknown }} SetMatch
 * @typedef {{ slateDate: string, sports: Array<{ key: string, matches: SetMatch[] }> }} SetSlate
 */

/**
 * Look up a final score, tolerating reversed home/away ordering between sources.
 * Exact (punctuation-free) names first. Then, when a dated `list` is given, team-name variants
 * ("Nottm Forest" ↔ "Nottingham Forest FC", shared/identity.mjs) among the results of the
 * match's date and the days either side (sources date games in different time zones), plus
 * undated ones. A fixture that fits more than one result is left pending: grading the wrong
 * match is worse than waiting.
 * Iteration 85 (code review F1): an exact-name hit counts only when its date, if it has one,
 * is within a day of `date`. Before, a pending match took any score of the same pairing in the
 * results window, such as a cup tie's first leg a week earlier, and the grade was permanent.
 * Iteration 170 (code review G2, G4): a score of another `sport` never fits. Teams that meet on
 * consecutive days take the score of the exact day; with `exact` (both dates come from start times)
 * no other day fits, so yesterday's score cannot grade a game still being played.
 * @param {Map<string, ResultScore>} results
 * @param {string | null | undefined} home @param {string | null | undefined} away
 * @param {{ list?: ResultRow[], date?: string | null, sport?: string, exact?: boolean }} [opts]
 * @returns {ResultScore | null}
 */
export function lookup(results, home, away, { list: all = [], date = null, sport = undefined, exact = false } = {}) {
  const tag = (/** @type {{ source?: string }} */ r) => (r.source ? { source: r.source } : {})
  const list = all.filter((r) => !sport || !r.sport || r.sport === sport)
  const near = (/** @type {string} */ d) => !date || (exact ? d === date : nearDates(d, date))
  const fits = (/** @type {ResultScore} */ r) => (!sport || !r.sport || r.sport === sport) && (!r.date || near(r.date))
  const names = [normName(home), normName(away)]
  /** @param {ResultRow} r @returns {ResultScore | null} the score as this match lists its sides */
  const sameNames = (r) => {
    const [h, a] = [normName(r.home), normName(r.away)]
    return h === names[0] && a === names[1] ? { hg: r.hg, ag: r.ag, ...tag(r) } : h === names[1] && a === names[0] ? { hg: r.ag, ag: r.hg, ...tag(r) } : null
  }
  // The game of this very day first, then the first score of the pairing within a day of it.
  const today = date ? list.filter((r) => r.date === date).flatMap((r) => sameNames(r) ?? []) : []
  const manual = [results.get(resultKey(home, away)), results.get(resultKey(away, home))].some((r) => r && fits(r) && !r.date)
  if (today.length && !manual) return today[0]
  for (const k of new Set([undefined, sport])) {
    const a = results.get(resultKey(home, away, k))
    if (a && fits(a)) return { hg: a.hg, ag: a.ag, ...tag(a) }
    const b = results.get(resultKey(away, home, k))
    if (b && fits(b)) return { hg: b.ag, ag: b.hg, ...tag(b) } // reversed: swap
  }
  if (!list.length || !date) return null
  const days = new Set(exact ? [date] : [addDays(date, -1), date, addDays(date, 1)])
  /** @type {ResultScore[]} */
  const hits = []
  for (const r of list) {
    if (r.date && !days.has(r.date)) continue
    const how = sameFixture({ home, away }, { home: r.home, away: r.away })
    if (how === 'same') hits.push({ hg: r.hg, ag: r.ag, ...tag(r) })
    else if (how === 'reversed') hits.push({ hg: r.ag, ag: r.hg, ...tag(r) })
  }
  if (hits.length === 1) return hits[0]
  // Several sources may list the same game (football-data.org and Statarea, live 2026-12-13):
  // take the score when each hit is from a different source and all agree. Two hits from one
  // source are two games matching a loose name, so stay ambiguous, as do disagreeing scores.
  const sources = hits.map((h) => h.source ?? '')
  const distinct = new Set(sources).size === hits.length && !sources.includes('')
  return hits.length && distinct && hits.every((h) => h.hg === hits[0].hg && h.ag === hits[0].ag) ? hits[0] : null
}

/**
 * Grade every tip of a match (aligned with match.tips by index). A retired placeholder
 * model tip gets null: it is not graded as a prediction (see shared/predictions.mjs).
 * @param {SetMatch} match @param {number} hg @param {number} ag
 * @returns {Array<TipGrade | null>}
 */
export function gradeTips(match, hg, ag) {
  return normalizeMatch(match).tips.map((t) => (t.retired ? null : gradeTip(t, hg, ag, match.home, match.away)))
}

/**
 * Settle one match in place. Returns true if the match changed.
 * - Pending match with a known score → headline graded + every tip graded.
 * - Already-settled match missing per-tip grades (pre-v2 ledger) → backfill the
 *   per-tip grades from the stored score; the headline result is never rewritten.
 * @param {SetMatch} match @param {ResultScore | null} score
 */
export function settleMatch(match, score, now = new Date().toISOString()) {
  if (match.result) {
    if (match.result.tipResults) return false
    const mm = String(match.result.score || '').match(/^(\d+)-(\d+)$/)
    if (!mm) return false
    match.result.tipResults = gradeTips(match, +mm[1], +mm[2])
    return true
  }
  // A match marked postponed or abandoned stays ungraded, as "How we grade" says, whenever it is played
  // (iteration 200, release audit F2): the next day's score is within the day either side a score may be.
  // Only a score the owner sets by hand passes the mark.
  if (!score || (match.postponed && score.source !== MANUAL)) return false
  setAsideLate(match) // no pick first seen after kick-off is graded, whatever stored it
  const headline = pickHeadline(normalizeMatch(match).tips)
  if (!headline) return false
  match.result = {
    status: settleTip(headline, score.hg, score.ag, match.home, match.away), // won | lost | void
    score: `${score.hg}-${score.ag}`,
    tip: { source: headline.source, market: headline.market, pick: headline.pick },
    tipResults: gradeTips(match, score.hg, score.ag),
    settledAt: now,
    ...(score.source ? { source: score.source } : {}), // where the score came from (I-24)
  }
  return true
}

/**
 * The day a match is played: its kick-off date when stated, else its own date, else its slate's.
 * @param {SetMatch} m @param {string} slateDate
 */
export const matchDay = (m, slateDate) => kickoffDate(m) ?? m.matchDate ?? slateDate

/**
 * Whether a match is still to start at `now`: a stated kick-off in the future, or, with none,
 * a match day after now's date. Such a match keeps no score (iteration 85).
 * @param {SetMatch} m @param {string} slateDate @param {string | undefined} now
 */
export function notStarted(m, slateDate, now = new Date().toISOString()) {
  const t = Date.parse(now)
  if (!Number.isFinite(t)) return false
  const k = typeof m.kickoffUtc === 'string' ? Date.parse(m.kickoffUtc) : NaN
  if (Number.isFinite(k)) return k > t
  return matchDay(m, slateDate) > now.slice(0, 10)
}

/**
 * Put a match's postponed mark on its copies: the same fixture on the same day, listed on another
 * slate (a source marks only the slate of the day itself). The fixture at its new date is another
 * day's and keeps none (iteration 200). Returns the slates changed.
 * @param {SetSlate[]} slates
 * @returns {Set<SetSlate>}
 */
export function spreadPostponed(slates) {
  /** @type {Array<{ sport: string, day: string, m: SetMatch }>} */
  const all = slates.flatMap((s) => s.sports.flatMap((sp) => sp.matches.map((m) => ({ sport: sp.key, day: matchDay(m, s.slateDate), m }))))
  const marked = all.filter((x) => x.m.postponed)
  /** @type {Set<SetSlate>} */
  const changed = new Set()
  for (const s of slates) {
    for (const sp of s.sports) {
      for (const m of sp.matches) {
        if (m.result || m.postponed) continue
        const day = matchDay(m, s.slateDate)
        const from = marked.find((x) => x.sport === sp.key && x.day === day && sameFixture(m, x.m) === 'same')
        if (!from) continue
        m.postponed = from.m.postponed
        changed.add(s)
      }
    }
  }
  return changed
}

/**
 * Settle every match in a slate. Returns { settled, backfilled } counts. `list` is the dated
 * result list from collectResults, used for name variants on the slate's own date.
 * @param {SetSlate} slate @param {Map<string, ResultScore>} results @param {string} [now]
 * @param {ResultRow[]} [list]
 */
export function settleSlate(slate, results, now, list = []) {
  let settled = 0
  let backfilled = 0
  for (const sport of slate.sports) {
    for (const m of sport.matches) {
      const wasSettled = Boolean(m.result)
      // Iteration 85: a match that has not kicked off is never graded, whatever the results say.
      if (!wasSettled && notStarted(m, slate.slateDate, now)) continue
      // Basketball and cricket sides can meet on consecutive days, and their scores carry the local
      // day of the start: a stated start is compared as that day, with no tolerance.
      const exact = sport.key !== 'football' && kickoffDate(m) != null
      const date = exact ? localDate(String(m.kickoffUtc), slateZone()) : matchDay(m, slate.slateDate)
      if (!settleMatch(m, wasSettled ? null : lookup(results, m.home, m.away, { list, date, sport: sport.key, exact }), now)) continue
      if (wasSettled) backfilled++
      else settled++
    }
  }
  return { settled, backfilled }
}

// Sports whose same home-and-away pairing never recurs within PREVIEW_DAYS, so two undated
// entries of it a few days apart are one fixture. Basketball, hockey and baseball series can
// repeat a pairing within days.
const TWIN_SPORTS = new Set(['football'])

/**
 * Settle a match from a settled copy of the same fixture on another slate (2026-12-13: the
 * 11 Dec slate, built before other days' games were taken off it, listed Jagiellonia v Crystal
 * Palace, played and settled on the 10 Dec slate, and Lazio v Roma, kicking off on the 13th;
 * the results lookup searches the slate's date and the next day only, so those matches and
 * the tickets holding them stayed pending). The same fixture: the same teams in the same order
 * (`sameFixture`, so "Leeds United" is "Leeds"; kick-off times agree when both are known), on
 * the same kick-off date when both state one, else dated at most PREVIEW_DAYS apart (a match's
 * date is its kick-off date, else its slate's). All copies found must agree on the score. Only
 * unsettled matches change; a settled one is never rewritten, and a copy settled this way never
 * feeds another. Returns the slates changed.
 * @param {SetSlate[]} slates
 * @returns {SetSlate[]}
 */
export function settleFixtureTwins(slates, now = new Date().toISOString()) {
  const dateOf = (/** @type {SetMatch} */ m) => kickoffDate(m) ?? m.matchDate ?? null
  const dayNo = (/** @type {string} */ d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000)
  /** @type {Array<{ sport: string, m: SetMatch, slateDate: string, day: string, kick: string | null, hg: number, ag: number }>} */
  const settled = []
  for (const s of slates) {
    for (const sp of s.sports) {
      if (!TWIN_SPORTS.has(sp.key)) continue
      for (const m of sp.matches) {
        const mm = /^(\d+)-(\d+)$/.exec(m.result?.score ?? '')
        if (mm && !m.result?.twinOf) settled.push({ sport: sp.key, m, slateDate: s.slateDate, day: dateOf(m) ?? s.slateDate, kick: dateOf(m), hg: +mm[1], ag: +mm[2] })
      }
    }
  }
  /** @type {Set<SetSlate>} */
  const changed = new Set()
  for (const s of slates) {
    for (const sp of s.sports) {
      if (!TWIN_SPORTS.has(sp.key)) continue
      for (const m of sp.matches) {
        if (m.result) continue
        const kick = dateOf(m)
        const day = kick ?? s.slateDate
        const hits = settled.filter((c) => c.sport === sp.key && c.slateDate !== s.slateDate
          && (kick && c.kick ? kick === c.kick : Math.abs(dayNo(day) - dayNo(c.day)) <= PREVIEW_DAYS)
          && sameFixture(m, c.m) === 'same')
        if (!hits.length || hits.some((h) => h.hg !== hits[0].hg || h.ag !== hits[0].ag)) continue
        const twin = hits[0]
        if (settleMatch(m, { hg: twin.hg, ag: twin.ag, ...(twin.m.result?.source ? { source: twin.m.result.source } : {}) }, now)) {
          // settleMatch has just set the result (TypeScript still narrows it to empty here).
          const res = /** @type {MatchResult} */ (/** @type {unknown} */ (m.result))
          res.twinOf = twin.slateDate // the slate whose settled copy gave the score
          changed.add(s)
        }
      }
    }
  }
  return [...changed]
}
