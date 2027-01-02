// Source parsers and scrapers. Each scraper returns { map, report } where `report`
// is a truthful integration record ({ status, count, error }) that ends up in the
// slate's `ingest` block and on the Data Sources page.
//
// Provenance rules (schema v2): only numbers a source actually published are kept.
// Scraped verdicts carry no odds/confidence unless the article quoted them; quoted
// prices are tagged oddsKind 'quoted', bookmaker prices 'bookmaker', model prices
// 'model-fair'.
import { footballModelForecast } from './models/football-model.mjs'
import { getHtml, pool } from './http.mjs'
import { logger } from '../../shared/logger.mjs'
import { normName as norm, plainTotal, questionTip } from '../../shared/predictions.mjs'
import { demargin } from '../../shared/odds.mjs'
import { ratingMethod } from '../../shared/ratings/index.mjs'
import { zonedToUtc, localDate, addDays, slateZone } from '../../shared/dates.mjs'

/**
 * @typedef {{ market: string, pick: string, odds: number | null, oddsKind: string | null, confidence: number | null, statedChance?: number }} ScrapedTip
 *   `statedChance`: the chance (0–1) the source itself gives its pick
 * @typedef {{ source: string, hg: number | null, ag: number | null, extra: ScrapedTip[], home: string, away: string,
 *   link: string, league?: string | null, kickoffUtc?: string, kickoff?: string, matchDate?: string }} ProviderEntry
 *   one source's verdict on a match, keyed by `normName(home)|normName(away)`
 * @typedef {{ status: 'ok' | 'empty' | 'error' | 'partial', count: number, error?: string, at: string,
 *   listed?: number, note?: string, ahead?: Record<string, number>, daysMissed?: string[] }} ProviderReport
 *   (listed and note: what a dated list held, e.g. SoccerVital; ahead: items per coming day; daysMissed: days not fully read)
 * @typedef {{ slug: string, home: string, away: string, kickoff: string, kickoffUtc?: string, league?: string, link: string }} Fixture
 * @typedef {{ key: string, name: string, icon: string, draws: boolean }} SportDef
 * @typedef {{ path: string, home: string, away: string }} ArticleLink
 */

export const BASE = 'https://www.bettingexpert.com'
export const MAX_PER_SPORT = 30

/** @type {SportDef[]} */
export const SPORTS = [
  { key: 'football',          name: 'Football',          icon: '⚽', draws: true },
  { key: 'basketball',        name: 'Basketball',        icon: '🏀', draws: false },
  { key: 'tennis',            name: 'Tennis',            icon: '🎾', draws: false },
  { key: 'ice-hockey',        name: 'Ice Hockey',        icon: '🏒', draws: true },
  { key: 'baseball',          name: 'Baseball',          icon: '⚾', draws: false },
  { key: 'american-football', name: 'American Football', icon: '🏈', draws: false },
  { key: 'cricket',           name: 'Cricket',           icon: '🏏', draws: false },
  { key: 'handball',          name: 'Handball',          icon: '🤾', draws: true },
  { key: 'volleyball',        name: 'Volleyball',        icon: '🏐', draws: false },
]

export const round2 = (/** @type {number} */ n) => Math.round(n * 100) / 100

// Numeric entities in any form (SportsMole: "Women&#039;s Champions League", 2026-12-15).
const fromCode = (/** @type {number} */ n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
export const decode = (/** @type {string} */ s) =>
  s.replace(/&#(\d+);/g, (_, /** @type {string} */ d) => fromCode(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, /** @type {string} */ h) => fromCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()

/** @returns {ProviderReport} */
const report = (/** @type {number} */ count, /** @type {unknown} */ error = undefined) => ({
  status: error ? 'error' : count ? 'ok' : 'empty',
  count,
  ...(error ? { error: String(error).slice(0, 200) } : {}),
  at: new Date().toISOString(),
})

// ---------- bettingexpert fixtures ----------

/**
 * bettingexpert (a Danish site) shows Danish wall-clock times and writes the same clock with a
 * "Z" in its schema blocks. Checked 2026-12-13 against football-data.org's schedule: all six
 * covered games, list and schema alike, were exactly an hour late read as UTC (Arsenal v
 * Bournemouth "15:00", official 14:00 UTC). Read both in this zone.
 */
export const BETTINGEXPERT_TZ = 'Europe/Copenhagen'
const beClock = (/** @type {string} */ date, /** @type {string} */ clock) => zonedToUtc(date, clock, BETTINGEXPERT_TZ)
/** @param {unknown} startDate */
function beStart(startDate) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z)?$/.exec(String(startDate ?? ''))
  if (m) return beClock(m[1], m[2]) // a bare or "Z" clock: Danish time
  const t = Date.parse(String(startDate)) // an explicit offset is taken as written
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/**
 * schema.org SportsEvent blocks on a bettingexpert page, by match path: the UTC start time
 * and the competition. Only some fixtures carry one; the rest keep a bare local time.
 * @param {string} html
 */
export function parseEventSchemas(html) {
  /** @type {Map<string, { kickoffUtc: string | null, league: string | null, home: string | null, away: string | null }>} */
  const out = new Map()
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let j
    try { j = JSON.parse(m[1]) } catch { continue }
    if (j?.['@type'] !== 'SportsEvent' || typeof j.url !== 'string') continue
    let path
    try { path = new URL(j.url).pathname } catch { continue }
    const team = (/** @type {{ name?: unknown } | undefined} */ t) => (typeof t?.name === 'string' ? decode(t.name).trim().slice(0, 80) : null)
    out.set(path, {
      kickoffUtc: beStart(j.startDate),
      league: typeof j.organizer?.name === 'string' ? decode(j.organizer.name).slice(0, 80) : null,
      home: team(j.homeTeam),
      away: team(j.awayTeam),
    })
  }
  return out
}

/**
 * Date headings of a bettingexpert fixture list: [{ at, date: 'YYYY-MM-DD' }] in page order.
 * @param {string} html
 */
export function dateHeadings(html) {
  /** @type {Array<{ at: number, date: string }>} */
  const out = []
  for (const h of html.matchAll(/<h4[^>]*>\s*(?:[A-Za-z]+,\s*)?(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s*<\/h4>/g)) {
    const month = (MONTHS[/** @type {keyof typeof MONTHS} */ (h[2].slice(0, 3).toLowerCase())] ?? 0) - 1
    if (month < 0) continue
    out.push({ at: h.index ?? 0, date: `${h[3]}-${String(month + 1).padStart(2, '0')}-${h[1].padStart(2, '0')}` })
  }
  return out
}

/**
 * bettingexpert names a women's or youth game's teams without the qualifier ("Lazio",
 * "Sassuolo") and keeps it only in the link ("lazio-women-vs-sassuolo-women"). Without it the
 * game reads as, merges with and is settled as the men's first teams (live 2026-12-13: 26
 * such games, "Sassuolo v Lazio" beside the men's derby). Put it back on each name.
 */
const SIDE_MARK = /\b(women|womens|ladies|w|u\d{2})\b|\(w\)|femen|femin|frauen/i
/** @param {string} slug @param {string} name */
export function withSquad(slug, name) {
  const q = /^.+-(women|u\d{2})-vs-.+-(women|u\d{2})$/.exec(slug)
  if (!q || q[1] !== q[2] || !name || SIDE_MARK.test(name)) return name
  return `${name} ${q[1] === 'women' ? 'Women' : q[1].toUpperCase()}`
}

/**
 * Parse a bettingexpert sport landing page into a list of fixtures.
 * @param {string} html @param {string} sport
 * @returns {Fixture[]}
 */
export function parseFixtures(html, sport, max = MAX_PER_SPORT) {
  /** @type {Fixture[]} */
  const out = []
  const seen = new Set()
  const events = parseEventSchemas(html)
  // Each match is an <a href="/<sport>/<slug>"> … </a> block containing a kickoff
  // div (font-os …) and two team name divs (font-ms truncate …).
  const anchorRe = new RegExp(`href="/${sport}/([a-z0-9-]+)"([\\s\\S]{0,500}?)</a>`, 'g')
  // The list groups games under date headings ("Wednesday, 9 December 2026"); its clock
  // times equal the schema.org startDate of the same games (I-22), both in Danish time.
  const headings = dateHeadings(html)
  const dayAt = (/** @type {number} */ i) => { /** @type {string | null} */ let d = null; for (const h of headings) { if (h.at > i) break; d = h.date } return d }
  let m
  while ((m = anchorRe.exec(html)) !== null) {
    const slug = m[1]
    const block = m[2]
    if (seen.has(slug) || !/-vs-/.test(slug)) continue
    const timeMatch = block.match(/font-os[^>]*>([^<]+)</)
    const teams = [...block.matchAll(/font-ms truncate[^>]*>([^<]+)</g)].map((t) => decode(t[1]))
    if (teams.length < 2) continue
    const rawTime = timeMatch ? decode(timeMatch[1]) : ''
    seen.add(slug)
    const ev = events.get(`/${sport}/${slug}`)
    const clock = /^\d{1,2}:\d{2}$/.test(rawTime) ? rawTime : null
    const day = dayAt(m.index)
    const listed = clock && day ? beClock(day, clock.padStart(5, '0')) : null
    out.push({
      slug,
      home: withSquad(slug, teams[0]),
      away: withSquad(slug, teams[1]),
      kickoff: listed ? listed.slice(11, 16) : clock ?? 'TBD',
      // The heading the page shows the game under wins over its schema block (seen 2026-12-09:
      // a game listed under 9 Dec whose schema said 3 Mar 2027).
      ...(listed ?? ev?.kickoffUtc ? { kickoffUtc: /** @type {string} */ (listed ?? ev?.kickoffUtc) } : {}),
      ...(ev?.league ? { league: ev.league } : {}),
      link: `${BASE}/${sport}/${slug}`,
    })
    if (out.length >= max) break
  }
  // Featured matches use other card markup; their schema.org block names both teams and
  // the UTC start (the page shows the same clock time). They lead the list: they are the
  // day's main games, the ones expert sources preview.
  /** @type {Fixture[]} */
  const featured = []
  for (const [path, ev] of events) {
    const slug = path.split(`/${sport}/`)[1]
    if (!slug || slug.includes('/') || seen.has(slug) || !/-vs-/.test(slug) || !ev.home || !ev.away) continue
    seen.add(slug)
    featured.push({
      slug, home: withSquad(slug, ev.home), away: withSquad(slug, ev.away),
      kickoff: ev.kickoffUtc ? ev.kickoffUtc.slice(11, 16) : 'TBD',
      ...(ev.kickoffUtc ? { kickoffUtc: ev.kickoffUtc } : {}),
      ...(ev.league ? { league: ev.league } : {}),
      link: `${BASE}${path}`,
    })
  }
  return [...featured, ...out].slice(0, max)
}

// ---------- BetPredict Model ----------
// The earlier placeholder drew its probabilities from a hash of the fixture and date, so
// they carried no information (backlog A3, docs/research/ALGORITHMS_RESEARCH.md). Until a
// fitted model exists (A4 implied goals, A7 Dixon–Coles, A11 ratings) the model is
// unavailable: it publishes no probabilities and no tips, and the UI says so. The
// signature stays so a real model can be dispatched here by sport.
export const MODEL_UNAVAILABLE_REASON = "Still being tested. It gives chances only for leagues where tests show it beats bookmakers' prices, and none has passed yet."

/**
 * Model probabilities for a fixture. Football uses the published Dixon–Coles file (`model`,
 * from loadFootballModel) through its gate (M-12): only leagues where the model beat the
 * closing market, with a fresh fit and both teams matched. Everything else gets no
 * probabilities and the reason: for football the gate's, for other sports what the sport still
 * lacks (a verified rating method not yet fitted, A11, or none at all).
 * @param {{ league?: unknown, home?: unknown, away?: unknown }} fix
 * @param {{ key: string } | null | undefined} sport
 * @param {string} dateISO
 * @param {import('./models/football-model.mjs').FootballModel | null} [model]
 * @param {{ home: number, draw: number, away: number } | null} [marketProbs]
 */
export function modelPredict(fix, sport, dateISO, model = null, marketProbs = null) {
  if (sport?.key === 'football' && model) {
    const f = footballModelForecast(fix, model, dateISO, { marketProbs })
    if (f.probs) return { probs: f.probs, tips: [], status: 'ok', meta: f.meta }
    return { probs: null, tips: [], status: 'unavailable', reason: f.reason }
  }
  const r = ratingMethod(String(sport?.key))
  return { probs: null, tips: [], status: 'unavailable', reason: `${MODEL_UNAVAILABLE_REASON} ${r.reason}` }
}

// ---------- scraped verdict helpers ----------
// Club abbreviations a lower-case slug loses (2026-12-13: "Psv Eindhoven", "Kf Egnatia", "Fk
// Kauno Zalgiris", "Az Alkmaar", "As Monaco", "Vfb Stuttgart" on the live slates).
const UPPER_WORDS = new Set([
  'fc', 'sc', 'cf', 'afc', 'ac', 'usc', 'ucla', 'okc', 'lsu', 'smu', 'byu', 'tcu', 'vcu', 'unlv', 'uconn', 'lafc', 'psg', 'rb', 'tnt', 'uae', 'usa',
  'fk', 'kf', 'nk', 'sk', 'sv', 'bk', 'ik', 'if', 'as', 'ad', 'cd', 'ud', 'sd', 'sad', 'mk', 'az', 'psv', 'nec', 'agf', 'aik', 'hjk', 'ofi', 'aek', 'paok', 'cska', 'lask', 'ado', 'nac', 'vvv', 'rkc', 'pec', 'tsv', 'fsv', 'ssv', 'tsg', 'qpr', 'mtk', 'dac', 'fcsb', 'ii', 'iii',
])
/** @type {Record<string, string>} */
const MIXED_WORDS = { vfb: 'VfB', vfl: 'VfL', vfr: 'VfR' }
export const titleCase = (/** @type {string} */ slug) =>
  slug.split('-').filter(Boolean)
    .map((w) => {
      const k = w.toLowerCase()
      return MIXED_WORDS[k] ?? (UPPER_WORDS.has(k) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))
    })
    .join(' ')

/**
 * Tips derived from a published scoreline ("Home X-Y Away"). No invented prices.
 * @param {number} hg @param {number} ag @param {string} home @param {string} away
 * @returns {ScrapedTip[]}
 */
export function scorelineTips(hg, ag, home, away) {
  const result = hg > ag ? `${home} to win` : ag > hg ? `${away} to win` : 'Draw'
  const base = { odds: null, oddsKind: null, confidence: null }
  return [
    { market: 'Match Result', pick: result, ...base },
    { market: 'Correct Score', pick: `${hg}-${ag}`, ...base },
    { market: 'Total Goals', pick: hg + ag > 2 ? 'Over 2.5' : 'Under 2.5', ...base },
    { market: 'Both Teams To Score', pick: hg > 0 && ag > 0 ? 'Yes' : 'No', ...base },
  ]
}

/** Convert American odds (e.g. -188, +155) to decimal, unrounded. */
export const exactDecimal = (/** @type {number} */ a) => (a < 0 ? 1 + 100 / Math.abs(a) : 1 + a / 100)
/** American odds as a displayed decimal price (2 dp). */
export const americanToDecimal = (/** @type {number} */ a) => round2(exactDecimal(a))

const PRICE = String.raw`@?\s?(?:[+-]\d{3,}|\d+\.\d+|\d+\/\d+)`
// "(-150)", "(1.85 at Betway)", "(Odds: 1.85, bet365)", "(best odds 1.85)", "(via DraftKings)", "(odds correct at time of writing)".
const PRICE_ASIDE = new RegExp(String.raw`^(?:(?:best |current )?(?:odds?|price|priced)(?: of| at)?:? ?|at |@ ?)?(?:${PRICE})?(?: odds)?(?:(?:,? (?:at|on|via|with|from|by)|,) [\w.]+(?: [\w.]+)?)?$|^(?:odds|prices?) (?:are )?(?:correct|accurate|subject)\b[^()\d]*$|^via [\w.]+(?: [\w.]+)?$`, 'i')
const COMMENT_ASIDE = /\b(?:has|have|had|is|are|was|were)\b/i
// Words that make a sentence a condition and not a comment: "(Saka has to score at least once)", "(only if he is in the side)".
const CONDITION_ASIDE = /\b(?:to|if|only|unless|provided|must|needs?|without|after|before|at least|at most)\b/i
/**
 * A pick without what an article adds in brackets: a price, or a sentence on why. Anything else in brackets may be a
 * condition ("Arsenal to win (on penalties)"), so it stays, and the grader refuses it (iteration 215). Before, all of
 * it was dropped, with whatever followed.
 * @param {string} pick
 */
const withoutAsides = (pick) => pick.replace(/\s*\(([^()]*)(?:\)|$)/g, (all, /** @type {string} */ aside) => {
  const text = aside.trim()
  return PRICE_ASIDE.test(text) || (COMMENT_ASIDE.test(text) && !CONDITION_ASIDE.test(text) && text.split(/\s+/).length > 4) ? '' : all
}).trim()

/**
 * Stated tips in a Sportskeeda article, at most three. Two formats: "Tip 1: Match Result -
 * Arsenal to win" (older) and "Tip 1 - Result: Barcelona to win" / "Tip 2 - Goals -
 * Over/Under 2.5 - Over 2.5 goals" (from late 2026, I-17). Scripts (the JSON-LD copy of the
 * article) are ignored; inline tags are dropped, block tags end a line.
 * @param {unknown} html
 * @returns {ScrapedTip[]}
 */
export function extractTipLines(html) {
  const text = String(html)
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(p|div|h\d|li|ul|ol|br|hr|tr|td|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
  const segs = text.split('\n').flatMap((line) => line.split(/Tip\s*\d+\s*(?::|\s[-–]\s)\s*/i).slice(1))
  return segs.slice(0, 5)
    .map((seg) => {
      const t = seg.replace(/\s+/g, ' ').trim()
      let market
      let pick
      const colon = /^([^:]{1,45}):\s*(.+)$/.exec(t)
      if (colon && !colon[1].includes(' - ')) [market, pick] = [colon[1], colon[2]]
      else {
        const di = t.lastIndexOf(' - ')
        if (di < 0) return null
        ;[market, pick] = [t.slice(0, di), t.slice(di + 3)]
      }
      market = market.trim()
      // A full stop ends the pick, but not the one in "St. Pauli" (iteration 215).
      pick = withoutAsides(pick).split(/(?<!\bSt)\.\s/)[0].trim().replace(/\.$/, '')
      if (!market || !pick || market.length > 45) return null
      // "Goals - Over/Under 2.5" / "Over 2.5 goals" → Total Goals / Over 2.5
      // Only a market that is just goals or over/under: "First half goals" and "Arsenal goals"
      // keep their own words, so grading can tell they are not the match total (iteration 86).
      const generic = !market.replace(/\b(?:total|goals?|over\/under|over|under|match)\b|[-–:/]|\d+(?:\.\d+)?/gi, ' ').trim()
      if (/^(?:over|under)\b/i.test(pick) && generic && /goals|over\/under/i.test(market)) {
        // A pick that says more keeps its words: shown as the source wrote it, and void (iteration 215).
        const total = plainTotal(pick)
        ;[market, pick] = ['Total Goals', total ? `${total.side} ${total.line}` : pick]
      }
      // "Over 2.5 goals: Yes" / "Both sides to score: Yes" → Total Goals Over 2.5 / BTTS Yes (2026-12-13)
      ;({ market, pick } = questionTip({ market, pick }))
      return /** @type {ScrapedTip} */ ({ market, pick: pick.length > 60 ? `${pick.slice(0, 59)}…` : pick, odds: null, oddsKind: null, confidence: null })
    })
    .filter((t) => t != null)
    .slice(0, 3)
}

const SLUG_STOP = /^(prediction|preview|betting|starting|probable|dream11|odds|game|tonight|watch|who|tips|fantasy|playing|live|stream|date|time|squad|head|match|mar|jan|feb|apr|may|jun|jul|aug|sep|oct|nov|dec|today)$/i
/** Pull home/away team names out of a Sportskeeda slug, stopping at metadata words. */
/** @param {string} slug */
export function parseTeamsFromSlug(slug) {
  const [homeRaw, restRaw = ''] = slug.split('-vs-')
  /** @type {string[]} */
  const awaySegs = []
  for (const s of restRaw.split('-')) { if (SLUG_STOP.test(s)) break; awaySegs.push(s) }
  return { home: titleCase(homeRaw), away: titleCase(awaySegs.join('-')), awaySlug: awaySegs.join('-') }
}

/**
 * Build display tips for a fixture from a scraped provider entry.
 * @param {{ source: string, hg?: number | null, ag?: number | null, extra?: ScrapedTip[] }} entry
 * @param {string} home @param {string} away
 */
export function tipsFromProvider(entry, home, away) {
  // Explicitly stated tips lead (they are the source's own headline calls).
  const explicit = entry.extra || []
  const tips = explicit.map((t) => ({ source: entry.source, ...t }))
  if (entry.hg != null && entry.ag != null) {
    let derived = scorelineTips(Number(entry.hg), Number(entry.ag), home, away)
    // If the source stated its own tips, keep only the unique Correct Score from
    // the scoreline to avoid duplicating Match Result / Totals / BTTS.
    if (explicit.length) derived = derived.filter((t) => t.market === 'Correct Score')
    for (const t of derived) tips.push({ source: entry.source, ...t })
  }
  return tips
}

// ---------- SportsMole: "We say: Home X-Y Away" ----------
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
/** Sports Mole states kick-offs in UK time (checked against football-data.org, 2026-12-07). */
export const SPORTSMOLE_TZ = 'Europe/London'

/**
 * The kick-off and competition a Sports Mole preview states in its event header
 * ("Championship" … "Dec 8, 2026 7.45pm", UK time): the kick-off as an ISO UTC time, null
 * when no time is stated (I-02); the competition as written, or null (I-03).
 * @param {string} html
 * @returns {{ kickoffUtc: string | null, league: string | null }}
 */
export function parseSportsMoleEvent(html) {
  const ev = /class="eventBlock[^"]*"([\s\S]*?)<div class="date">\s*([^<]+?)\s*<\/div>/.exec(html)
  if (!ev) return { kickoffUtc: null, league: null }
  const lg = /<div class="header">\s*<span>\s*([^<]+?)\s*<\/span>/.exec(ev[1])
  const league = lg ? decode(lg[1]).slice(0, 80) || null : null
  const m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4}) (\d{1,2})(?:[.:](\d{2}))? ?(am|pm)$/i.exec(ev[2])
  const month = m && MONTHS[/** @type {keyof typeof MONTHS} */ (m[1].toLowerCase())]
  if (!m || !month) return { kickoffUtc: null, league }
  let h = Number(m[4]) % 12
  if (m[6].toLowerCase() === 'pm') h += 12
  const pad = (/** @type {string | number} */ n) => String(n).padStart(2, '0')
  return { kickoffUtc: zonedToUtc(`${m[3]}-${pad(month)}-${pad(m[2])}`, `${pad(h)}:${m[5] ?? '00'}`, SPORTSMOLE_TZ), league }
}

/** The kick-off a Sports Mole preview states, as an ISO UTC time; null when none (I-02). */
export const parseSportsMoleKickoff = (/** @type {string} */ html) => parseSportsMoleEvent(html).kickoffUtc

export const SPORTSMOLE_MAX_ARTICLES = 60

/**
 * Preview links on Sports Mole's index, once per fixture: /football/<club>/preview/… and, for
 * cup and European games, /football/<club>/<competition>/preview/… (I-18: on 8 Dec 24 of 42
 * previews, every Champions League one, used the second form and were skipped).
 * @param {unknown} html
 * @returns {ArticleLink[]}
 */
export function sportsMoleLinks(html, cap = SPORTSMOLE_MAX_ARTICLES) {
  const seen = new Set()
  /** @type {ArticleLink[]} */
  const out = []
  for (const m of String(html).matchAll(/href="(\/football\/[a-z0-9-]+\/(?:[a-z0-9-]+\/)?preview\/([a-z0-9-]+?)-vs-([a-z0-9-]+?)-prediction[^"]*\.html)"/g)) {
    const key = `${m[2]}|${m[3]}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ path: m[1], home: m[2], away: m[3] })
  }
  return out.slice(0, cap)
}

/**
 * A preview's team names. SportsMole's URL names women's sides as the clubs ("inter-milan-vs-
 * arsenal", "man-city-vs-austria-wien-w"); the competition ("Women's Champions League") or the
 * club path ("/football/inter-milano-w/…") says it is a women's game. Those get "Women", as the
 * other sources write them, so the game is one match and not a second one beside Sportskeeda's
 * "Inter Milan Women v Arsenal Women" (2026-12-15: seven provisional tickets had it twice).
 * @param {ArticleLink} l @param {string | null | undefined} league
 */
export function sportsMoleTeams(l, league) {
  const club = String(l.path).split('/')[2] ?? ''
  const women = /\bwomen\b|\bwsl\b|feminin|femenin|frauen/i.test(`${league ?? ''} ${l.path}`) || /-w$/.test(club)
  const name = (/** @type {string} */ slug) => {
    const n = titleCase(slug)
    if (!women) return n
    const base = n.replace(/\s+(W|Women|Ladies|Wfc)$/i, '')
    return `${base} Women`
  }
  return [name(l.home), name(l.away)]
}

export async function scrapeSportsMole() {
  /** @type {Map<string, ProviderEntry>} */
  const map = new Map()
  try {
    const links = sportsMoleLinks(await getHtml('https://www.sportsmole.co.uk/football/preview/'))
    await pool(links, 6, async (l) => {
      let html
      try { html = await getHtml(`https://www.sportsmole.co.uk${l.path}`) } catch { return } // one preview failing skips it
      const m = html.match(/We say:\s*[A-Za-z .'()&-]+?\s+(\d{1,2})-(\d{1,2})\s+[A-Za-z]/)
      if (!m) return
      const { kickoffUtc, league } = parseSportsMoleEvent(html)
      const [home, away] = sportsMoleTeams(l, league)
      map.set(`${norm(home)}|${norm(away)}`, {
        source: 'sm', hg: +m[1], ag: +m[2], extra: [],
        ...(kickoffUtc ? { kickoffUtc, kickoff: kickoffUtc.slice(11, 16) } : {}),
        ...(league ? { league } : {}),
        home, away,
        link: `https://www.sportsmole.co.uk${l.path}`,
      })
    })
    logger('info', 'source_fetched', { source: 'sportsmole', verdicts: map.size, previews: links.length })
    return { map, report: report(map.size) }
  } catch (e) {
    logger('warn', 'source_failed', { source: 'sportsmole', error: /** @type {Error} */ (e).message })
    return { map, report: report(map.size, /** @type {Error} */ (e).message) }
  }
}

// ---------- Statarea: free football predictions, "TIP" 1 / X / 2 (I-04) ----------
// www.statarea.com, checked 2026-12-07: robots.txt allows everything for every agent and
// blocks no AI crawler; the terms restrict sharing *purchased* information only. The page
// also shows Statarea's own percentages for 1, X and 2 (its model, not market odds): the one for its
// tip is kept only to check how often such picks win (iteration 147). Double
// Chance tips (1X, X2, 12) are not taken: settlement does not grade that market. The page
// shows its clock times in the zone it detected for the visitor and names it in its zone menu
// (<div class='zoneastext'>Africa/Johannesburg</div>). Read in that zone, all 43 of its 13–14
// Dec games that SoccerVital or football-data.org also time agree to the minute (2026-12-13).
// An earlier check that found 13 of 43 an hour out compared against bettingexpert's times,
// which were themselves an hour late until they were read as Danish time.
/** Statarea adds "(w)" even to a name that already says so ("Granada Femenino (w)"): keep one. */
export const oneWomenMark = (/** @type {string} */ name) => (/\b(women|ladies|femenino|feminino|femminile|frauen)\b/i.test(name) ? name.replace(/\s*\(w\)\s*$/i, '') : name)

export const STATAREA_URL = 'https://www.statarea.com/predictions'
const STATAREA_TIPS = new Set(['1', 'X', '2'])

/**
 * The IANA zone a Statarea page names for its clock times, or null when absent or unknown.
 * @param {unknown} html
 * @returns {string | null}
 */
export function statareaZone(html) {
  const z = /<div class='zoneastext'>([A-Za-z_]+(?:\/[A-Za-z_+-]+){0,2})<\/div>/.exec(String(html))?.[1]
  if (!z) return null
  try {
    new Intl.DateTimeFormat('en', { timeZone: z })
    return z
  } catch {
    return null
  }
}

/**
 * The chance (0–1) a Statarea match gives its own tip: of the first three boxes, headed 1, X and 2.
 * Undefined unless they are whole percentages that add up to about 100, so a changed page gives none.
 * @param {string} chunk one match's markup @param {string} tip
 */
function statareaChance(chunk, tip) {
  const boxes = /<div class='coefrow'>([\s\S]*?)<div class='userrow'>/.exec(chunk)?.[1] ?? ''
  if (!/^<div class='ownheader'><div class='coefbox[^']*'>1<\/div><div class='coefbox[^']*'>X<\/div><div class='coefbox[^']*'>2<\/div>/.test(boxes)) return undefined
  const three = [...boxes.matchAll(/<div class='coefbox[^']*'><div class='value[^']*'>(\d{1,3})<\/div>/g)].slice(0, 3).map((m) => Number(m[1]))
  if (three.length < 3 || Math.abs(three[0] + three[1] + three[2] - 100) > 2) return undefined
  const p = three[['1', 'X', '2'].indexOf(tip)]
  return p > 0 && p < 100 ? p / 100 : undefined
}

/**
 * Upcoming matches with a 1 / X / 2 tip on a Statarea predictions page.
 * @param {unknown} html
 */
export function parseStatarea(html) {
  /** @type {Array<{ home: string, away: string, date: string, kickoffUtc?: string, league: string | null, tip: string, pick: string, chance?: number }>} */
  const out = []
  const zone = statareaZone(html)
  const blocks = String(html).split("<div class='competition").slice(1)
  for (const block of blocks) {
    const league = /<div class='name'>([^<]+)<\/div>/.exec(block)?.[1]
    for (const chunk of block.split("<div class='match' id='").slice(1)) {
      const tip = /<div class='tip'><div class='ownheader'>TIP<\/div><div class='value[^']*'><div class='type\w*'>([^<]*)<\/div>/.exec(chunk)?.[1]?.trim()
      const when = /<div class='marker'>&nbsp;<\/div>(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})<\/div>/.exec(chunk)
      const date = when?.[1]
      const side = (/** @type {string} */ cls) => new RegExp(`<div class='${cls}'>([\\s\\S]*?)<div class='name'><a [^>]*>([^<]+)<\\/a>`).exec(chunk)
      const host = side('hostteam')
      const guest = side('guestteam')
      if (!tip || !STATAREA_TIPS.has(tip) || !when || !date || !host || !guest) continue
      // A played match shows its score as a link; an upcoming one shows "-".
      if (!/<div class='goals'>-<\/div>/.test(host[1])) continue
      const home = oneWomenMark(decode(host[2]).slice(0, 80))
      const away = oneWomenMark(decode(guest[2]).slice(0, 80))
      const pick = tip === '1' ? `${home} to win` : tip === '2' ? `${away} to win` : 'Draw'
      const kickoffUtc = zone ? zonedToUtc(date, when[2], zone) : null
      const chance = statareaChance(chunk, tip)
      out.push({ home, away, date, ...(kickoffUtc ? { kickoffUtc } : {}), league: league ? decode(league).slice(0, 80) : null, tip, pick, ...(chance ? { chance } : {}) })
    }
  }
  return out
}

/**
 * [{ home, away, competition }] for the matches a Statarea date page marks postponed: the
 * result cell then holds "post" and the score "-:-" (live 2026-12-13: FC Gutersloh v FC Koln II
 * and Stranraer v Forfar Athletic on 12 Dec, whose tips otherwise stay pending for good). Any
 * competition: a postponement does not depend on extra time.
 * @param {unknown} html
 * @returns {Array<{ home: string, away: string, competition: string, abandoned?: boolean, time?: string | null }>}
 */
export function parseStatareaPostponed(html, { withTime = false } = {}) {
  /** @type {Array<{ home: string, away: string, competition: string, abandoned?: boolean, time?: string | null }>} */
  const out = []
  for (const block of String(html).split("<div class='competition").slice(1)) {
    const competition = decode(/<div class='name'>([^<]+)<\/div>/.exec(block)?.[1] ?? '').trim()
    for (const row of block.split("<div class='cmatch'>").slice(1)) {
      // "post" is postponed; "abd" abandoned (live 2026-12-15: Chaves v FC Porto B on the 14 Dec page)
      const mark = /<div class='result'><div class='cancel'>\s*(post|abd)\s*<\/div>/i.exec(row)?.[1]?.toLowerCase()
      if (!mark) continue
      const teams = /<div class='teams'><a [^>]*>([^<]+)<\/a> - <a [^>]*>([^<]+)<\/a>/.exec(row)
      const time = withTime ? /<div class='time'>(\d{2}:\d{2})<\/div>/.exec(row)?.[1] ?? null : undefined
      if (teams) out.push({ home: oneWomenMark(decode(teams[1]).trim()), away: oneWomenMark(decode(teams[2]).trim()), competition, ...(mark === 'abd' ? { abandoned: true } : {}), ...(withTime ? { time } : {}) })
    }
  }
  return out
}

/**
 * The start of every match a Statarea predictions page lists, played ones included
 * ([{ home, away, date, kickoffUtc }]): a played match keeps its time on the page, but no tip
 * is read from it, so its start was lost once the match began (live 2026-12-13: 82 games of
 * the day, Fenerbahce v Trabzonspor among them, read "TBD" by the evening).
 * @param {unknown} html
 */
export function parseStatareaStarts(html) {
  /** @type {Array<{ home: string, away: string, date: string, kickoffUtc: string }>} */
  const out = []
  const zone = statareaZone(html)
  if (!zone) return out
  for (const block of String(html).split("<div class='competition").slice(1)) {
    for (const chunk of block.split("<div class='match' id='").slice(1)) {
      const when = /<div class='marker'>&nbsp;<\/div>(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})<\/div>/.exec(chunk)
      const side = (/** @type {string} */ cls) => new RegExp(`<div class='${cls}'>[\\s\\S]*?<div class='name'><a [^>]*>([^<]+)<\\/a>`).exec(chunk)?.[1]
      const home = side('hostteam')
      const away = side('guestteam')
      const kickoffUtc = when && zonedToUtc(when[1], when[2], zone)
      if (when && home && away && kickoffUtc) out.push({ home: oneWomenMark(decode(home).slice(0, 80)), away: oneWomenMark(decode(away).slice(0, 80)), date: when[1], kickoffUtc })
    }
  }
  return out
}

/**
 * The dates of Statarea pages, in the page's zone, that cover the slate's day in the slate's
 * zone: one, or two when the zones differ (live 2026-12-13: production is served New York
 * time, where a 01:00 UTC game of the Johannesburg day is listed under the day before).
 * @param {string} dateISO @param {string | null | undefined} pageZone
 * @returns {string[]}
 */
export function statareaPageDates(dateISO, pageZone, tz = slateZone()) {
  const from = zonedToUtc(dateISO, '00:00', tz)
  if (!pageZone || !from) return [dateISO]
  const to = new Date(Date.parse(from) + 86_400_000 - 60_000).toISOString()
  const days = [dateISO, localDate(new Date(from), pageZone), localDate(new Date(to), pageZone)].filter((d) => d != null)
  return [...new Set(days)]
}

/**
 * Statarea's tips for one slate date, as football extras ({ map, report, postponed, starts }).
 * A row belongs to the slate when its start falls on the slate's day in the slate's zone (the
 * page's own dates are in the visitor's zone); a row with no stated instant, by the page's date.
 * `postponed` lists the day page's postponed matches; `starts` every match of the day's start.
 *
 * `ahead` dates (iteration 127) are read too, their entries joining the same map: the run routes
 * each to its own day by its start, or by `matchDate` when the page names no zone. The report's
 * status and `count` stay the day's, so drift is judged on it alone; `ahead` holds the others'
 * counts and `daysMissed` every day, the slate's own included, that lost one of its pages (shown on Admin). Pages are shared between days, each read once.
 * @param {string} dateISO
 * @param {{ ahead?: string[] }} [opts]
 */
export async function scrapeStatarea(dateISO, { ahead = [] } = {}) {
  /** @type {Map<string, ProviderEntry>} */
  const map = new Map()
  /** The coming day of each entry that is not the slate's own, so what validation drops is counted per day. @type {Map<string, string>} */
  const later = new Map()
  /** @type {Map<string, Promise<string>>} */
  const read = new Map()
  const linkOf = (/** @type {string} */ d) => `${STATAREA_URL}/date/${d}`
  const page = (/** @type {string} */ d) => {
    const got = read.get(d) ?? getHtml(linkOf(d))
    read.set(d, got)
    return got
  }
  /** @type {Set<string>} */
  const failed = new Set()
  /** Days that lost a page: their own, or a neighbour's that also lists some of their matches. @type {Set<string>} */
  const missed = new Set()
  /** The pages covering `day`; its own page may be the only one that throws. @param {string} day */
  const pagesFor = async (day) => {
    const html = await page(day)
    const pages = [{ html, link: linkOf(day) }]
    for (const d of statareaPageDates(day, statareaZone(html))) {
      if (d === day) continue
      try { pages.push({ html: await page(d), link: linkOf(d) }) } catch (e) { missed.add(day); pageFailed(d, e) }
    }
    return pages
  }
  const pageFailed = (/** @type {string} */ d, /** @type {unknown} */ e) => {
    if (!failed.has(d)) logger('warn', 'source_page_failed', { source: 'statarea', url: linkOf(d), error: /** @type {Error} */ (e).message })
    failed.add(d)
  }
  /** Adds the tips of `day` to the map; returns how many. @param {string} day @param {Array<{ html: string, link: string }>} pages */
  const addDay = (day, pages) => {
    let added = 0
    for (const p of pages) {
      for (const r of parseStatarea(p.html)) {
        if ((r.kickoffUtc ? localDate(r.kickoffUtc, slateZone()) : r.date) !== day) continue
        const key = `${norm(r.home)}|${norm(r.away)}`
        if (map.has(key)) continue
        added++
        if (day !== dateISO) later.set(key, day)
        map.set(key, {
          source: 'sa', hg: null, ag: null, home: r.home, away: r.away, link: p.link, league: r.league,
          ...(r.kickoffUtc ? { kickoffUtc: r.kickoffUtc, kickoff: r.kickoffUtc.slice(11, 16) } : day !== dateISO ? { matchDate: day } : {}),
          extra: [{ market: 'Match Result', pick: r.pick, odds: null, oddsKind: null, confidence: null, ...(r.chance ? { statedChance: r.chance } : {}) }],
        })
      }
    }
    return added
  }
  try {
    const pages = await pagesFor(dateISO)
    const zone = statareaZone(pages[0].html)
    const count = addDay(dateISO, pages)
    const starts = pages.flatMap((p) => parseStatareaStarts(p.html)).filter((r) => localDate(r.kickoffUtc, slateZone()) === dateISO).map((r) => ({ ...r, date: dateISO }))
    const postponed = parseStatareaPostponed(pages[0].html).map((r) => ({ ...r, date: dateISO }))
    /** @type {Record<string, number>} */
    const aheadCounts = {}
    for (const d of ahead) {
      aheadCounts[d] = 0
      try { aheadCounts[d] = addDay(d, await pagesFor(d)) } catch (e) { missed.add(d); pageFailed(d, e) }
    }
    logger('info', 'source_fetched', { source: 'statarea', tips: count, starts: starts.length, pages: pages.length, pageZone: zone ?? null, postponed: postponed.length, ...(ahead.length ? { ahead: aheadCounts } : {}) })
    return { map, report: { ...report(count), ...(ahead.length ? { ahead: aheadCounts } : {}), ...(missed.size ? { daysMissed: [...missed].sort() } : {}) }, later, postponed, starts }
  } catch (e) {
    logger('warn', 'source_failed', { source: 'statarea', error: /** @type {Error} */ (e).message })
    return { map, report: report(map.size, /** @type {Error} */ (e).message), later, postponed: [], starts: [] }
  }
}

// ---------- SoccerVital: 1X2 tip, goals tip and predicted score per match (I-14) ----------
// www.soccervital.com, checked 2026-12-08: robots.txt disallows only /thisgo/ for every
// agent. Its terms forbid reproducing or copying "any portion of the Service"; the user was
// told and chose to use it (personal use). The day page (/soccer-games/?date=DD-MM-YYYY, a
// UTC day) lists each match with a kick-off in UTC, 1 / X / 2 odds (not used: whose prices
// they are is not stated), a 1X2 tip, an Over/Under 2.5 goals tip ("O"/"U": the FAQ says
// over means more than two goals) and a predicted score. Double Chance tips (1X, X2) are not
// taken: settlement does not grade that market.
export const SOCCERVITAL_URL = 'https://www.soccervital.com'
/** @type {Record<string, 'home' | 'draw' | 'away'>} */
const SV_RESULT = { 1: 'home', X: 'draw', 2: 'away' }

/** The day page for an ISO date. */
export const soccerVitalUrl = (/** @type {string} */ dateISO) => `${SOCCERVITAL_URL}/soccer-games/?date=${dateISO.slice(8, 10)}-${dateISO.slice(5, 7)}-${dateISO.slice(0, 4)}`

/**
 * { date: the page's own date (ISO) or null, rows: [{ home, away, league, kickoffUtc, tip, goals, hg, ag, link }] }.
 * @param {unknown} html
 */
export function parseSoccerVital(html) {
  const s = String(html)
  const d = /datepicker\('setDate', '(\d{2})-(\d{2})-(\d{4})'\)/.exec(s)
  const date = d ? `${d[3]}-${d[2]}-${d[1]}` : null
  /** @type {Array<{ home: string, away: string, league: string | null, kickoffUtc: string | null, tip: string | undefined,
   *   goals: string | undefined, hg: number | null, ag: number | null, link: string | null }>} */
  const rows = []
  if (!date) return { date, rows }
  for (const group of s.split('<tr class="headupe">').slice(1)) {
    const league = /title="([^"]+?) soccer results and prediction"/.exec(group)?.[1]
    for (const r of group.match(/<tr class="twom"[\s\S]*?<\/tr>/g) ?? []) {
      const link = /<a href="(https:\/\/www\.soccervital\.com\/[^"]+)" class="timegame"/.exec(r)?.[1] ?? null
      const time = /class="timegame"[^>]*>(\d{1,2}:\d{2})</.exec(r)?.[1]
      const home = /class="hometeam">([^<]+)</.exec(r)?.[1]
      const away = /class="awayteam">([^<]+)</.exec(r)?.[1]
      const cells = [...r.matchAll(/<td class="center32">([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim())
      const score = /^(\d{1,2}):(\d{1,2})$/.exec(cells[5] ?? '')
      if (!time || !home || !away || cells.length < 6) continue
      rows.push({
        home: decode(home).trim().slice(0, 80), away: decode(away).trim().slice(0, 80),
        league: league ? decode(league).slice(0, 80) : null,
        kickoffUtc: zonedToUtc(date, time.padStart(5, '0'), 'UTC'),
        tip: cells[3], goals: cells[4], hg: score ? Number(score[1]) : null, ag: score ? Number(score[2]) : null, link,
      })
    }
  }
  return { date, rows }
}

/**
 * SoccerVital's tips for the local slate date, as football extras ({ map, report }): both UTC
 * days that overlap it are read, and only matches that have not kicked off by `now` are kept
 * (a tip first seen after kick-off is not a prediction).
 * @param {string} dateISO
 */
export async function scrapeSoccerVital(dateISO, { now = new Date(), tz = slateZone() } = {}) {
  /** @type {Map<string, ProviderEntry>} */
  const map = new Map()
  // Rows the pages list for the slate date, kicked off or not: late in the day every one has
  // started and none is kept, which is not a page that failed to parse (live 2026-12-13, 23:06:
  // "No items: page may have changed").
  let listed = 0
  try {
    const pages = await Promise.all([addDays(dateISO, -1), dateISO].map(async (d) => ({ d, page: parseSoccerVital(await getHtml(soccerVitalUrl(d))) })))
    for (const { d, page } of pages) {
      if (page.date !== d) continue // the site answered with another day
      for (const r of page.rows) {
        if (!r.kickoffUtc || localDate(r.kickoffUtc, tz) !== dateISO) continue
        listed++
        if (Date.parse(r.kickoffUtc) <= now.getTime()) continue
        const kickoffUtc = r.kickoffUtc
        const side = SV_RESULT[r.tip ?? '']
        /** @type {ScrapedTip[]} */
        const extra = []
        if (side) extra.push({ market: 'Match Result', pick: side === 'home' ? `${r.home} to win` : side === 'away' ? `${r.away} to win` : 'Draw', odds: null, oddsKind: null, confidence: null })
        if (r.goals === 'O' || r.goals === 'U') extra.push({ market: 'Total Goals', pick: r.goals === 'O' ? 'Over 2.5' : 'Under 2.5', odds: null, oddsKind: null, confidence: null })
        if (!extra.length && r.hg == null) continue
        map.set(`${norm(r.home)}|${norm(r.away)}`, {
          source: 'sv', hg: r.hg, ag: r.ag, home: r.home, away: r.away, link: r.link ?? soccerVitalUrl(d), league: r.league,
          kickoffUtc, kickoff: kickoffUtc.slice(11, 16), extra,
        })
      }
    }
    logger('info', 'source_fetched', { source: 'soccervital', matches: map.size, listed })
    const started = !map.size && listed ? { listed, note: `All ${listed} of the day's listed matches have kicked off` } : { listed }
    return { map, report: { ...report(map.size), ...started } }
  } catch (e) {
    logger('warn', 'source_failed', { source: 'soccervital', error: /** @type {Error} */ (e).message })
    return { map, report: report(map.size, /** @type {Error} */ (e).message) }
  }
}

// ---------- Sportskeeda football: "Prediction: Home X-Y Away" + "Tip N:" ----------
// Where Sportskeeda lists its football prediction articles (I-17): the news sitemap (robots.txt
// names it), the predictions tag page (newest 10) and the football landing page (which stopped
// linking them in late 2026). Any one answering is enough.
export const SPORTSKEEDA_FOOTBALL_LISTINGS = [
  'https://www.sportskeeda.com/news-sitemap.xml',
  'https://www.sportskeeda.com/football/prediction',
  'https://www.sportskeeda.com/football',
]
export const SPORTSKEEDA_MAX_ARTICLES = 60

/**
 * Football prediction articles linked from listing pages, once per fixture, in listing order.
 * @param {unknown[]} htmls
 * @returns {ArticleLink[]}
 */
export function sportskeedaFootballLinks(htmls, cap = SPORTSKEEDA_MAX_ARTICLES) {
  const seen = new Set()
  /** @type {ArticleLink[]} */
  const out = []
  for (const html of htmls) {
    for (const m of String(html).matchAll(/(?:https:\/\/www\.sportskeeda\.com)?(\/football\/([a-z0-9-]+?)-vs-([a-z0-9-]+?)-prediction-betting-tips[a-z0-9-]*)/g)) {
      const key = `${m[2]}|${m[3]}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ path: m[1], home: m[2], away: m[3] })
    }
  }
  return out.slice(0, cap)
}

const SK_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
// Full names first, so "march" is not read as "mar" + "ch"; "sept" before "sep".
const SK_MONTH_RE = [...SK_MONTHS, 'sept', ...SK_MONTHS.map((m) => m.slice(0, 3))].join('|')
const skMonth = (/** @type {string} */ name) => SK_MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3))) + 1
/**
 * The match date a Sportskeeda article slug states ("…-december-10th-2026",
 * "…-8th-december-2026", or a season form, "…-mar-18-2025-26-nba-season"), as YYYY-MM-DD;
 * null when it states none or an impossible one. In a season form a month from July on is
 * in the first year, earlier months in the second. A date only: the slug states no time, so
 * no kick-off is made from it (2026-12-12; season form 2026-12-13: a March NBA preview sat
 * on every slate because none was read).
 * @param {unknown} path
 * @returns {string | null}
 */
export function sportskeedaSlugDate(path) {
  const mon = SK_MONTH_RE
  const day = '(\\d{1,2})(?:st|nd|rd|th)?'
  const end = '(?:$|[-/?#])'
  const p = String(path)
  let month, dd, year
  const season = new RegExp(`-(${mon})-${day}-(\\d{4})-(\\d{2})-(?:[a-z]+-)?season${end}`).exec(p)
  if (season) {
    month = skMonth(season[1])
    dd = Number(season[2])
    const first = Number(season[3])
    if ((first + 1) % 100 !== Number(season[4])) return null
    year = month >= 7 ? first : first + 1
  } else {
    const m = new RegExp(`-(?:(${mon})-${day}|${day}-(${mon}))-(\\d{4})${end}`).exec(p)
    if (!m) return null
    month = skMonth(m[1] ?? m[4])
    dd = Number(m[2] ?? m[3])
    year = Number(m[5])
  }
  const d = new Date(Date.UTC(year, month - 1, dd))
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== dd) return null
  return d.toISOString().slice(0, 10)
}

export async function scrapeSportskeeda() {
  /** @type {Map<string, ProviderEntry>} */
  const map = new Map()
  try {
    const listings = await Promise.allSettled(SPORTSKEEDA_FOOTBALL_LISTINGS.map((u) => getHtml(u)))
    if (!listings.some((r) => r.status === 'fulfilled')) throw /** @type {PromiseRejectedResult} */ (listings[0]).reason
    const links = sportskeedaFootballLinks(listings.filter((r) => r.status === 'fulfilled').map((r) => r.value))
    await pool(links, 6, async (l) => {
      let html
      try { html = await getHtml(`https://www.sportskeeda.com${l.path}`) } catch { return } // one article failing skips it
      const text = html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, '')
      const m = text.match(/Prediction:\s*[A-Za-z .'()&-]+?\s+(\d{1,2})-(\d{1,2})\s+[A-Za-z]/)
      const extra = extractTipLines(html)
      if (!m && !extra.length) return
      const matchDate = sportskeedaSlugDate(l.path)
      map.set(`${norm(l.home)}|${norm(l.away)}`, {
        source: 'sk', hg: m ? +m[1] : null, ag: m ? +m[2] : null, extra,
        home: titleCase(l.home), away: titleCase(l.away),
        link: `https://www.sportskeeda.com${l.path}`,
        ...(matchDate ? { matchDate } : {}),
      })
    })
    logger('info', 'source_fetched', { source: 'sportskeeda', verdicts: map.size, articles: links.length })
    return { map, report: report(map.size) }
  } catch (e) {
    logger('warn', 'source_failed', { source: 'sportskeeda', error: /** @type {Error} */ (e).message })
    return { map, report: report(map.size, /** @type {Error} */ (e).message) }
  }
}

/**
 * Parse one Sportskeeda non-football article into { tips, probs }.
 * @param {string} html @param {string} home @param {string} away
 */
export function parseSportskeedaArticle(html, home, away) {
  const text = html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
  /** @type {Array<ScrapedTip & { source: string }>} */
  const tips = []
  /** @type {{ home: number, draw: number, away: number } | undefined} */
  let probs
  const ml = text.match(/Moneyline:\s*([^()]+?)\s*\(([+-]?\d{2,4})\)\s*,?\s*([^()]+?)\s*\(([+-]?\d{2,4})\)/i)
  if (ml) {
    const [oA, oB] = [americanToDecimal(+ml[2]), americanToDecimal(+ml[4])]
    const favName = (oA <= oB ? ml[1] : ml[3]).trim().slice(0, 30)
    tips.push({ source: 'sk', market: 'Moneyline', pick: `${favName} to win`, odds: Math.min(oA, oB), oddsKind: 'quoted', confidence: null })
    // Implied win probabilities with the margin removed by the power method (A1), from the
    // exact decimal prices (the displayed odds are rounded), oriented home/away.
    /** @type {number | null} */
    let pA = null
    /** @type {number | null} */
    let pB = null
    try {
      ;[pA, pB] = demargin([exactDecimal(+ml[2]), exactDecimal(+ml[4])]).probs
    } catch { /* a quoted price that is not a valid decimal price above 1: no probabilities */ }
    // Orient A/B to home/away by name; only fall back to "A is home" when neither
    // team name can be matched at all.
    const same = (/** @type {string} */ x, /** @type {string} */ name) => { const a = norm(x); const b = norm(name); return Boolean(a && b) && (a.includes(b) || b.includes(a)) }
    const aIsHome = same(ml[1], home) || same(ml[3], away) || !(same(ml[1], away) || same(ml[3], home))
    if (pA != null && pB != null) probs = aIsHome ? { home: pA, draw: 0, away: pB } : { home: pB, draw: 0, away: pA }
  }
  for (const t of extractTipLines(html)) tips.push({ source: 'sk', ...t })
  if (!tips.length) {
    const fav = text.match(/\b([A-Z][A-Za-z. ]{2,28}?)\s+(?:are favored|are the favou?rites|are expected to win|will likely win|should win this)/)
    if (fav) tips.push({ source: 'sk', market: 'Match Result', pick: `${fav[1].trim()} to win`, odds: null, oddsKind: null, confidence: null })
  }
  return { tips, probs }
}

// ---------- Sportskeeda basketball / cricket ----------
/** @param {string} route @param {string[]} sectionUrls */
export async function scrapeSportskeedaSport(route, sectionUrls) {
  /** @type {Map<string, { home: string, away: string, link: string, tips: Array<ScrapedTip & { source: string }>,
   *   probs: { home: number, draw: number, away: number } | undefined, matchDate?: string }>} */
  const map = new Map()
  try {
    const seen = new Set()
    /** @type {string[]} */
    const links = []
    let reachable = 0
    for (const url of sectionUrls) {
      const html = await getHtml(url).catch(() => null)
      if (!html) continue
      reachable++
      const re = new RegExp(`href="(?:https://www\\.sportskeeda\\.com)?(/${route}/([a-z0-9][a-z0-9-]*-vs-[a-z0-9-]+))"`, 'g')
      for (const mm of html.matchAll(re)) {
        if (!/prediction|preview|betting-tips|odds-tips|who-will-win/.test(mm[2]) || seen.has(mm[2])) continue
        seen.add(mm[2])
        links.push(mm[1])
      }
    }
    if (!reachable) throw new Error('section pages unreachable')
    await pool(links.slice(0, 25), 6, async (path) => {
      const slug = path.split(`/${route}/`)[1]
      const { home, away, awaySlug } = parseTeamsFromSlug(slug)
      if (!home || !away) return
      const html = await getHtml(`https://www.sportskeeda.com${path}`)
      const { tips, probs } = parseSportskeedaArticle(html, home, away)
      if (!tips.length) return
      const matchDate = sportskeedaSlugDate(path)
      map.set(`${norm(home)}|${norm(awaySlug)}`, { home, away, link: `https://www.sportskeeda.com${path}`, tips, probs, ...(matchDate ? { matchDate } : {}) })
    })
    logger('info', 'source_fetched', { source: 'sportskeeda', route, verdicts: map.size })
    return { map, report: report(map.size) }
  } catch (e) {
    logger('warn', 'source_failed', { source: 'sportskeeda', route, error: /** @type {Error} */ (e).message })
    return { map, report: report(map.size, /** @type {Error} */ (e).message) }
  }
}

export { report as providerReport }
