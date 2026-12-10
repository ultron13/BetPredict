// Final scores from SoccerVital match pages (I-15). The tipped matches that football-data.org's
// free plan does not cover (I-03: "no result source") stayed pending for ever. SoccerVital
// (a source the user switched on, I-14) publishes each match on its own page, and once the
// match is over that page states the score with "FT" ("6 - 1" / "FT"). Settlement reads the
// page of an unsettled football match that carries a SoccerVital tip, from 2 h 15 min after
// kick-off, a bounded number of pages per run, one at a time. A page without "FT" (not
// started, half time, abandoned, after extra time) settles nothing.

import { localDate, slateZone, addDays } from '../../shared/dates.mjs'

export const SV_PAGE = /^https:\/\/www\.soccervital\.com\/[^/?#]+\.html$/
export const SV_SETTLE_AFTER_MS = 135 * 60_000 // 90 min + half time + stoppage, with margin
export const SV_PAGES_PER_RUN = 40
// I-24: many SoccerVital tips carry no kick-off time, and their pages were never read. Such a
// match is read once its slate's local day is over (it was due that day), for this many days;
// after that a page that never said FT (postponed, abandoned) stops using the budget.
export const SV_NO_KICKOFF_DAYS = 3

/** True from the end of the slate's local day until SV_NO_KICKOFF_DAYS days later. */
function slateDayOver(slateDate, now) {
  if (!slateDate) return false
  const today = localDate(now, slateZone())
  return today > slateDate && today <= addDays(slateDate, SV_NO_KICKOFF_DAYS)
}

/** { hg, ag } from a finished match page, else null. */
export function parseSoccerVitalFinal(html) {
  const m = /<div class="resultitle">\s*(\d{1,2})\s*-\s*(\d{1,2})\s*<\/div>\s*<div class="timeresult">\s*FT\s*<\/div>/.exec(String(html))
  return m ? { hg: Number(m[1]), ag: Number(m[2]) } : null
}

/**
 * Final scores for `slate`'s unsettled football matches with a SoccerVital page:
 * [{ home, away, hg, ag, date }] in the slate's own team names. Uses and decrements
 * `budget.left` per page fetched; a failed fetch is skipped (tried again next run).
 */
export async function soccerVitalFinals(slate, { fetchHtml = undefined, now = new Date(), budget = { left: SV_PAGES_PER_RUN }, log = (..._args) => {} } = {}) {
  const out = []
  for (const sport of slate?.sports ?? []) {
    if (sport.key !== 'football') continue
    for (const m of sport.matches ?? []) {
      if (budget.left <= 0) return out
      if (m.result) continue
      if (m.kickoffUtc) {
        if (now.getTime() - Date.parse(m.kickoffUtc) < SV_SETTLE_AFTER_MS) continue
      } else if (!slateDayOver(slate?.slateDate, now)) continue
      const page = (m.tips ?? []).find((t) => t.source === 'sv' && SV_PAGE.test(t.sourceUrl ?? ''))?.sourceUrl
      if (!page) continue
      budget.left--
      try {
        const final = parseSoccerVitalFinal(await fetchHtml(page))
        if (final) out.push({ home: m.home, away: m.away, ...final, date: slate.slateDate })
      } catch (e) {
        log(`[settle] SoccerVital ${page}: ${e.message}`)
      }
    }
  }
  return out
}
