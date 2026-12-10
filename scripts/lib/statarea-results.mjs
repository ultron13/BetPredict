// Final scores from Statarea date pages (I-24). Statarea (www.statarea.com) is already a tip
// source (I-04). Rechecked 2026-12-11: robots.txt is "User-agent: * Allow: /", and the terms
// forbid only sharing or reproducing *purchased* information; nothing on automated access.
// Its page for a past date (/predictions/date/YYYY-MM-DD) shows each match it tipped with the
// score ("3:3") but no status: not whether the match went to extra time, and a postponed
// match simply has no score. So:
// - a page is read only once the slate's local day is over (never a live or half-time
//   score), for STATAREA_RESULT_DAYS days, one request per date;
// - only an "N:N" score is taken, so a match without one settles nothing;
// - competitions where a tie can go to extra time (cups, knockouts, play-offs) are skipped,
//   because the page would not say whether the score is after 90 minutes.
import { localDate, slateZone, addDays } from '../../shared/dates.mjs'
import { EXTRA_TIME_POSSIBLE, isTipped } from '../../shared/coverage.mjs'
import { STATAREA_URL } from './providers.mjs'

export { EXTRA_TIME_POSSIBLE }
export const STATAREA_RESULT_DAYS = 3

/**
 * Off unless STATAREA_RESULTS=1. The page states no match status (finished, abandoned), and
 * the I-24 rule asks for a finished status, so using it is the owner's decision.
 */
export const statareaEnabled = (env = process.env) => env.STATAREA_RESULTS === '1'

const text = (s) => s.replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').trim()

/** [{ home, away, hg, ag, competition }] from a Statarea date page, league matches only. */
export function parseStatareaFinals(html) {
  const out = []
  for (const block of String(html).split("<div class='competition").slice(1)) {
    const competition = text(/<div class='name'>([^<]+)<\/div>/.exec(block)?.[1] ?? '')
    if (!competition || EXTRA_TIME_POSSIBLE.test(competition)) continue
    for (const row of block.split("<div class='cmatch'>").slice(1)) {
      const score = /<div class='result'><a [^>]*class='goals'>(\d{1,2}):(\d{1,2})<\/a><\/div>/.exec(row)
      const teams = /<div class='teams'><a [^>]*>([^<]+)<\/a> - <a [^>]*>([^<]+)<\/a>/.exec(row)
      if (!score || !teams) continue
      out.push({ home: text(teams[1]), away: text(teams[2]), hg: Number(score[1]), ag: Number(score[2]), competition })
    }
  }
  return out
}

const hasOpenTip = (s) => (s?.sports ?? []).some((sp) => sp.key === 'football' && (sp.matches ?? []).some((m) => !m.result && isTipped(m)))

/**
 * Scores for the slates whose local day is over (up to STATAREA_RESULT_DAYS days back) and that
 * still have an unsettled tipped football match; each dated by its slate.
 */
export async function statareaFinals(slates, { fetchHtml, now = new Date(), log = (..._args) => {} }) {
  const today = localDate(now, slateZone())
  const out = []
  for (const s of slates) {
    const d = s?.slateDate
    if (!d || !(today > d && today <= addDays(d, STATAREA_RESULT_DAYS)) || !hasOpenTip(s)) continue
    const url = `${STATAREA_URL}/date/${d}`
    try {
      for (const r of parseStatareaFinals(await fetchHtml(url))) out.push({ ...r, date: d })
    } catch (e) {
      log(`[settle] Statarea ${url}: ${e.message}`)
    }
  }
  return out
}
