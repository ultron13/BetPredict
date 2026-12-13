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
import { sameFixture } from '../../shared/identity.mjs'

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

/**
 * [{ home, away, competition }] for the matches a Statarea date page marks postponed: the
 * result cell then holds "post" and the score "-:-" (live 2026-12-13: FC Gutersloh v FC Koln II
 * and Stranraer v Forfar Athletic on 12 Dec, whose tips otherwise stay pending for good). Any
 * competition: a postponement does not depend on extra time.
 */
export function parseStatareaPostponed(html) {
  const out = []
  for (const block of String(html).split("<div class='competition").slice(1)) {
    const competition = text(/<div class='name'>([^<]+)<\/div>/.exec(block)?.[1] ?? '')
    for (const row of block.split("<div class='cmatch'>").slice(1)) {
      if (!/<div class='result'><div class='cancel'>\s*post\s*<\/div>/i.test(row)) continue
      const teams = /<div class='teams'><a [^>]*>([^<]+)<\/a> - <a [^>]*>([^<]+)<\/a>/.exec(row)
      if (teams) out.push({ home: text(teams[1]), away: text(teams[2]), competition })
    }
  }
  return out
}

/**
 * Mark the slate's unsettled football matches that a date page of the same day lists as
 * postponed: `m.postponed = { source, competition, checkedAt }`. Nothing is graded: the tips
 * stay unsettled (a postponed match may be replayed, and how its tips settle is a bookmaker's
 * rule), but the match no longer reads as awaiting a result. Returns how many were marked.
 */
export function markPostponed(slate, postponed, checkedAt = new Date().toISOString()) {
  let n = 0
  const day = postponed.filter((p) => p.date === slate?.slateDate)
  if (!day.length) return 0
  for (const sp of slate.sports ?? []) {
    if (sp.key !== 'football') continue
    for (const m of sp.matches ?? []) {
      if (m.result || m.postponed) continue
      const p = day.find((x) => sameFixture({ home: m.home, away: m.away }, { home: x.home, away: x.away }) === 'same')
      if (!p) continue
      m.postponed = { source: 'Statarea', competition: p.competition || null, checkedAt }
      n++
    }
  }
  return n
}

const hasOpenTip = (s) => (s?.sports ?? []).some((sp) => sp.key === 'football' && (sp.matches ?? []).some((m) => !m.result && isTipped(m)))

/**
 * Scores for the slates whose local day is over (up to STATAREA_RESULT_DAYS days back) and that
 * still have an unsettled tipped football match; each dated by its slate.
 */
export async function statareaFinals(slates, opts) {
  return (await statareaPages(slates, opts)).finals
}

/** The same date pages read once: their final scores and their postponed matches, each dated by its slate. */
export async function statareaPages(slates, { fetchHtml, now = new Date(), log = (..._args) => {} }) {
  const today = localDate(now, slateZone())
  const finals = []
  const postponed = []
  for (const s of slates) {
    const d = s?.slateDate
    if (!d || !(today > d && today <= addDays(d, STATAREA_RESULT_DAYS)) || !hasOpenTip(s)) continue
    const url = `${STATAREA_URL}/date/${d}`
    try {
      const html = await fetchHtml(url)
      for (const r of parseStatareaFinals(html)) finals.push({ ...r, date: d })
      for (const r of parseStatareaPostponed(html)) postponed.push({ ...r, date: d })
    } catch (e) {
      log(`[settle] Statarea ${url}: ${e.message}`)
    }
  }
  return { finals, postponed }
}
