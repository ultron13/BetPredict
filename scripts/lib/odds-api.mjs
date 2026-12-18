// the-odds-api v4 client. Provides real bookmaker odds (for predictions) and
// completed scores (for settling those predictions). Free tier: 500 req/month.
//
// Set THE_ODDS_API_KEY in .env to activate. Without it, all calls no-op so the
// rest of the pipeline keeps working.

import { demargin } from '../../shared/odds.mjs'
import { meanInterval } from '../../shared/value.mjs'
import { logger } from '../../shared/logger.mjs'
import { impliedGoals } from '../../shared/models/implied-goals.mjs'

/**
 * The parts of the Odds API's v4 event the pipeline reads (https://the-odds-api.com/liveapi/guides/v4/).
 * @typedef {{ name: string, price: number, point?: number }} OddsOutcome
 * @typedef {{ key: string, last_update?: string, outcomes?: OddsOutcome[] }} OddsMarket
 * @typedef {{ key?: string, title?: string, last_update?: string, markets?: OddsMarket[] }} OddsBookmaker
 * @typedef {{ home_team: string, away_team: string, commence_time?: string, bookmakers?: OddsBookmaker[] }} OddsEvent
 * @typedef {{ key: string, group?: string, active?: boolean }} OddsSport
 * @typedef {'home' | 'draw' | 'away'} Side
 */

const BASE = 'https://api.the-odds-api.com/v4'
export const apiKey = () => process.env.THE_ODDS_API_KEY || null

// Failures are recorded (not thrown) so ingestion continues; the fetcher reads them
// into the slate's integration report. The API key is never logged or recorded.
/** @type {string[]} */
let errors = []
export const takeErrors = () => { const e = errors; errors = []; return e }
/** @type {number | null} */
let lastRemaining = null
export const requestsRemaining = () => lastRemaining

/**
 * GET `path` with the key; the parsed body, or null with the failure recorded. Callers check
 * the body's shape (scripts/lib/feed-validation.mjs for scores).
 * @param {string} path
 * @param {Record<string, string>} [params]
 */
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
      logger('info', 'odds_api_quota', { path, remaining: Number(remaining) })
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
    return await res.json()
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    logger('warn', 'odds_api_failed', { path, error: message })
    errors.push(`${path}: ${message}`)
    return null
  } finally {
    clearTimeout(t)
  }
}

/**
 * Listing sports is free and does not count against the quota.
 * @param {string[]} [groups]
 * @returns {Promise<string[]>}
 */
export async function listActiveSports(groups = ['Basketball', 'Cricket']) {
  /** @type {OddsSport[] | null} */
  const all = await call('/sports', { all: 'false' })
  if (!all) return []
  return all.filter((s) => s.active && groups.includes(s.group ?? '')).map((s) => s.key)
}

/** @param {string} sportKey @param {{ markets?: string, regions?: string }} [opts] */
export const getOdds = (sportKey, { markets = 'h2h', regions = 'us,uk' } = {}) =>
  call(`/sports/${sportKey}/odds`, { regions, markets, oddsFormat: 'decimal' })

// Football leagues to price. Each request costs (markets × regions) credits, so the
// default is the five biggest leagues with 1X2 + totals from UK books: 2 credits each,
// 10 per fetch. ODDS_API_FOOTBALL_LEAGUES overrides it (comma-separated keys from
// /v4/sports, or "none").
export const DEFAULT_FOOTBALL_LEAGUES = ['soccer_epl', 'soccer_spain_la_liga', 'soccer_italy_serie_a', 'soccer_germany_bundesliga', 'soccer_france_ligue_one']
export function footballLeagues() {
  const raw = process.env.ODDS_API_FOOTBALL_LEAGUES
  if (raw == null || raw.trim() === '') return DEFAULT_FOOTBALL_LEAGUES
  if (raw.trim().toLowerCase() === 'none') return []
  return raw.split(',').map((s) => s.trim()).filter(Boolean)
}
export const FOOTBALL_ODDS = { markets: 'h2h,totals', regions: 'uk' }

/** @param {string} sportKey */
export const getScores = (sportKey, daysFrom = 3) =>
  call(`/sports/${sportKey}/scores`, { daysFrom: String(daysFrom) })

const round2 = (/** @type {number} */ n) => Math.round(n * 100) / 100

// Average each outcome's price across all bookmakers for a stable consensus (the
// consensus definition of Kaunitz, Zhong & Kreiner 2017). Also returns how many
// bookmakers priced the market and their latest update time.
/** @param {OddsEvent} event */
function consensusH2H(event) {
  /** @type {Record<string, { sum: number, n: number }>} */
  const tally = {}
  let books = 0
  /** @type {number | null} */
  let latest = null
  for (const bk of event.bookmakers || []) {
    const mkt = (bk.markets || []).find((m) => m.key === 'h2h')
    if (!mkt) continue
    books += 1
    const t = Date.parse(mkt.last_update || bk.last_update || '')
    if (Number.isFinite(t) && (latest == null || t > latest)) latest = t
    for (const o of mkt.outcomes || []) {
      tally[o.name] ??= { sum: 0, n: 0 }
      tally[o.name].sum += o.price
      tally[o.name].n += 1
    }
  }
  /** @type {Record<string, number>} */
  const avg = {}
  for (const [name, { sum, n }] of Object.entries(tally)) if (n) avg[name] = sum / n
  return { avg, books, latest }
}

// The Over/Under consensus at one line: average each side's price over the bookmakers
// that priced both sides at that line.
const TOTALS_LINE = 2.5
/** @param {OddsEvent} event */
function consensusTotals(event, line = TOTALS_LINE) {
  let over = 0
  let under = 0
  let books = 0
  for (const bk of event.bookmakers || []) {
    const mkt = (bk.markets || []).find((m) => m.key === 'totals')
    const at = (/** @type {string} */ name) => (mkt?.outcomes || []).find((o) => o.name === name && o.point === line)?.price
    const o = at('Over')
    const u = at('Under')
    if (!(o != null && u != null && o > 1 && u > 1)) continue
    over += o
    under += u
    books += 1
  }
  return books ? { line, over: over / books, under: under / books, books } : null
}

/**
 * Per-book view of the match-result market: each book that priced every outcome gives one
 * margin-free probability per outcome (the same method as the consensus); `best` is the
 * highest price per outcome over all books, with the book's name.
 * @param {OddsEvent} event
 * @param {string[]} names
 */
export function bookSpread(event, names) {
  /** @type {Record<string, number[]>} */
  const probs = {}
  /** @type {Record<string, { price: number, book: string }>} */
  const best = {}
  let complete = 0
  for (const bk of event.bookmakers || []) {
    const mkt = (bk.markets || []).find((m) => m.key === 'h2h')
    if (!mkt) continue
    /** @type {Record<string, number | undefined>} */
    const price = Object.fromEntries((mkt.outcomes || []).map((o) => [o.name, o.price]))
    for (const n of names) {
      const p = price[n]
      if (p != null && Number.isFinite(p) && p > 1 && !((best[n]?.price ?? -Infinity) >= p)) best[n] = { price: round2(p), book: String(bk.title || bk.key || 'bookmaker').slice(0, 60) }
    }
    if (!names.every((n) => Number.isFinite(price[n]) && Number(price[n]) > 1)) continue
    let dm
    try { dm = demargin(names.map((n) => Number(price[n]))) } catch { continue }
    complete++
    names.forEach((n, i) => { (probs[n] ??= []).push(dm.probs[i]) })
  }
  return { probs, best, complete }
}

const hhmm = (/** @type {string} */ iso) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })

// Convert an odds-api event into the fetcher's extras shape:
// { home, away, link, kickoff, tips:[...], probs:{home,draw,away}, market }
// `probs` are the margin-free market probabilities (power method), unrounded; `market`
// records how they were made: { method, param, booksum, bookmakers, snapshotAt }.
/** @param {OddsEvent} event @param {{ now?: Date }} [opts] */
export function eventToEntry(event, { now = new Date() } = {}) {
  const { avg, books, latest } = consensusH2H(event)
  const names = Object.keys(avg)
  if (names.length < 2) return null
  const home = event.home_team
  const away = event.away_team
  const drawName = names.find((n) => /draw/i.test(n))

  let dm
  try {
    dm = demargin(names.map((n) => avg[n]))
  } catch {
    return null // a price at or below 1.00 is not a usable book
  }
  const pOf = Object.fromEntries(names.map((n, i) => [n, dm.probs[i]]))
  const prob = (/** @type {string} */ n) => pOf[n] ?? 0
  const spread = bookSpread(event, names)
  /** @returns {Side | null} */
  const side = (/** @type {string} */ n) => (n === home ? 'home' : n === away ? 'away' : n === drawName ? 'draw' : null)
  // Phase 3: each outcome's 95 % interval over the books' own margin-free estimates, and the
  // best price on offer with its bookmaker (shared/value.mjs turns these into EV intervals).
  /** @type {Partial<Record<Side, number[]>>} */
  const intervals = {}
  /** @type {Partial<Record<Side, { price: number, book: string }>>} */
  const best = {}
  for (const n of names) {
    const k = side(n)
    if (!k) continue
    const mi = meanInterval(spread.probs[n] ?? [])
    if (mi?.interval) intervals[k] = mi.interval.map((x) => Math.round(x * 1e4) / 1e4)
    if (spread.best[n]) best[k] = spread.best[n]
  }

  const probs = {
    home: prob(home),
    draw: drawName ? prob(drawName) : 0,
    away: prob(away),
  }

  // At least two names, at most one of them the draw: there is always a favourite.
  const fav = /** @type {string} */ (names.filter((n) => n !== drawName).sort((a, b) => avg[a] - avg[b])[0])
  const market = drawName ? 'Match Result' : 'Moneyline'
  // Market favourite at the consensus price. Confidence is not invented: the implied
  // probability (probs, probsSource 'market') is the market's own measure.
  const drawFav = drawName && probs.draw > Math.max(probs.home, probs.away)
  const tips = [{
    source: 'oddsapi',
    market,
    pick: drawFav ? 'Draw' : `${fav} to win`,
    odds: round2(avg[drawFav ? /** @type {string} */ (drawName) : fav]),
    oddsKind: 'bookmaker',
    confidence: null,
    bookmakers: books,
  }]

  // Football: the Over/Under 2.5 market and the Dixon–Coles goal rates that reproduce
  // both markets (shared/models/implied-goals.mjs). Without totals the goal level is
  // assumed from 1X2 alone and flagged so.
  let totals
  let goals
  if (drawName) {
    const t = consensusTotals(event)
    if (t) {
      const tm = demargin([t.over, t.under])
      totals = { line: t.line, over: round2(t.over), under: round2(t.under), probs: { over: tm.probs[0], under: tm.probs[1] }, method: tm.method, booksum: tm.booksum, bookmakers: t.books }
    }
    try {
      const g = impliedGoals({ ...probs, ...(totals ? { over25: totals.probs.over } : {}) })
      goals = { model: g.model, lambda: g.lambda, mu: g.mu, rho: g.rho, sse: g.sse, totalsAssumed: g.totalsAssumed, fitted: g.fitted }
    } catch {
      goals = undefined // probabilities the solver rejects: no goal model rather than a wrong one
    }
  }

  return {
    home,
    away,
    link: 'https://the-odds-api.com',
    ...(totals ? { totals } : {}),
    ...(goals ? { goals } : {}),
    kickoff: event.commence_time ? hhmm(event.commence_time) : 'TBD',
    ...(event.commence_time ? { kickoffUtc: new Date(event.commence_time).toISOString() } : {}),
    tips,
    probs,
    probsSource: 'market',
    market: {
      method: dm.method,
      param: dm.param,
      booksum: dm.booksum,
      bookmakers: books,
      ...(Object.keys(intervals).length ? { intervals, intervalBooks: spread.complete } : {}),
      ...(Object.keys(best).length ? { best } : {}),
      snapshotAt: new Date(latest ?? now).toISOString(),
      ...(Number.isFinite(Date.parse(event.commence_time ?? '')) ? { commenceAt: new Date(String(event.commence_time)).toISOString() } : {}),
    },
  }
}
