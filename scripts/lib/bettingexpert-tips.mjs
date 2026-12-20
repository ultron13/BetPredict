// bettingexpert's tipsters as an expert source (`bet`). The fixture lists BetPredict already
// reads (`bettingexpert`, scripts/lib/providers.mjs) show each match's tip count; a match page
// carries its community tips: each tipster's pick ("TNS -0.75 (AH)"), the price they quoted,
// their bookmaker and their published record. The page also lists other matches' tips, so
// only records whose event is the page's own match are read.
//
// Every market is kept. A pick is written in the app's vocabulary where the app knows the
// market (match result, totals, both teams to score, Asian and European handicap, draw no bet,
// double chance); any other market keeps the site's own label under "Other (<code>)", which
// settlement never mistakes for a result or a total. Where tipsters disagree within a market,
// the pick most of them backed is kept and a tie keeps none: one pick per market, as for every
// other source.
//
// The pages embed their data as a JSON string inside a script (Next.js), so quotes arrive
// escaped (\"); each record is cut out, unescaped and parsed.
import { getHtml, pool } from './http.mjs'
import { BASE } from './providers.mjs'
import { normName as norm } from '../../shared/predictions.mjs'
import { logger } from '../../shared/logger.mjs'

/**
 * @typedef {{ tipId: string, slug: string, label: string, code: string, line: number | null, odds: number | null,
 *   home: string, away: string, tipster: string, tipsterYield: number | null }} BeRecord one tipster's tip as published
 * @typedef {{ source: 'bet', market: string, pick: string, odds: number | null, oddsKind: 'quoted' | null,
 *   confidence: null, sourceUrl: string, note: string, period?: 'regulation', overtimeMargin?: number }} BeTip
 * @typedef {{ sport: string, home: string, away: string, link: string, tips: BeTip[] }} BeEntry
 * @typedef {{ status: 'ok' | 'empty' | 'error', count: number, error?: string, at: string, listed: number }} BeReport
 */

/** Match pages read per run, busiest first: about 10 s at 4 at a time, inside the fetch's time limit. */
export const BET_MAX_PAGES = 40
const CONCURRENCY = 4

/** The over/under market for a stated unit; a total with no unit takes the sport's own. */
const TOTAL_BY_UNIT = /** @type {Record<string, string>} */ ({ goals: 'Total Goals', points: 'Total Points', runs: 'Total Runs' })
const TOTAL_BY_SPORT = /** @type {Record<string, string>} */ ({
  football: 'Total Goals', handball: 'Total Goals', 'ice-hockey': 'Total Goals',
  basketball: 'Total Points', 'american-football': 'Total Points', baseball: 'Total Runs', cricket: 'Total Runs',
})

/** The page's embedded data with one level of string escaping removed. @param {string} html */
const unescaped = (html) => html.replace(/\\(["\\])/g, '$1')

/**
 * The tip count the fixture list shows for each match: slug → count.
 * @param {string} html a sport's list page @param {string} sport its key
 * @returns {Map<string, number>}
 */
export function parseTipCounts(html, sport) {
  /** @type {Map<string, number>} */
  const out = new Map()
  const re = new RegExp(`"slug":"${sport}/([a-z0-9-]+-vs-[a-z0-9-]+)"[^{}]*?"tipCount":(\\d+)`, 'g')
  for (const m of unescaped(html).matchAll(re)) out.set(m[1], Math.max(out.get(m[1]) ?? 0, Number(m[2])))
  return out
}

/**
 * The object literal starting at `start` (up to its matching closing brace), or null.
 * @param {string} text @param {number} start
 */
function objectAt(text, start) {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1)
  }
  return null
}

/** @param {unknown} v @returns {Record<string, unknown>} */
const rec = (v) => (v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v) : {})
/** @param {unknown} v */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** @param {unknown} v */
const str = (v) => (typeof v === 'string' ? v.trim() : '')

/**
 * Every community tip on a page (its own match's and others'), once each.
 * @param {string} html
 * @returns {BeRecord[]}
 */
export function parseTipRecords(html) {
  const text = unescaped(html)
  /** @type {Map<string, BeRecord>} */
  const out = new Map()
  for (const m of text.matchAll(/"tipId":/g)) {
    const start = text.lastIndexOf('{"_id":', m.index)
    const raw = start === -1 ? null : objectAt(text, start)
    if (!raw) continue
    /** @type {Record<string, unknown>} */
    let o
    try { o = rec(JSON.parse(raw)) } catch { continue }
    if (o.isDeleted === true || o.isApproved === false) continue
    const tipId = String(o.tipId ?? '')
    const slug = str(rec(o.event).slug)
    const oneliner = str(o.oneliner)
    const match = rec(o.match)
    const home = str(rec(match.home).name)
    const away = str(rec(match.away).name)
    if (!tipId || !slug || !oneliner || !home || !away || out.has(tipId)) continue
    const coded = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(oneliner)
    const bet = rec(o.bet)
    const odds = num(bet.odds)
    const user = rec(o.user)
    out.set(tipId, {
      tipId, slug, home, away,
      label: coded ? coded[1].trim() : oneliner,
      code: coded ? coded[2].trim().toUpperCase() : '',
      line: num(bet.handicap),
      odds: odds != null && odds > 1 && odds < 1000 ? odds : null,
      tipster: str(user.username) || str(user.name) || 'a tipster',
      tipsterYield: num(rec(user.stats).yield),
    })
  }
  return [...out.values()]
}

/** A line as written in a pick ("-1.75", "+1.5", "0"). @param {number} n */
const signed = (n) => (n > 0 ? `+${n}` : String(n))

/**
 * Whether a tip is decided in regulation (ordinary) time only, without overtime or a shootout:
 * a total written "in ordinary time", a three-way (1X2) result in a sport with overtime, and
 * every ice-hockey result (its "to win" may be the three-way regulation market). The results
 * feeds give final scores, overtime included, so such tips are graded only where the final
 * score settles them either way (shared/predictions.mjs regulationGrade).
 * @param {BeRecord} r @param {string} sport @param {string} market
 * @returns {{ period?: 'regulation', overtimeMargin?: number }}
 */
export function periodOf(r, sport, market) {
  // Ice hockey's overtime and shootout end the game by one goal, so a wider final margin was
  // reached in regulation; basketball's overtime can end by any margin.
  const hockey = sport === 'ice-hockey' ? { overtimeMargin: 1 } : {}
  if (/\bin ordinary time$/i.test(r.label)) return { period: 'regulation', ...hockey }
  if (market === 'Match Result' && (sport === 'ice-hockey' || (OVERTIME_SPORTS.has(sport) && r.code === '1X2'))) return { period: 'regulation', ...hockey }
  return {}
}
/** Sports whose games can go to overtime (or a shootout) after regulation time. */
const OVERTIME_SPORTS = new Set(['ice-hockey', 'basketball', 'american-football', 'handball'])

/**
 * One record as a market and pick in the app's vocabulary.
 * @param {BeRecord} r @param {string} sport
 * @returns {{ market: string, pick: string }}
 */
export function marketOf(r, sport) {
  const { label, code } = r
  const result = code === '' || code === '1X2'
  if (code === 'AH') {
    const team = label.replace(/\s*[+-]?\d+(?:\.\d+)?$/, '').trim()
    if (team && r.line != null) return { market: 'Asian Handicap', pick: `${team} ${signed(r.line)}` }
  }
  if (code === 'EH') return { market: 'European Handicap', pick: label }
  const dnb = /^(.+?)(?: to win)?\s+draw no bet$/i.exec(label)
  if (code === 'DNB' || dnb) return { market: 'Draw No Bet', pick: dnb ? dnb[1].trim() : label.replace(/\s+to win$/i, '') }
  if (code === 'DC') return { market: 'Double Chance', pick: label }
  if (result && /^draw$/i.test(label)) return { market: 'Match Result', pick: 'Draw' }
  const win = /^(.+?) to win$/i.exec(label)
  if (result && win) return { market: 'Match Result', pick: `${win[1]} to win` }
  const total = /^(over|under) (\d+(?:\.\d+)?)(?: (goals|points|runs))?(?: in (?:ordinary time|full event))?$/i.exec(label)
  if (total && (code === '' || code === 'OU')) {
    const market = total[3] ? TOTAL_BY_UNIT[total[3].toLowerCase()] : TOTAL_BY_SPORT[sport]
    if (market) return { market, pick: `${total[1][0].toUpperCase()}${total[1].slice(1).toLowerCase()} ${total[2]}` }
  }
  const btts = /^both teams (?:to )?score\W*(yes|no)$/i.exec(label)
  if (btts && sport === 'football') return { market: 'Both Teams To Score', pick: btts[1][0].toUpperCase() + btts[1].slice(1).toLowerCase() }
  return { market: code ? `Other (${code})` : 'Other', pick: label }
}

/** The median of a list of prices, to 2 dp, or null. @param {number[]} xs */
function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length / 2
  const v = s.length % 2 ? s[Math.floor(mid)] : (s[mid - 1] + s[mid]) / 2
  return Math.round(v * 100) / 100
}

/** @param {BeRecord} r */
const who = (r) => (r.tipsterYield == null ? r.tipster : `${r.tipster} (yield ${r.tipsterYield > 0 ? '+' : ''}${Math.round(r.tipsterYield * 10) / 10} %)`)

/**
 * The tips one match page yields for its own match: one pick per market, the one most of
 * its tipsters backed (a tie keeps none).
 * @param {string} html @param {string} sport @param {string} slug the match's slug
 * @returns {{ home: string, away: string, tips: BeTip[] } | null}
 */
export function tipsFromPage(html, sport, slug) {
  const link = `${BASE}/${sport}/${slug}`
  const records = parseTipRecords(html).filter((r) => r.slug === `${sport}/${slug}`)
  if (!records.length) return null
  /** @type {Map<string, Map<string, BeRecord[]>>} market (and period) → pick → its tipsters */
  const byMarket = new Map()
  for (const r of records) {
    const { market, pick } = marketOf(r, sport)
    // A regulation-time pick is another bet from the full-event one in the same market.
    const key = `${market}\u0000${periodOf(r, sport, market).period ?? ''}`
    const picks = byMarket.get(key) ?? new Map()
    byMarket.set(key, picks)
    picks.set(pick, [...(picks.get(pick) ?? []), r])
  }
  /** @type {BeTip[]} */
  const tips = []
  for (const [key, picks] of byMarket) {
    const market = key.split('\u0000')[0]
    const ranked = [...picks].sort((a, b) => b[1].length - a[1].length)
    if (ranked.length > 1 && ranked[0][1].length === ranked[1][1].length) continue
    const [pick, backers] = ranked[0]
    const odds = median(backers.flatMap((r) => (r.odds == null ? [] : [r.odds])))
    const others = ranked.slice(1).reduce((s, [, rs]) => s + rs.length, 0)
    const period = periodOf(backers[0], sport, market)
    tips.push({
      source: 'bet', market, pick, odds, oddsKind: odds == null ? null : 'quoted', confidence: null, sourceUrl: link,
      note: `${backers.length === 1 ? 'Tipster' : `${backers.length} tipsters`}: ${backers.map(who).join(', ')}` +
        `${backers.length > 1 && odds != null ? '; median quoted price' : ''}${others ? `; ${others} other tipster${others === 1 ? '' : 's'} picked otherwise in this market` : ''}` +
        `${period.period ? '. Regulation time only: overtime does not count' : ''}`,
      ...period,
    })
  }
  return { home: records[0].home, away: records[0].away, tips }
}

/**
 * Read the tipsters' picks for the slate's fixtures that have tips.
 * @param {Record<string, Map<string, number>>} tipCounts by sport key: slug → tip count, from the list pages
 * @param {{ fetchHtml?: (url: string) => Promise<string>, max?: number }} [options]
 * @returns {Promise<{ map: Map<string, BeEntry>, report: BeReport }>}
 */
export async function scrapeBettingexpertTips(tipCounts, { fetchHtml = getHtml, max = BET_MAX_PAGES } = {}) {
  /** @type {Map<string, BeEntry>} */
  const map = new Map()
  const wanted = Object.entries(tipCounts)
    .flatMap(([sport, counts]) => [...counts].filter(([, n]) => n > 0).map(([slug, n]) => ({ sport, slug, n })))
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
  let failed = 0
  /** @type {string | undefined} */
  let lastError
  await pool(wanted, CONCURRENCY, async ({ sport, slug }) => {
    const link = `${BASE}/${sport}/${slug}`
    try {
      const page = tipsFromPage(await fetchHtml(link), sport, slug)
      if (!page?.tips.length) return
      map.set(`${sport}|${norm(page.home)}|${norm(page.away)}`, { sport, home: page.home, away: page.away, link, tips: page.tips })
    } catch (e) {
      failed++
      lastError = /** @type {Error} */ (e).message
    }
  })
  const allFailed = wanted.length > 0 && failed === wanted.length
  const tips = [...map.values()].reduce((s, e) => s + e.tips.length, 0)
  logger(allFailed ? 'warn' : 'info', allFailed ? 'source_failed' : 'source_fetched', { source: 'bettingexpert-tips', pages: wanted.length, failed, matches: map.size, tips, ...(lastError ? { error: lastError } : {}) })
  return {
    map,
    report: {
      status: allFailed ? 'error' : map.size ? 'ok' : 'empty', count: map.size, listed: wanted.length, at: new Date().toISOString(),
      ...(allFailed ? { error: String(lastError).slice(0, 200) } : {}),
    },
  }
}
