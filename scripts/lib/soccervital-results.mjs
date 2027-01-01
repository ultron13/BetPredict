// Final scores from SoccerVital match pages (I-15). The tipped matches that football-data.org's
// free plan does not cover (I-03: "no result source") stayed pending for ever. SoccerVital
// (a source the user switched on, I-14) publishes each match on its own page, and once the
// match is over that page states the score with "FT" ("6 - 1" / "FT"). Settlement reads the
// page of an unsettled football match that carries a SoccerVital tip, from 2 h 15 min after
// kick-off, a bounded number of pages per run, one at a time. A page without "FT" (not
// started, half time, abandoned, after extra time) settles nothing.

import { localDate, slateZone, addDays } from '../../shared/dates.mjs'

/**
 * The stored-slate fields the results readers use and set.
 * @typedef {{ source?: string, competition?: string | null, abandoned?: boolean, rescheduledTo?: string | null,
 *   checkedAt?: string }} Postponement
 * @typedef {{ home?: string | null, away?: string | null, kickoffUtc?: string | null, result?: unknown,
 *   postponed?: Postponement | null, tips?: Array<{ source?: string, sourceUrl?: string | null }> }} SrMatch
 * @typedef {{ slateDate?: string, sports?: Array<{ key: string, matches?: SrMatch[] }> }} SrSlate
 * @typedef {{ home?: string | null, away?: string | null, hg: number, ag: number, date?: string }} SrFinal
 */

export const SV_PAGE = /^https:\/\/www\.soccervital\.com\/[^/?#]+\.html$/
export const SV_SETTLE_AFTER_MS = 135 * 60_000 // 90 min + half time + stoppage, with margin
export const SV_PAGES_PER_RUN = 40
// I-24: many SoccerVital tips carry no kick-off time, and their pages were never read. Such a
// match is read once its slate's local day is over (it was due that day), for this many days;
// after that a page that never said FT (postponed, abandoned) stops using the budget. A match
// with a kick-off is read for as many days after it (or after the date it was moved to).
export const SV_NO_KICKOFF_DAYS = 3

/** True from the end of the slate's local day until SV_NO_KICKOFF_DAYS days later. */
/** @param {string | undefined} slateDate @param {Date} now */
function slateDayOver(slateDate, now) {
  if (!slateDate) return false
  const today = localDate(now, slateZone())
  return today != null && today > slateDate && today <= addDays(slateDate, SV_NO_KICKOFF_DAYS)
}

/** { hg, ag } from a finished match page, else null. @param {unknown} html */
export function parseSoccerVitalFinal(html) {
  const m = /<div class="resultitle">\s*(\d{1,2})\s*-\s*(\d{1,2})\s*<\/div>\s*<div class="timeresult">\s*FT\s*<\/div>/.exec(String(html))
  return m ? { hg: Number(m[1]), ag: Number(m[2]) } : null
}

const SV_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/**
 * The match date a SoccerVital match page states in its title ("… Match Preview - Monday 14th
 * December 2026 - Poland Ekstraklasa"), as YYYY-MM-DD, else null. A page keeps its address when
 * the match is moved, and the title then names the new date (live 2026-12-13: Piast Gliwice v
 * Zaglebie Lubin, listed for 12 Dec, now "Monday 14th December 2026").
 * @param {unknown} html
 * @returns {string | null}
 */
export function parseSoccerVitalDate(html) {
  const title = /<title>([^<]*)<\/title>/i.exec(String(html))?.[1] ?? ''
  const m = /\b(\d{1,2})(?:st|nd|rd|th)\s+([A-Za-z]+)\s+(\d{4})\b/.exec(title)
  if (!m) return null
  const month = SV_MONTHS.indexOf(m[2].toLowerCase())
  if (month < 0) return null
  const d = new Date(Date.UTC(Number(m[3]), month, Number(m[1])))
  return d.getUTCDate() === Number(m[1]) ? d.toISOString().slice(0, 10) : null
}

/**
 * Final scores for `slate`'s unsettled football matches with a SoccerVital page:
 * [{ home, away, hg, ag, date }] in the slate's own team names. Uses and decrements
 * `budget.left` per page fetched; a failed fetch is skipped (tried again next run). A page
 * whose title dates the match after the day it was due marks the match postponed (`m.postponed`,
 * with the new date); `moved` collects those matches. The page is still read on later runs, for a
 * date moved again; its score is never used.
 * @param {SrSlate | null | undefined} slate
 * @param {{ fetchHtml?: (url: string) => Promise<string>, now?: Date, budget?: { left: number },
 *   log?: (msg: string) => void, moved?: SrMatch[] }} [opts]
 * @returns {Promise<SrFinal[]>}
 */
export async function soccerVitalFinals(slate, { fetchHtml = undefined, now = new Date(), budget = { left: SV_PAGES_PER_RUN }, log = () => {}, moved = [] } = {}) {
  /** @type {SrFinal[]} */
  const out = []
  for (const sport of slate?.sports ?? []) {
    if (sport.key !== 'football') continue
    for (const m of sport.matches ?? []) {
      if (m.result) continue
      if (m.kickoffUtc) {
        if (now.getTime() - Date.parse(m.kickoffUtc) < SV_SETTLE_AFTER_MS) continue
        // A page that never says FT (extra time, abandoned) was read every run for as long as the
        // slate was kept (live 2026-12-15: two Costa Rica games of 13 Dec, oldest slate first, so
        // such pages would in time use up the run's budget). Read for SV_NO_KICKOFF_DAYS days after
        // kick-off, or after the later date SoccerVital moved the match to.
        const moved = m.postponed?.source === 'SoccerVital' ? Date.parse(`${m.postponed.rescheduledTo}T23:59:59Z`) : NaN
        const from = Math.max(Date.parse(m.kickoffUtc), Number.isFinite(moved) ? moved : -Infinity)
        if (now.getTime() - from > SV_NO_KICKOFF_DAYS * 86_400_000) continue
      } else if (!slateDayOver(slate?.slateDate, now)) continue
      const page = (m.tips ?? []).find((t) => t.source === 'sv' && SV_PAGE.test(t.sourceUrl ?? ''))?.sourceUrl
      if (!page) continue
      // Checked only for a match with a page to read, so a run's deadline (settle.mjs
      // deadlineBudget) is reported as cutting this loop short only when it did.
      if (budget.left <= 0) return out
      budget.left--
      try {
        if (!fetchHtml) throw new Error('no fetchHtml given')
        const html = await fetchHtml(page)
        const final = parseSoccerVitalFinal(html)
        const due = m.kickoffUtc ? m.kickoffUtc.slice(0, 10) : slate?.slateDate
        // Near midnight UTC the title's day may be the next one in another zone: only a
        // move of two days or more counts then.
        const hour = m.kickoffUtc ? Number(m.kickoffUtc.slice(11, 13)) : 12
        const after = due && (hour >= 22 || hour < 2) ? addDays(due, 1) : due
        const to = parseSoccerVitalDate(html)
        if (to && after && to > after && m.postponed?.rescheduledTo !== to) {
          m.postponed = { source: 'SoccerVital', rescheduledTo: to, checkedAt: now.toISOString() }
          moved.push(m)
        }
        // A moved match stays ungraded (iteration 200): its score is another day's, and would carry this slate's date.
        if (final && !m.postponed) out.push({ home: m.home, away: m.away, ...final, date: slate?.slateDate })
      } catch (e) {
        log(`[settle] SoccerVital ${page}: ${/** @type {Error} */ (e).message}`)
      }
    }
  }
  return out
}
