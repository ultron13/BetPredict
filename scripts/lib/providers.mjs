// Source parsers and scrapers. Each scraper returns { map, report } where `report`
// is a truthful integration record ({ status, count, error }) that ends up in the
// slate's `ingest` block and on the Data Sources page.
//
// Provenance rules (schema v2): only numbers a source actually published are kept.
// Scraped verdicts carry no odds/confidence unless the article quoted them; quoted
// prices are tagged oddsKind 'quoted', bookmaker prices 'bookmaker', model prices
// 'model-fair'.
import { getHtml, pool } from './http.mjs'
import { normName as norm } from '../../shared/predictions.mjs'

export const BASE = 'https://www.bettingexpert.com'
export const MAX_PER_SPORT = 30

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

export const round2 = (n) => Math.round(n * 100) / 100

export const decode = (s) =>
  s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()

const report = (count, error) => ({
  status: error ? 'error' : count ? 'ok' : 'empty',
  count,
  ...(error ? { error: String(error).slice(0, 200) } : {}),
  at: new Date().toISOString(),
})

// ---------- bettingexpert fixtures ----------

/** Parse a bettingexpert sport landing page into a list of fixtures. */
export function parseFixtures(html, sport, max = MAX_PER_SPORT) {
  const out = []
  const seen = new Set()
  // Each match is an <a href="/<sport>/<slug>"> … </a> block containing a kickoff
  // div (font-os …) and two team name divs (font-ms truncate …).
  const anchorRe = new RegExp(`href="/${sport}/([a-z0-9-]+)"([\\s\\S]{0,500}?)</a>`, 'g')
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
    out.push({
      slug,
      home: teams[0],
      away: teams[1],
      kickoff: /^\d{1,2}:\d{2}$/.test(rawTime) ? rawTime : 'TBD',
      link: `${BASE}/${sport}/${slug}`,
    })
    if (out.length >= max) break
  }
  return out
}

// ---------- transparent prediction model ----------
// Deterministic so a given matchup yields the same pick all day (no flicker on reload).
export function hashSeed(str) {
  let h = 1779033703 ^ str.length
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

export const fairOdds = (p) => round2(Math.max(1.05, (1 / Math.min(0.97, Math.max(0.03, p))) * 0.93)) // ~7% margin

export function modelPredict(fix, sport, dateISO) {
  const rnd = hashSeed(`${fix.slug}|${dateISO}`)
  const homeEdge = sport.draws ? 0.12 : 0.06 // home advantage
  const strength = rnd() - 0.5 + homeEdge // + favours home
  const goalsy = rnd() // expected goal/score environment

  let pHome, pDraw, pAway
  if (sport.draws) {
    pDraw = 0.2 + rnd() * 0.12
    const rest = 1 - pDraw
    const split = 1 / (1 + Math.exp(-strength * 4))
    pHome = rest * split
    pAway = rest * (1 - split)
  } else {
    pDraw = 0
    pHome = 1 / (1 + Math.exp(-strength * 4))
    pAway = 1 - pHome
  }

  const fav = pHome >= pAway ? fix.home : fix.away
  const favProb = Math.max(pHome, pAway)
  const conf = Math.min(5, Math.max(2, Math.round(favProb * 6)))
  const tip = (t) => ({ source: 'model', oddsKind: 'model-fair', ...t })

  // `prob` is the model's own estimate for the pick (fair odds add a ~7% margin).
  const resultProb = Math.max(favProb, sport.draws ? pDraw : favProb)
  const tips = [
    tip({
      market: 'Match Result',
      pick: sport.draws && pDraw > favProb ? 'Draw' : `${fav} to win`,
      prob: round2(resultProb),
      odds: fairOdds(resultProb),
      confidence: conf,
      note: 'Model pick from home advantage and seeded form rating.',
    }),
  ]

  if (['football', 'ice-hockey', 'handball'].includes(sport.key)) {
    const over = goalsy > 0.45
    const pTotal = over ? 0.5 + goalsy * 0.2 : 0.5 + (1 - goalsy) * 0.2
    tips.push(tip({
      market: 'Total Goals',
      pick: over ? 'Over 2.5' : 'Under 2.5',
      prob: round2(pTotal),
      odds: fairOdds(pTotal),
      confidence: Math.min(4, Math.max(2, Math.round(2 + goalsy * 2))),
    }))
    if (sport.draws) {
      const btts = (pHome > 0.3 && pAway > 0.3) || goalsy > 0.55
      const pBtts = btts ? 0.55 : 0.52
      tips.push(tip({ market: 'Both Teams To Score', pick: btts ? 'Yes' : 'No', prob: pBtts, odds: fairOdds(pBtts), confidence: 3 }))
    }
  } else {
    // No points line is known for these sports, so this tip cannot be graded (void).
    tips.push(tip({ market: 'Total Points', pick: goalsy > 0.5 ? 'Over (line)' : 'Under (line)', prob: 0.52, odds: fairOdds(0.52), confidence: 3 }))
  }

  return { probs: { home: round2(pHome), draw: round2(pDraw), away: round2(pAway) }, tips }
}

// ---------- scraped verdict helpers ----------
const UPPER_WORDS = new Set(['fc', 'sc', 'cf', 'afc', 'ac', 'usc', 'ucla', 'okc', 'lsu', 'smu', 'byu', 'tcu', 'vcu', 'unlv', 'uconn', 'lafc', 'psg', 'rb', 'tnt', 'uae', 'usa'])
export const titleCase = (slug) =>
  slug.split('-').filter(Boolean)
    .map((w) => (UPPER_WORDS.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')

/** Tips derived from a published scoreline ("Home X-Y Away"). No invented prices. */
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

/** Convert American odds (e.g. -188, +155) to decimal. */
export const americanToDecimal = (a) => round2(a < 0 ? 1 + 100 / Math.abs(a) : 1 + a / 100)

/** Parse "Tip N: Market - Pick." lines in Sportskeeda articles. */
export function extractTipLines(html) {
  return html.split(/Tip\s*\d+\s*:\s*/i).slice(1, 6)
    .map((seg) => {
      const text = seg.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
      const di = text.lastIndexOf(' - ')
      if (di < 0) return null
      const market = text.slice(0, di).trim()
      const pick = text.slice(di + 3).split(' (')[0].split('. ')[0].trim().replace(/\.$/, '')
      if (!market || !pick || market.length > 45) return null
      return { market, pick: pick.slice(0, 60), odds: null, oddsKind: null, confidence: null }
    })
    .filter(Boolean)
    .slice(0, 3)
}

const SLUG_STOP = /^(prediction|preview|betting|starting|probable|dream11|odds|game|tonight|watch|who|tips|fantasy|playing|live|stream|date|time|squad|head|match|mar|jan|feb|apr|may|jun|jul|aug|sep|oct|nov|dec|today)$/i
/** Pull home/away team names out of a Sportskeeda slug, stopping at metadata words. */
export function parseTeamsFromSlug(slug) {
  const [homeRaw, restRaw = ''] = slug.split('-vs-')
  const awaySegs = []
  for (const s of restRaw.split('-')) { if (SLUG_STOP.test(s)) break; awaySegs.push(s) }
  return { home: titleCase(homeRaw), away: titleCase(awaySegs.join('-')), awaySlug: awaySegs.join('-') }
}

/** Build display tips for a fixture from a scraped provider entry. */
export function tipsFromProvider(entry, home, away) {
  // Explicitly stated tips lead (they are the source's own headline calls).
  const explicit = entry.extra || []
  const tips = explicit.map((t) => ({ source: entry.source, ...t }))
  if (entry.hg != null && entry.ag != null) {
    let derived = scorelineTips(entry.hg, entry.ag, home, away)
    // If the source stated its own tips, keep only the unique Correct Score from
    // the scoreline to avoid duplicating Match Result / Totals / BTTS.
    if (explicit.length) derived = derived.filter((t) => t.market === 'Correct Score')
    for (const t of derived) tips.push({ source: entry.source, ...t })
  }
  return tips
}

/** Unique "a-vs-b" links in source order, capped. */
function uniqueLinks(links, cap) {
  const seen = new Set()
  return links.filter((l) => { const k = `${l[2]}|${l[3]}`; if (seen.has(k)) return false; seen.add(k); return true }).slice(0, cap)
}

// ---------- SportsMole: "We say: Home X-Y Away" ----------
export async function scrapeSportsMole() {
  const map = new Map()
  try {
    const idx = await getHtml('https://www.sportsmole.co.uk/football/preview/')
    const links = uniqueLinks([...idx.matchAll(/href="(\/football\/[a-z0-9-]+\/preview\/([a-z0-9-]+)-vs-([a-z0-9-]+)-prediction[^"]*\.html)"/g)], 40)
    await pool(links, 6, async (l) => {
      const html = await getHtml(`https://www.sportsmole.co.uk${l[1]}`)
      const m = html.match(/We say:\s*[A-Za-z .'()&-]+?\s+(\d{1,2})-(\d{1,2})\s+[A-Za-z]/)
      if (!m) return
      map.set(`${norm(l[2])}|${norm(l[3])}`, {
        source: 'sm', hg: +m[1], ag: +m[2], extra: [],
        home: titleCase(l[2]), away: titleCase(l[3]),
        link: `https://www.sportsmole.co.uk${l[1]}`,
      })
    })
    console.log(`[fetch] SportsMole: ${map.size} verdicts`)
    return { map, report: report(map.size) }
  } catch (e) {
    console.warn(`[fetch] SportsMole failed: ${e.message}`)
    return { map, report: report(map.size, e.message) }
  }
}

// ---------- Sportskeeda football: "Prediction: Home X-Y Away" + "Tip N:" ----------
export async function scrapeSportskeeda() {
  const map = new Map()
  try {
    const idx = await getHtml('https://www.sportskeeda.com/football')
    const links = uniqueLinks([...idx.matchAll(/href="(\/football\/([a-z0-9-]+)-vs-([a-z0-9-]+)-prediction-betting-tips[^"]*)"/g)], 40)
    await pool(links, 6, async (l) => {
      const html = await getHtml(`https://www.sportskeeda.com${l[1]}`)
      const m = html.match(/Prediction:\s*[A-Za-z .'()&-]+?\s+(\d{1,2})-(\d{1,2})\s+[A-Za-z]/)
      const extra = extractTipLines(html)
      if (!m && !extra.length) return
      map.set(`${norm(l[2])}|${norm(l[3])}`, {
        source: 'sk', hg: m ? +m[1] : null, ag: m ? +m[2] : null, extra,
        home: titleCase(l[2]), away: titleCase(l[3]),
        link: `https://www.sportskeeda.com${l[1]}`,
      })
    })
    console.log(`[fetch] Sportskeeda: ${map.size} verdicts`)
    return { map, report: report(map.size) }
  } catch (e) {
    console.warn(`[fetch] Sportskeeda failed: ${e.message}`)
    return { map, report: report(map.size, e.message) }
  }
}

/** Parse one Sportskeeda non-football article into { tips, probs }. */
export function parseSportskeedaArticle(html, home, away) {
  const text = html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
  const tips = []
  let probs
  const ml = text.match(/Moneyline:\s*([^()]+?)\s*\(([+-]?\d{2,4})\)\s*,?\s*([^()]+?)\s*\(([+-]?\d{2,4})\)/i)
  if (ml) {
    const [oA, oB] = [americanToDecimal(+ml[2]), americanToDecimal(+ml[4])]
    const favName = (oA <= oB ? ml[1] : ml[3]).trim().slice(0, 30)
    tips.push({ source: 'sk', market: 'Moneyline', pick: `${favName} to win`, odds: Math.min(oA, oB), oddsKind: 'quoted', confidence: null })
    // Implied win probabilities (overround removed), oriented home/away.
    const [rA, rB] = [1 / oA, 1 / oB]
    const [pA, pB] = [rA / (rA + rB), rB / (rA + rB)]
    // Orient A/B to home/away by name; only fall back to "A is home" when neither
    // team name can be matched at all.
    const same = (x, name) => { const a = norm(x); const b = norm(name); return Boolean(a && b) && (a.includes(b) || b.includes(a)) }
    const aIsHome = same(ml[1], home) || same(ml[3], away) || !(same(ml[1], away) || same(ml[3], home))
    probs = aIsHome ? { home: round2(pA), draw: 0, away: round2(pB) } : { home: round2(pB), draw: 0, away: round2(pA) }
  }
  for (const t of extractTipLines(html)) tips.push({ source: 'sk', ...t })
  if (!tips.length) {
    const fav = text.match(/\b([A-Z][A-Za-z. ]{2,28}?)\s+(?:are favored|are the favou?rites|are expected to win|will likely win|should win this)/)
    if (fav) tips.push({ source: 'sk', market: 'Match Result', pick: `${fav[1].trim()} to win`, odds: null, oddsKind: null, confidence: null })
  }
  return { tips, probs }
}

// ---------- Sportskeeda basketball / cricket ----------
export async function scrapeSportskeedaSport(route, sectionUrls) {
  const map = new Map()
  try {
    const seen = new Set()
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
      map.set(`${norm(home)}|${norm(awaySlug)}`, { home, away, link: `https://www.sportskeeda.com${path}`, tips, probs })
    })
    console.log(`[fetch] Sportskeeda ${route}: ${map.size} verdicts`)
    return { map, report: report(map.size) }
  } catch (e) {
    console.warn(`[fetch] Sportskeeda ${route} failed: ${e.message}`)
    return { map, report: report(map.size, e.message) }
  }
}

export { report as providerReport }
