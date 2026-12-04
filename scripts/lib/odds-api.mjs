// the-odds-api v4 client. Provides real bookmaker odds (for predictions) and
// completed scores (for settling those predictions). Free tier: 500 req/month.
//
// Set THE_ODDS_API_KEY in .env to activate. Without it, all calls no-op so the
// rest of the pipeline keeps working.

const BASE = 'https://api.the-odds-api.com/v4'
export const apiKey = () => process.env.THE_ODDS_API_KEY || null

// Failures are recorded (not thrown) so ingestion continues; the fetcher reads them
// into the slate's integration report. The API key is never logged or recorded.
let errors = []
export const takeErrors = () => { const e = errors; errors = []; return e }
let lastRemaining = null
export const requestsRemaining = () => lastRemaining

async function call(path, params = {}) {
  const key = apiKey()
  if (!key) return null
  const qs = new URLSearchParams({ apiKey: key, ...params }).toString()
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 20000)
  try {
    const res = await fetch(`${BASE}${path}?${qs}`, { signal: ctrl.signal })
    const remaining = res.headers.get('x-requests-remaining')
    if (remaining != null) {
      lastRemaining = Number(remaining)
      console.log(`[odds-api] ${path} — ${remaining} requests left`)
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
    return await res.json()
  } catch (e) {
    console.warn(`[odds-api] ${path} failed: ${e.message}`)
    errors.push(`${path}: ${e.message}`)
    return null
  } finally {
    clearTimeout(t)
  }
}

// Listing sports is free and does not count against the quota.
export async function listActiveSports(groups = ['Basketball', 'Cricket']) {
  const all = await call('/sports', { all: 'false' })
  if (!all) return []
  return all.filter((s) => s.active && groups.includes(s.group)).map((s) => s.key)
}

export const getOdds = (sportKey) =>
  call(`/sports/${sportKey}/odds`, { regions: 'us,uk', markets: 'h2h', oddsFormat: 'decimal' })

export const getScores = (sportKey, daysFrom = 3) =>
  call(`/sports/${sportKey}/scores`, { daysFrom: String(daysFrom) })

const round2 = (n) => Math.round(n * 100) / 100

// Average each outcome's price across all bookmakers for a stable consensus.
function consensusH2H(event) {
  const tally = {} // name -> { sum, n }
  for (const bk of event.bookmakers || []) {
    const mkt = (bk.markets || []).find((m) => m.key === 'h2h')
    if (!mkt) continue
    for (const o of mkt.outcomes || []) {
      tally[o.name] ??= { sum: 0, n: 0 }
      tally[o.name].sum += o.price
      tally[o.name].n += 1
    }
  }
  const avg = {}
  for (const [name, { sum, n }] of Object.entries(tally)) if (n) avg[name] = sum / n
  return avg
}

const hhmm = (iso) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })

// Convert an odds-api event into the fetcher's extras shape:
// { home, away, link, kickoff, tips:[...], probs:{home,draw,away} }
export function eventToEntry(event) {
  const avg = consensusH2H(event)
  const names = Object.keys(avg)
  if (names.length < 2) return null
  const home = event.home_team
  const away = event.away_team
  const drawName = names.find((n) => /draw/i.test(n))

  // implied probabilities (overround removed)
  const inv = Object.fromEntries(names.map((n) => [n, 1 / avg[n]]))
  const total = Object.values(inv).reduce((a, b) => a + b, 0)
  const prob = (n) => (inv[n] ? inv[n] / total : 0)

  const probs = {
    home: round2(prob(home)),
    draw: drawName ? round2(prob(drawName)) : 0,
    away: round2(prob(away)),
  }

  const fav = names.filter((n) => n !== drawName).sort((a, b) => avg[a] - avg[b])[0]
  const market = drawName ? 'Match Result' : 'Moneyline'
  // Market favourite at the consensus price. Confidence is not invented: the implied
  // probability (probs, probsSource 'market') is the market's own measure.
  const drawFav = drawName && probs.draw > Math.max(probs.home, probs.away)
  const tips = [{
    source: 'oddsapi',
    market,
    pick: drawFav ? 'Draw' : `${fav} to win`,
    odds: round2(avg[drawFav ? drawName : fav]),
    oddsKind: 'bookmaker',
    confidence: null,
    bookmakers: (event.bookmakers || []).length,
  }]

  return {
    home,
    away,
    link: 'https://the-odds-api.com',
    kickoff: event.commence_time ? hhmm(event.commence_time) : 'TBD',
    tips,
    probs,
    probsSource: 'market',
  }
}
