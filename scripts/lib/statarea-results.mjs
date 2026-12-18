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
import { localDate, slateZone, addDays, zonedToUtc } from '../../shared/dates.mjs'
import { EXTRA_TIME_POSSIBLE, isTipped } from '../../shared/coverage.mjs'
import { STATAREA_URL, parseStatareaPostponed, statareaZone, statareaPageDates } from './providers.mjs'
import { sameFixture } from '../../shared/identity.mjs'

/**
 * @typedef {import('./soccervital-results.mjs').SrSlate} SrSlate
 * @typedef {{ home: string, away: string, hg: number, ag: number, competition: string, time?: string | null }} StatareaFinal
 * @typedef {{ home: string, away: string, competition: string, abandoned?: boolean, date: string }} StatareaPostponed
 */

export { EXTRA_TIME_POSSIBLE, parseStatareaPostponed }
export const STATAREA_RESULT_DAYS = 3

/**
 * Off unless STATAREA_RESULTS=1. The page states no match status (finished, abandoned), and
 * the I-24 rule asks for a finished status, so using it is the owner's decision.
 */
export const statareaEnabled = (env = process.env) => env.STATAREA_RESULTS === '1'

const text = (/** @type {string} */ s) => s.replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').trim()

/**
 * [{ home, away, hg, ag, competition }] from a Statarea date page, league matches only.
 * @param {unknown} html
 * @returns {StatareaFinal[]}
 */
export function parseStatareaFinals(html, { withTime = false } = {}) {
  /** @type {StatareaFinal[]} */
  const out = []
  for (const block of String(html).split("<div class='competition").slice(1)) {
    const competition = text(/<div class='name'>([^<]+)<\/div>/.exec(block)?.[1] ?? '')
    if (!competition || EXTRA_TIME_POSSIBLE.test(competition)) continue
    for (const row of block.split("<div class='cmatch'>").slice(1)) {
      const score = /<div class='result'><a [^>]*class='goals'>(\d{1,2}):(\d{1,2})<\/a><\/div>/.exec(row)
      const teams = /<div class='teams'><a [^>]*>([^<]+)<\/a> - <a [^>]*>([^<]+)<\/a>/.exec(row)
      if (!score || !teams) continue
      const time = withTime ? /<div class='time'>(\d{2}:\d{2})<\/div>/.exec(row)?.[1] ?? null : undefined
      out.push({ home: text(teams[1]), away: text(teams[2]), hg: Number(score[1]), ag: Number(score[2]), competition, ...(withTime ? { time } : {}) })
    }
  }
  return out
}

/**
 * Mark the slate's unsettled football matches that a date page of the same day lists as
 * postponed or abandoned: `m.postponed = { source, competition, abandoned?, checkedAt }`. Nothing is graded: the tips
 * stay unsettled (a postponed match may be replayed, and how its tips settle is a bookmaker's
 * rule), but the match no longer reads as awaiting a result. Returns how many were marked.
 * @param {SrSlate | null | undefined} slate
 * @param {Array<{ home: string, away: string, competition?: string, abandoned?: boolean, date?: string }>} postponed
 */
export function markPostponed(slate, postponed, checkedAt = new Date().toISOString()) {
  let n = 0
  const day = postponed.filter((p) => p.date === slate?.slateDate)
  if (!day.length) return 0
  for (const sp of slate?.sports ?? []) {
    if (sp.key !== 'football') continue
    for (const m of sp.matches ?? []) {
      if (m.result || m.postponed) continue
      const p = day.find((x) => sameFixture({ home: m.home, away: m.away }, { home: x.home, away: x.away }) === 'same')
      if (!p) continue
      m.postponed = { source: 'Statarea', competition: p.competition || null, ...(p.abandoned ? { abandoned: true } : {}), checkedAt }
      n++
    }
  }
  return n
}

const hasOpenTip = (/** @type {SrSlate | null | undefined} */ s) => (s?.sports ?? []).some((sp) => sp.key === 'football' && (sp.matches ?? []).some((m) => !m.result && isTipped(/** @type {import('../../shared/coverage.mjs').CovMatch} */ (m))))

/**
 * Scores for the slates whose local day is over (up to STATAREA_RESULT_DAYS days back) and that
 * still have an unsettled tipped football match; each dated by its slate.
 * @param {Array<SrSlate | null | undefined>} slates
 * @param {StatareaOptions} opts
 */
export async function statareaFinals(slates, opts) {
  return (await statareaPages(slates, opts)).finals
}

/**
 * The same date pages read once: their final scores and their postponed matches, each dated by its slate.
 * @typedef {{ fetchHtml: (url: string) => Promise<string>, now?: Date, log?: (msg: string) => void }} StatareaOptions
 * @param {Array<SrSlate | null | undefined>} slates
 * @param {StatareaOptions} opts
 */
export async function statareaPages(slates, { fetchHtml, now = new Date(), log = () => {} }) {
  const today = localDate(now, slateZone())
  /** @type {Array<Omit<StatareaFinal, 'time'> & { date: string }>} */
  const finals = []
  /** @type {StatareaPostponed[]} */
  const postponed = []
  for (const s of slates) {
    const d = s?.slateDate
    if (!d || !today || !(today > d && today <= addDays(d, STATAREA_RESULT_DAYS)) || !hasOpenTip(s)) continue
    // The page is dated in the visitor's zone (production: New York): read every page that
    // covers the slate's day, and keep the rows whose start falls on it (2026-12-13).
    /** @type {string | null} */
    let zone = null
    const seen = new Set()
    const read = async (/** @type {string} */ pd) => {
      const url = `${STATAREA_URL}/date/${pd}`
      try {
        const html = await fetchHtml(url)
        const z = (zone ??= statareaZone(html))
        const onSlate = (/** @type {{ time?: string | null }} */ r) => {
          if (!z) return pd === d
          const k = r.time ? zonedToUtc(pd, r.time, z) : null
          return k ? localDate(new Date(k), slateZone()) === d : pd === d
        }
        for (const r of parseStatareaFinals(html, { withTime: true })) {
          const key = `${r.home}|${r.away}`
          if (!onSlate(r) || seen.has(key)) continue
          seen.add(key)
          const { time: _t, ...rest } = r
          finals.push({ ...rest, date: d })
        }
        for (const r of parseStatareaPostponed(html, { withTime: true })) {
          if (!onSlate(r)) continue
          const { time: _t, ...rest } = r
          postponed.push({ ...rest, date: d })
        }
      } catch (e) {
        log(`[settle] Statarea ${url}: ${/** @type {Error} */ (e).message}`)
      }
    }
    await read(d)
    for (const pd of statareaPageDates(d, zone)) if (pd !== d) await read(pd)
  }
  return { finals, postponed }
}
