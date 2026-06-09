#!/usr/bin/env node
/**
 * Daily predictions fetcher.
 *
 * Pulls today's real fixture slate across multiple sports from bettingexpert.com
 * (their per-sport landing pages list every covered match with kickoff time and a
 * deep link to the live community tips). For each fixture it generates a transparent
 * algorithmic prediction ("BetPredict Model") and layers curated expert football
 * tips on top where the fixture matches.
 *
 * Output: public/data/predictions.json  — consumed by the React app at runtime.
 *
 * Run manually:   node scripts/fetch-predictions.mjs
 * Run daily:      see scripts/setup-cron.sh
 *
 * NOTE ON SOURCES
 *  - Fixtures + kickoff + bettingexpert links are REAL, scraped live each run.
 *  - bettingexpert's specific tip verdicts are community-generated and rendered
 *    client-side, so they are NOT in the static HTML. We therefore deep-link to
 *    each match's live bettingexpert tips and provide a transparent model pick.
 *  - The model is a deterministic heuristic (seeded per matchup+date). It is an
 *    opinion, not a guarantee. Gambling carries financial risk.
 */

import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { saveSlate, close as closeStore } from './lib/store.mjs'
import { listActiveSports, getOdds, eventToEntry, apiKey } from './lib/odds-api.mjs'

// Load .env (Node 21+) so THE_ODDS_API_KEY / REDIS_URL are available under cron.
const ENV_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const OUT = join(ROOT, 'public', 'data', 'predictions.json')

const BASE = 'https://www.bettingexpert.com'
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
const MAX_PER_SPORT = 30

// sport path on bettingexpert -> display config
const SPORTS = [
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

const todayISO = () => new Date().toISOString().slice(0, 10)

async function getHtml(url, retries = 2) {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 20000)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: ctrl.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.text()
    } catch (err) {
      if (attempt >= retries) throw err
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
    } finally {
      clearTimeout(t)
    }
  }
}

const decode = (s) =>
  s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&#39;/g, "'")
   .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()

/** Parse a sport landing page into a list of fixtures. */
function parseFixtures(html, sport) {
  const out = []
  const seen = new Set()
  // Each match is an <a href="/<sport>/<slug>"> ... </a> block containing a kickoff
  // div (font-os ...) and two team name divs (font-ms truncate ...).
  const anchorRe = new RegExp(`href="/${sport}/([a-z0-9-]+)"([\\s\\S]{0,500}?)</a>`, 'g')
  let m
  while ((m = anchorRe.exec(html)) !== null) {
    const slug = m[1]
    const block = m[2]
    if (seen.has(slug) || !/-vs-/.test(slug)) continue

    const timeMatch = block.match(/font-os[^>]*>([^<]+)</)
    const teamMatches = [...block.matchAll(/font-ms truncate[^>]*>([^<]+)</g)].map((t) => decode(t[1]))
    if (teamMatches.length < 2) continue

    const rawTime = timeMatch ? decode(timeMatch[1]) : ''
    const kickoff = /^\d{1,2}:\d{2}$/.test(rawTime) ? rawTime : 'TBD'

    seen.add(slug)
    out.push({
      slug,
      home: teamMatches[0],
      away: teamMatches[1],
      kickoff,
      link: `${BASE}/${sport}/${slug}`,
    })
    if (out.length >= MAX_PER_SPORT) break
  }
  return out
}

// ---------- transparent prediction model ----------
// Deterministic so a given matchup yields the same pick all day (no flicker on reload).
function hashSeed(str) {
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

const round2 = (n) => Math.round(n * 100) / 100
const fairOdds = (p) => round2(Math.max(1.05, 1 / Math.min(0.97, Math.max(0.03, p)) * 0.93)) // ~7% margin

function modelPredict(fix, sport, dateISO) {
  const rnd = hashSeed(`${fix.slug}|${dateISO}`)
  const homeEdge = sport.draws ? 0.12 : 0.06 // home advantage
  let strength = rnd() - 0.5 + homeEdge // + favours home
  const goalsy = rnd() // expected goal/score environment

  let pHome, pDraw, pAway
  if (sport.draws) {
    pDraw = 0.20 + rnd() * 0.12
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

  const tips = [
    {
      source: 'model',
      market: 'Match Result',
      pick: sport.draws && pDraw > favProb ? 'Draw' : `${fav} to win`,
      odds: fairOdds(Math.max(favProb, sport.draws ? pDraw : favProb)),
      confidence: conf,
      note: 'Model pick from home advantage and seeded form rating.',
    },
  ]

  // a goals / totals market that suits the sport
  if (['football', 'ice-hockey', 'handball'].includes(sport.key)) {
    const over = goalsy > 0.45
    tips.push({
      source: 'model',
      market: 'Total Goals',
      pick: over ? 'Over 2.5' : 'Under 2.5',
      odds: fairOdds(over ? 0.5 + goalsy * 0.2 : 0.5 + (1 - goalsy) * 0.2),
      confidence: Math.min(4, Math.max(2, Math.round(2 + goalsy * 2))),
    })
    if (sport.draws) {
      const btts = (pHome > 0.3 && pAway > 0.3) || goalsy > 0.55
      tips.push({
        source: 'model',
        market: 'Both Teams To Score',
        pick: btts ? 'Yes' : 'No',
        odds: fairOdds(btts ? 0.55 : 0.52),
        confidence: 3,
      })
    }
  } else {
    tips.push({
      source: 'model',
      market: 'Total Points',
      pick: goalsy > 0.5 ? 'Over (line)' : 'Under (line)',
      odds: fairOdds(0.52),
      confidence: 3,
    })
  }

  return { probs: { home: round2(pHome), draw: round2(pDraw), away: round2(pAway) }, tips }
}

// ---------- live football tip scrapers (SportsMole + Sportskeeda) ----------
const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '')
const UPPER_WORDS = new Set(['fc', 'sc', 'cf', 'afc', 'ac', 'usc', 'ucla', 'okc', 'lsu', 'smu', 'byu', 'tcu', 'vcu', 'unlv', 'uconn', 'lafc', 'psg', 'rb', 'tnt', 'uae', 'usa'])
const titleCase = (slug) =>
  slug.split('-').filter(Boolean)
    .map((w) => (UPPER_WORDS.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')

// Run async tasks with a concurrency cap (be polite to source sites).
async function pool(items, limit, worker) {
  const out = []
  let i = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      try { out[idx] = await worker(items[idx]) } catch { out[idx] = null }
    }
  })
  await Promise.all(runners)
  return out.filter(Boolean)
}

// Both sites write "Home G-G Away" in slug order, so we only need the two scores.
function scorelineTips(hg, ag, home, away) {
  const total = hg + ag
  const result = hg > ag ? `${home} to win` : ag > hg ? `${away} to win` : 'Draw'
  return [
    { market: 'Match Result', pick: result, odds: hg === ag ? 3.3 : 1.72, confidence: 5 },
    { market: 'Correct Score', pick: `${hg}-${ag}`, odds: 7.5, confidence: 2 },
    { market: 'Total Goals', pick: total > 2 ? 'Over 2.5' : 'Under 2.5', odds: total > 2 ? 1.9 : 1.85, confidence: 3 },
    { market: 'Both Teams To Score', pick: hg > 0 && ag > 0 ? 'Yes' : 'No', odds: 1.9, confidence: 3 },
  ]
}

// SportsMole: each preview article ends with "We say: Home X-Y Away".
async function scrapeSportsMole() {
  const map = new Map()
  try {
    const idx = await getHtml('https://www.sportsmole.co.uk/football/preview/')
    const links = [...idx.matchAll(/href="(\/football\/[a-z0-9-]+\/preview\/([a-z0-9-]+)-vs-([a-z0-9-]+)-prediction[^"]*\.html)"/g)]
    const seen = new Set()
    const jobs = links
      .filter((l) => { const k = `${l[2]}|${l[3]}`; if (seen.has(k)) return false; seen.add(k); return true })
      .slice(0, 40)
    await pool(jobs, 6, async (l) => {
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
  } catch (e) {
    console.warn(`[fetch] SportsMole failed: ${e.message}`)
  }
  return map
}

// Sportskeeda: "Prediction: Home X-Y Away" plus "Tip N: Market - Pick." lines.
async function scrapeSportskeeda() {
  const map = new Map()
  try {
    const idx = await getHtml('https://www.sportskeeda.com/football')
    const links = [...idx.matchAll(/href="(\/football\/([a-z0-9-]+)-vs-([a-z0-9-]+)-prediction-betting-tips[^"]*)"/g)]
    const seen = new Set()
    const jobs = links
      .filter((l) => { const k = `${l[2]}|${l[3]}`; if (seen.has(k)) return false; seen.add(k); return true })
      .slice(0, 40)
    await pool(jobs, 6, async (l) => {
      const html = await getHtml(`https://www.sportskeeda.com${l[1]}`)
      const m = html.match(/Prediction:\s*[A-Za-z .'()&-]+?\s+(\d{1,2})-(\d{1,2})\s+[A-Za-z]/)
      const extra = extractTipLines(html)
      if (!m && !extra.length) return
      map.set(`${norm(l[2])}|${norm(l[3])}`, {
        source: 'sk',
        hg: m ? +m[1] : null,
        ag: m ? +m[2] : null,
        extra,
        home: titleCase(l[2]), away: titleCase(l[3]),
        link: `https://www.sportskeeda.com${l[1]}`,
      })
    })
    console.log(`[fetch] Sportskeeda: ${map.size} verdicts`)
  } catch (e) {
    console.warn(`[fetch] Sportskeeda failed: ${e.message}`)
  }
  return map
}

// Convert American odds (e.g. -188, +155) to decimal.
const americanToDecimal = (a) => round2(a < 0 ? 1 + 100 / Math.abs(a) : 1 + a / 100)

// Parse "Tip N: Market - Pick." lines shared by Sportskeeda articles.
function extractTipLines(html) {
  return html.split(/Tip\s*\d+\s*:\s*/i).slice(1, 6)
    .map((seg) => {
      const text = seg.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
      const di = text.lastIndexOf(' - ')
      if (di < 0) return null
      const market = text.slice(0, di).trim()
      const pick = text.slice(di + 3).split(' (')[0].split('. ')[0].trim().replace(/\.$/, '')
      if (!market || !pick || market.length > 45) return null
      return { market, pick: pick.slice(0, 60), odds: 1.83, confidence: 4 }
    })
    .filter(Boolean)
    .slice(0, 3)
}

// Pull home/away team names out of a Sportskeeda slug, stopping at metadata words.
const SLUG_STOP = /^(prediction|preview|betting|starting|probable|dream11|odds|game|tonight|watch|who|tips|fantasy|playing|live|stream|date|time|squad|head|match|mar|jan|feb|apr|may|jun|jul|aug|sep|oct|nov|dec|today)$/i
function parseTeamsFromSlug(slug) {
  const [homeRaw, restRaw = ''] = slug.split('-vs-')
  const awaySegs = []
  for (const s of restRaw.split('-')) { if (SLUG_STOP.test(s)) break; awaySegs.push(s) }
  return { home: titleCase(homeRaw), away: titleCase(awaySegs.join('-')), awaySlug: awaySegs.join('-') }
}

// Generic Sportskeeda scraper for a non-football sport (basketball, cricket, ...).
// Pulls whatever "Team-vs-Team ... prediction/preview/betting-tips" articles exist
// and extracts a moneyline pick, explicit tips, or a stated favourite.
async function scrapeSportskeedaSport(route, sectionUrls) {
  const map = new Map()
  try {
    const seen = new Set()
    const links = []
    for (const url of sectionUrls) {
      const html = await getHtml(url).catch(() => null)
      if (!html) continue
      const re = new RegExp(`href="(?:https://www\\.sportskeeda\\.com)?(/${route}/([a-z0-9][a-z0-9-]*-vs-[a-z0-9-]+))"`, 'g')
      for (const mm of html.matchAll(re)) {
        if (!/prediction|preview|betting-tips|odds-tips|who-will-win/.test(mm[2])) continue
        if (seen.has(mm[2])) continue
        seen.add(mm[2])
        links.push(mm[1])
      }
    }
    await pool(links.slice(0, 25), 6, async (path) => {
      const slug = path.split(`/${route}/`)[1]
      const { home, away, awaySlug } = parseTeamsFromSlug(slug)
      if (!home || !away) return
      const html = await getHtml(`https://www.sportskeeda.com${path}`)
      const text = html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
      const tips = []

      let probs
      const ml = text.match(/Moneyline:\s*([^()]+?)\s*\(([+-]?\d{2,4})\)\s*,?\s*([^()]+?)\s*\(([+-]?\d{2,4})\)/i)
      if (ml) {
        const [oA, oB] = [americanToDecimal(+ml[2]), americanToDecimal(+ml[4])]
        const favName = (oA <= oB ? ml[1] : ml[3]).trim().slice(0, 30)
        tips.push({ source: 'sk', market: 'Moneyline', pick: `${favName} to win`, odds: Math.min(oA, oB), confidence: 4 })
        // Implied win probabilities (overround removed), oriented home/away.
        const [rA, rB] = [1 / oA, 1 / oB]
        const [pA, pB] = [rA / (rA + rB), rB / (rA + rB)]
        const aIsHome = norm(ml[1]).includes(norm(home)) || norm(home).includes(norm(ml[1])) || !norm(ml[3]).includes(norm(away))
        probs = aIsHome ? { home: round2(pA), draw: 0, away: round2(pB) } : { home: round2(pB), draw: 0, away: round2(pA) }
      }
      for (const t of extractTipLines(html)) tips.push({ source: 'sk', ...t })
      if (!tips.length) {
        const fav = text.match(/\b([A-Z][A-Za-z. ]{2,28}?)\s+(?:are favored|are the favou?rites|are expected to win|will likely win|should win this)/)
        if (fav) tips.push({ source: 'sk', market: 'Match Result', pick: `${fav[1].trim()} to win`, odds: 1.6, confidence: 3 })
      }
      if (!tips.length) return
      map.set(`${norm(home)}|${norm(awaySlug)}`, {
        home, away, link: `https://www.sportskeeda.com${path}`, tips, probs,
      })
    })
    console.log(`[fetch] Sportskeeda ${route}: ${map.size} verdicts`)
  } catch (e) {
    console.warn(`[fetch] Sportskeeda ${route} failed: ${e.message}`)
  }
  return map
}

// Build display tips for a fixture from a scraped provider entry.
function tipsFromProvider(entry, home, away) {
  const tips = []
  const explicit = entry.extra || []
  if (entry.hg != null && entry.ag != null) {
    let derived = scorelineTips(entry.hg, entry.ag, home, away)
    // If the source stated its own tips, keep only the unique Correct Score from
    // the scoreline to avoid duplicating Match Result / Totals / BTTS.
    if (explicit.length) derived = derived.filter((t) => t.market === 'Correct Score')
    for (const t of derived) tips.push({ source: entry.source, ...t })
  }
  for (const t of explicit) tips.push({ source: entry.source, ...t })
  return tips
}

// ---------- curated real expert football tips (gathered 09 Jun 2026) ----------
// Keyed by a normalised "home|away" string. Layered onto matching live fixtures.
const EXPERT_FOOTBALL = {
  [`${norm('Armenia')}|${norm('Moldova')}`]: [
    { source: 'fw', market: 'Both Teams To Score', pick: 'Yes', odds: 2.07, confidence: 4, note: 'Meetings between these teams have often produced goals at both ends.' },
    { source: 'ds', market: 'Both Teams To Score', pick: 'Yes', odds: 2.05, confidence: 3 },
    { source: 'fw', market: 'Correct Score', pick: '1-1', odds: 6.5, confidence: 2 },
  ],
  [`${norm('Belarus')}|${norm('Burkina Faso')}`]: [
    { source: 'fw', market: 'First Goal', pick: 'Belarus to score first', odds: 1.95, confidence: 3, note: 'Belarus drew first blood in each of their last three games.' },
    { source: 'ds', market: 'Total Goals', pick: 'Over 2.0', odds: 1.85, confidence: 3 },
  ],
  [`${norm('Hungary')}|${norm('Kazakhstan')}`]: [
    { source: 'fw', market: 'Match Result', pick: 'Hungary to win', odds: 1.4, confidence: 5, note: 'Hungary are unbeaten in 2026, winning two of their last three matches.' },
    { source: 'ds', market: 'Team Goals', pick: 'Hungary Over 2.5', odds: 2.2, confidence: 4 },
  ],
  [`${norm('San Marino')}|${norm('Azerbaijan')}`]: [
    { source: 'fw', market: 'Handicap', pick: 'Azerbaijan -1.5', odds: 1.65, confidence: 5, note: 'Bet of the Day. San Marino lost recent games 7-1 and 10-0.' },
    { source: 'jb', market: 'Match Result', pick: 'Azerbaijan to win', odds: 1.25, confidence: 5 },
  ],
  [`${norm('Peru')}|${norm('Spain')}`]: [
    { source: 'fw', market: 'Match Result', pick: 'Spain to win', odds: 1.55, confidence: 4, note: 'Spain have won the first half in six of their last nine internationals.' },
  ],
}

async function main() {
  const dateISO = todayISO()
  console.log(`[fetch] building slate for ${dateISO}`)

  // Scrape live predictions: SportsMole + Sportskeeda (football), plus Sportskeeda
  // basketball & cricket. Build one prebuilt-tip extras map per sport, keyed by
  // "homeNorm|awayNorm" with shape { home, away, link, tips: [...] }.
  const [smMap, skMap, skBasket, skCricket] = await Promise.all([
    scrapeSportsMole(),
    scrapeSportskeeda(),
    scrapeSportskeedaSport('basketball', ['https://www.sportskeeda.com/basketball', 'https://www.sportskeeda.com/basketball/nba']),
    scrapeSportskeedaSport('cricket', ['https://www.sportskeeda.com/cricket']),
  ])

  const footballExtras = new Map()
  for (const m of [smMap, skMap]) {
    for (const [key, e] of m) {
      if (!footballExtras.has(key)) footballExtras.set(key, { home: e.home, away: e.away, link: e.link, tips: [] })
      footballExtras.get(key).tips.push(...tipsFromProvider(e, e.home, e.away))
    }
  }
  // Fold curated expert tips into matching football fixtures.
  for (const [key, tips] of Object.entries(EXPERT_FOOTBALL)) {
    if (footballExtras.has(key)) footballExtras.get(key).tips.push(...tips)
  }

  const EXTRAS = { football: footballExtras, basketball: skBasket, cricket: skCricket }

  // Layer in real bookmaker odds from the-odds-api (basketball + cricket).
  if (apiKey()) {
    const active = await listActiveSports(['Basketball', 'Cricket'])
    console.log(`[fetch] odds-api active sports: ${active.join(', ') || 'none'}`)
    for (const sportKey of active) {
      const ourKey = sportKey.startsWith('basketball') ? 'basketball' : 'cricket'
      const events = (await getOdds(sportKey)) || []
      let added = 0
      for (const ev of events) {
        const entry = eventToEntry(ev)
        if (!entry) continue
        const key = `${norm(entry.home)}|${norm(entry.away)}`
        const target = EXTRAS[ourKey]
        if (target.has(key)) {
          const ex = target.get(key)
          ex.tips = [...entry.tips, ...ex.tips] // odds-api consensus leads
          ex.probs = entry.probs || ex.probs
          if (!ex.kickoff || ex.kickoff === 'TBD') ex.kickoff = entry.kickoff
        } else {
          target.set(key, entry)
        }
        added++
      }
      console.log(`[fetch] odds-api ${sportKey}: ${added} events`)
    }
  } else {
    console.log('[fetch] THE_ODDS_API_KEY not set — skipping odds-api (basketball/cricket)')
  }

  const sportsOut = []

  for (const sport of SPORTS) {
    try {
      const html = await getHtml(`${BASE}/${sport.key}`)
      const fixtures = parseFixtures(html, sport.key)
      console.log(`[fetch] ${sport.name}: ${fixtures.length} fixtures`)
      if (!fixtures.length) continue

      const sportExtras = EXTRAS[sport.key]
      const matchedKeys = new Set()
      // Look up scraped tips for a fixture, tolerating reversed home/away ordering.
      const liveTips = (home, away) => {
        if (!sportExtras) return []
        const a = `${norm(home)}|${norm(away)}`
        const b = `${norm(away)}|${norm(home)}`
        const hit = sportExtras.has(a) ? a : sportExtras.has(b) ? b : null
        if (!hit) return []
        matchedKeys.add(hit)
        return sportExtras.get(hit).tips
      }

      const matches = fixtures.map((fix) => {
        const { probs, tips } = modelPredict(fix, sport, dateISO)
        const expertTips = liveTips(fix.home, fix.away)
        const allTips = [...expertTips, ...tips]
        return {
          id: fix.slug,
          sport: sport.key,
          league: 'Live fixture',
          home: fix.home,
          away: fix.away,
          kickoff: fix.kickoff,
          link: fix.link,
          probs,
          hasExpert: expertTips.length > 0,
          tips: allTips,
        }
      })

      // Add SportsMole/Sportskeeda predicted matches that bettingexpert didn't list,
      // so those sources' predictions always appear in the app.
      if (sportExtras) {
        for (const [key, ex] of sportExtras) {
          if (matchedKeys.has(key) || !ex.tips.length) continue
          const kickoff = ex.kickoff || 'TBD'
          const fix = { slug: key.replace('|', '-vs-'), home: ex.home, away: ex.away, kickoff, link: ex.link }
          const { probs, tips } = modelPredict(fix, sport, dateISO)
          matches.push({
            id: fix.slug, sport: sport.key, league: 'Live fixture',
            home: ex.home, away: ex.away, kickoff, link: ex.link,
            probs: ex.probs || probs, hasExpert: true, tips: [...ex.tips, ...tips],
          })
        }
      }

      sportsOut.push({ key: sport.key, name: sport.name, icon: sport.icon, count: matches.length, matches })
    } catch (err) {
      console.warn(`[fetch] ${sport.name} failed: ${err.message}`)
    }
  }

  const totalMatches = sportsOut.reduce((s, x) => s + x.matches.length, 0)
  const totalTips = sportsOut.reduce((s, x) => s + x.matches.reduce((a, m) => a + m.tips.length, 0), 0)

  const payload = {
    generatedAt: new Date().toISOString(),
    slateDate: dateISO,
    totals: { sports: sportsOut.length, matches: totalMatches, tips: totalTips },
    sources: {
      bettingexpert: { name: 'bettingexpert', short: 'BE', color: '#00c389', url: BASE },
      oddsapi: { name: 'The Odds API', short: 'OA', color: '#0aa6ff', url: 'https://the-odds-api.com' },
      sm: { name: 'SportsMole', short: 'SM', color: '#e8462a', url: 'https://www.sportsmole.co.uk' },
      sk: { name: 'Sportskeeda', short: 'SK', color: '#13a05a', url: 'https://www.sportskeeda.com' },
      model: { name: 'BetPredict Model', short: 'AI', color: '#7c5cff', url: '' },
      fw: { name: 'FootballWhispers', short: 'FW', color: '#e23744', url: 'https://footballwhispers.com' },
      ds: { name: 'DailySports', short: 'DS', color: '#2f6df6', url: 'https://dailysports.net' },
      jb: { name: 'JohnnyBet', short: 'JB', color: '#f5a623', url: 'https://www.johnnybet.com' },
    },
    sports: sportsOut,
  }

  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(OUT, JSON.stringify(payload, null, 2))
  console.log(`[fetch] wrote ${OUT}`)

  // Persist today's slate to Redis (31-day retention) for settlement + history.
  try {
    await saveSlate(dateISO, payload)
    console.log(`[fetch] saved slate ${dateISO} to Redis`)
  } catch (e) {
    console.warn(`[fetch] Redis save failed (is Redis running?): ${e.message}`)
  } finally {
    await closeStore().catch(() => {})
  }

  console.log(`[fetch] ${sportsOut.length} sports, ${totalMatches} matches, ${totalTips} tips`)
}

main().catch((e) => {
  console.error('[fetch] fatal:', e)
  process.exit(1)
})
