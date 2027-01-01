// Pure slate assembly: fixtures + scraped extras + model → the payload stored in
// Redis and served to the frontend. No I/O here, so it is fully unit-testable.
import { normName as norm, MODEL_SHORT } from '../../shared/predictions.mjs'
import { BASE, SPORTS, modelPredict, MODEL_UNAVAILABLE_REASON } from './providers.mjs'
import { makeForecasts, mergeForecasts } from '../../shared/forecasts.mjs'
import { laterClosing, stampClosing } from '../../shared/closing.mjs'
import { sameFixture, sameFixtureOnDay, canonicalMarket, dedupeTips, tipKey, kickoffDate } from '../../shared/identity.mjs'

/**
 * The slate model. Stored slates carry more fields than these name; they pass through untouched.
 * @typedef {import('../../shared/predictions.mjs').Tip & { sourceUrl?: string | null, retrievedAt?: string | null,
 *   firstSeenAt?: string | null, note?: string, bookmakers?: number, replacedAt?: string, withdrawnAt?: string, lateAt?: string }} SlTip
 * @typedef {{ home: number, draw: number, away: number }} SlProbs
 * @typedef {{ intervals?: Record<string, unknown>, best?: Record<string, unknown>, [k: string]: unknown }} SlMarket
 * @typedef {{ lambda: number, mu: number, fitted?: { home?: number, away?: number, [k: string]: unknown } | null,
 *   [k: string]: unknown }} SlGoals
 * @typedef {{ home: string, away: string, link?: string | null, tips: SlTip[], kickoffUtc?: string | null, kickoff?: string,
 *   league?: string | null, matchDate?: string | null, probs?: SlProbs | null, probsSource?: string, market?: SlMarket,
 *   totals?: unknown, goals?: SlGoals }} Extra a match as the sources describe it, before it joins a fixture
 * @typedef {import('./providers.mjs').Fixture} Fixture
 * @typedef {import('./providers.mjs').SportDef} SportDef
 * @typedef {{ id: string, sport?: string, league?: string | null, home: string, away: string, kickoff?: string,
 *   kickoffUtc?: string | null, matchDate?: string | null, link?: string | null, probs?: SlProbs | null, probsSource?: string,
 *   market?: SlMarket, modelInfo?: { div: string, fitDate: string, [k: string]: unknown } | null, forecasts?: import('../../shared/forecasts.mjs').Forecasts | null,
 *   hasExpert?: boolean, tips: SlTip[], tipHistory?: SlTip[], formerIds?: string[],
 *   result?: import('./settlement.mjs').MatchResult | null, closing?: import('../../shared/closing.mjs').Closing | null,
 *   resultSource?: import('../../shared/coverage.mjs').ResultSource, [k: string]: unknown }} SlMatch
 * @typedef {{ key: string, name?: string, icon?: string, count?: number, matches: SlMatch[] }} SlSport
 * @typedef {{ status?: string, size: number, ticket?: number, legacy?: boolean, combinedProb?: number | null,
 *   fairOdds?: number | null, legs: Array<import('../../shared/accumulators.mjs').LegRef & { prob?: number | null }>,
 *   [k: string]: unknown }} SlTicket a stored accumulator ticket (built ones and 'insufficient' placeholders)
 * @typedef {{ slateDate: string, generatedAt?: string, sports: SlSport[], totals?: { sports: number, matches: number, tips: number },
 *   accumulators?: SlTicket[], accumulatorsMeta?: { provisional?: boolean, [k: string]: unknown },
 *   combos?: import('../../shared/match-combos.mjs').Combos,
 *   mixed?: { batches?: Array<{ id?: string, tickets?: SlTicket[], [k: string]: unknown }>, [k: string]: unknown }, mixedBatches?: number,
 *   [k: string]: unknown }} SlSlate
 */

/**
 * Football has no double-headers: the same teams with kick-offs on the same date are one
 * match even when the sources' stated times disagree (bettingexpert 21:00 UTC, Sports Mole and
 * Statarea 20:00 UTC for Hibernian v Rangers on 2026-12-07, I-05). Other sports keep the
 * 15-minute rule. Returns 'same', 'reversed' or null like sameFixture.
 */
/**
 * @param {string} sportKey
 * @param {import('../../shared/identity.mjs').FixtureLike} a @param {import('../../shared/identity.mjs').FixtureLike} b
 */
export function sameMatch(sportKey, a, b) {
  const rel = sameFixture(a, b)
  if (rel || sportKey !== 'football') return rel
  // Same teams on the same date, or one team the same and the other spelt another way
  // (live 2026-12-14: "Leicester v Sheff Weds" beside "Leicester v Sheffield Wednesday").
  const da = kickoffDate(a)
  if (!da || da !== kickoffDate(b)) return null
  return sameFixtureOnDay(a, b)
}
import { startedBy, noteLate, setAsideLate } from './pick-lock.mjs'
import { isRetiredModelTip, isResultMarket, pickOutcome, namedOutcome } from '../../shared/predictions.mjs'

/**
 * A source's "<team> to win" written with its own spelling ("Aris") can fail to name the
 * fixture's team ("Aris Limassol") and would be graded void. Restate such a pick with the
 * fixture's name for the side the source meant (its own home/away, flipped when it listed
 * the teams the other way round). Picks that already name a fixture team in full are left as
 * written (I-04); short names that `pickOutcome` also reads ("West Ham") are restated too.
 * @param {SlTip[]} tips @param {{ home: string, away: string }} ex @param {boolean} reversed
 * @param {{ home: string, away: string }} fix
 */
export function restatePicks(tips, ex, reversed, fix) {
  return tips.map((t) => {
    if (!isResultMarket(t.market ?? null) || namedOutcome(t, fix.home, fix.away)) return t
    const o = pickOutcome(t, ex.home, ex.away)
    if (o !== 'home' && o !== 'away') return t
    const side = (o === 'home') !== reversed ? 'home' : 'away'
    return { ...t, pick: `${fix[side]} to win` }
  })
}

export const SCHEMA_VERSION = 2

/** @type {Record<string, { name: string, short: string, color: string, url: string }>} */
export const SOURCES = {
  bettingexpert: { name: 'bettingexpert', short: 'BE', color: '#00c389', url: BASE },
  bet: { name: 'bettingexpert tipsters', short: 'BT', color: '#008f65', url: BASE },
  oddsapi: { name: 'The Odds API', short: 'OA', color: '#0aa6ff', url: 'https://the-odds-api.com' },
  sm: { name: 'SportsMole', short: 'SM', color: '#e8462a', url: 'https://www.sportsmole.co.uk' },
  sk: { name: 'Sportskeeda', short: 'SK', color: '#13a05a', url: 'https://www.sportskeeda.com' },
  sa: { name: 'Statarea', short: 'ST', color: '#d4a017', url: 'https://www.statarea.com' },
  sv: { name: 'SoccerVital', short: 'SV', color: '#2e9e6b', url: 'https://www.soccervital.com' },
  model: { name: 'BetPredict Model', short: MODEL_SHORT, color: '#7c5cff', url: '' },
  fw: { name: 'FootballWhispers', short: 'FW', color: '#e23744', url: 'https://footballwhispers.com' },
  ds: { name: 'DailySports', short: 'DS', color: '#2f6df6', url: 'https://dailysports.net' },
  jb: { name: 'JohnnyBet', short: 'JB', color: '#f5a623', url: 'https://www.johnnybet.com' },
}

// ---------- curated expert football tips (gathered 09 Jun 2026) ----------
// These were published for that day's fixtures only. They are applied on that date
// alone, so a future meeting of the same teams never inherits stale tips.
export const CURATED_DATE = '2026-06-09'
// Gathered by hand on that date from each provider's site (no per-tip page was recorded).
const q = (/** @type {SlTip} */ t) => ({ oddsKind: 'quoted', confidence: null, retrievedAt: CURATED_DATE, ...t })
export const EXPERT_FOOTBALL = {
  [`${norm('Armenia')}|${norm('Moldova')}`]: [
    q({ source: 'fw', market: 'Both Teams To Score', pick: 'Yes', odds: 2.07, note: 'Meetings between these teams have often produced goals at both ends.' }),
    q({ source: 'ds', market: 'Both Teams To Score', pick: 'Yes', odds: 2.05 }),
    q({ source: 'fw', market: 'Correct Score', pick: '1-1', odds: 6.5 }),
  ],
  [`${norm('Belarus')}|${norm('Burkina Faso')}`]: [
    q({ source: 'fw', market: 'First Goal', pick: 'Belarus to score first', odds: 1.95, note: 'Belarus drew first blood in each of their last three games.' }),
    q({ source: 'ds', market: 'Total Goals', pick: 'Over 2.0', odds: 1.85 }),
  ],
  [`${norm('Hungary')}|${norm('Kazakhstan')}`]: [
    q({ source: 'fw', market: 'Match Result', pick: 'Hungary to win', odds: 1.4, note: 'Hungary are unbeaten in 2026, winning two of their last three matches.' }),
    q({ source: 'ds', market: 'Team Goals', pick: 'Hungary Over 2.5', odds: 2.2 }),
  ],
  [`${norm('San Marino')}|${norm('Azerbaijan')}`]: [
    q({ source: 'fw', market: 'Handicap', pick: 'Azerbaijan -1.5', odds: 1.65, note: 'Bet of the Day. San Marino lost recent games 7-1 and 10-0.' }),
    q({ source: 'jb', market: 'Match Result', pick: 'Azerbaijan to win', odds: 1.25 }),
  ],
  [`${norm('Peru')}|${norm('Spain')}`]: [
    q({ source: 'fw', market: 'Match Result', pick: 'Spain to win', odds: 1.55, note: 'Spain have won the first half in six of their last nine internationals.' }),
  ],
}

/**
 * A tip as stored (ING-08, ING-10): its market in the app's vocabulary, the page it came
 * from (`sourceUrl`: the article, or the provider's site when no page is known) and when it
 * was retrieved. Values a tip already carries are kept.
 * @param {SlTip} tip @param {string | null | undefined} pageUrl @param {string} retrievedAt
 * @returns {SlTip}
 */
export function withProvenance(tip, pageUrl, retrievedAt) {
  return {
    ...tip,
    market: canonicalMarket(tip.market),
    sourceUrl: tip.sourceUrl ?? pageUrl ?? SOURCES[String(tip.source)]?.url ?? null,
    retrievedAt: tip.retrievedAt ?? retrievedAt,
  }
}

/** Flip "a-b" correct-score picks when a source listed the teams the other way round. @param {SlTip[]} tips */
export function orientTips(tips) {
  return tips.map((t) => {
    if (!/correct score/i.test(String(t.market))) return t
    const mm = String(t.pick).match(/^(\d+)-(\d+)$/)
    return mm ? { ...t, pick: `${mm[2]}-${mm[1]}` } : t
  })
}

/**
 * Merge per-source scraped maps into one extras map keyed "home|away".
 * @param {Array<Map<string, import('./providers.mjs').ProviderEntry>>} maps
 * @param {(e: import('./providers.mjs').ProviderEntry, home: string, away: string) => SlTip[]} tipsFromProvider
 * @param {string} dateISO
 * @returns {Map<string, Extra>}
 */
export function mergeFootballExtras(maps, tipsFromProvider, dateISO, { curated = true } = {}) {
  /** @type {Map<string, Extra>} */
  const out = new Map()
  for (const m of maps) {
    for (const [key, e] of m) {
      if (!out.has(key)) out.set(key, { home: e.home, away: e.away, link: e.link, tips: [] })
      const x = /** @type {Extra} */ (out.get(key))
      // Each tip keeps the page of the source that published it, not the first source's (I-15).
      x.tips.push(...tipsFromProvider(e, e.home, e.away).map((t) => (t.sourceUrl || !e.link ? t : { ...t, sourceUrl: e.link })))
      // The first source that states a kick-off supplies it (I-02).
      if (e.kickoffUtc && !x.kickoffUtc) Object.assign(x, { kickoffUtc: e.kickoffUtc, kickoff: e.kickoff ?? e.kickoffUtc.slice(11, 16) })
      if (e.league && !x.league) x.league = e.league // the competition a source stated (I-03)
      // A stated date with no time (Sportskeeda's slug): dropOtherDayMatches routes the match
      // by it when no source states a kick-off (2026-12-12).
      if (e.matchDate && !x.matchDate) x.matchDate = e.matchDate
    }
  }
  if (curated && dateISO === CURATED_DATE) {
    for (const [key, tips] of Object.entries(EXPERT_FOOTBALL)) {
      out.get(key)?.tips.push(...tips)
    }
  }
  return out
}

/**
 * Fold an odds-api entry into an extras map (bookmaker consensus leads).
 * @param {Map<string, Extra>} target @param {Extra} entry
 */
export function addOddsEntry(target, entry) {
  const key = `${norm(entry.home)}|${norm(entry.away)}`
  const ex = target.get(key)
  if (ex) {
    ex.tips = [...entry.tips, ...ex.tips]
    ex.probs = entry.probs || ex.probs
    ex.probsSource = entry.probs ? 'market' : ex.probsSource
    if (entry.market) ex.market = entry.market
    if (entry.totals) ex.totals = entry.totals
    if (entry.goals) ex.goals = entry.goals
    if (!ex.kickoff || ex.kickoff === 'TBD') ex.kickoff = entry.kickoff
    if (!ex.kickoffUtc && entry.kickoffUtc) ex.kickoffUtc = entry.kickoffUtc
  } else {
    target.set(key, entry)
  }
}

/**
 * Build one sport's matches from its fixtures and scraped extras.
 * @param {SportDef} sport @param {Fixture[]} fixtures @param {Map<string, Extra> | null | undefined} sportExtras
 * @param {string} dateISO @param {string} [createdAt]
 * @param {import('./models/football-model.mjs').FootballModel | null} [footballModel]
 * @returns {SlMatch[]}
 */
export function buildSportMatches(sport, fixtures, sportExtras, dateISO, createdAt = new Date().toISOString(), footballModel = null) {
  const matchedKeys = new Set()
  // Every scraped or priced entry for this fixture (ING-06): team-name variants and either
  // orientation, kick-offs within 15 minutes when both are known in UTC. Their tips are
  // combined; the first entry with market probabilities supplies them (and its goal model).
  const stamp = (/** @type {SlTip[]} */ tips, /** @type {{ link?: string | null }} */ ex) => tips.map((t) => withProvenance(t, ex.link, createdAt))
  const liveExtra = (/** @type {Fixture} */ fix) => {
    if (!sportExtras) return null
    /** @type {Array<{ ex: Extra, reversed: boolean }>} */
    const hits = []
    for (const [key, ex] of sportExtras) {
      if (matchedKeys.has(key)) continue
      const rel = sameMatch(sport.key, fix, ex)
      if (!rel) continue
      matchedKeys.add(key)
      hits.push({ ex, reversed: rel === 'reversed' })
    }
    if (!hits.length) return null
    const lead = hits.find((h) => h.ex.probs) ?? hits[0]
    const tips = hits.flatMap((h) => stamp(restatePicks(h.reversed ? orientTips(h.ex.tips) : h.ex.tips, h.ex, h.reversed, fix), h.ex))
    return { ex: { ...lead.ex, tips }, reversed: lead.reversed, kickoffUtc: hits.find((h) => h.ex.kickoffUtc)?.ex.kickoffUtc ?? null, matchDate: hits.find((h) => h.ex.matchDate)?.ex.matchDate ?? null }
  }
  /** @returns {SlProbs | null} */
  const marketProbs = (/** @type {Extra} */ ex, /** @type {boolean} */ reversed) => {
    if (!ex.probs) return null
    return reversed ? { home: ex.probs.away, draw: ex.probs.draw, away: ex.probs.home } : ex.probs
  }

  // The market block, oriented to the fixture: per-outcome intervals and best prices swap
  // sides on a reversed listing, like the probabilities.
  const swapSides = (/** @type {Record<string, unknown>} */ o) => (o ? { ...o, home: o.away, away: o.home } : o)
  const marketFor = (/** @type {Extra} */ ex, /** @type {boolean} */ reversed) => {
    if (!reversed || !ex.market) return ex.market
    /** @type {SlMarket} */
    const m = { ...ex.market }
    for (const k of /** @type {const} */ (['intervals', 'best'])) {
      const side = m[k]
      if (side) m[k] = Object.fromEntries(Object.entries(swapSides(side)).filter(([, v]) => v != null))
    }
    return m
  }

  // The market's goal model, oriented to the fixture (a reversed listing swaps λ and μ
  // and the home / away probabilities). Totals do not depend on which side is home.
  const goalFields = (/** @type {Extra} */ ex, /** @type {boolean} */ reversed) => {
    if (!ex.probs) return {}
    /** @type {{ totals?: unknown, goals?: SlGoals }} */
    const out = {}
    if (ex.totals) out.totals = ex.totals
    if (ex.goals) {
      const g = ex.goals
      out.goals = reversed
        ? { ...g, lambda: g.mu, mu: g.lambda, fitted: g.fitted && { ...g.fitted, home: g.fitted.away, away: g.fitted.home } }
        : g
    }
    return out
  }

  const matches = fixtures.map((fix) => /** @type {SlMatch} */ ((() => {
    const hit = liveExtra(fix)
    const mp = hit && marketProbs(hit.ex, hit.reversed)
    const model = modelPredict({ ...fix, league: fix.league ?? hit?.ex.league ?? null }, sport, dateISO, footballModel, mp || null)
    const expertTips = hit ? hit.ex.tips : [] // already oriented to the fixture
    const kickoffUtc = fix.kickoffUtc ?? hit?.kickoffUtc ?? null
    return {
      id: fix.slug,
      sport: sport.key,
      league: fix.league ?? hit?.ex.league ?? null,
      home: fix.home,
      away: fix.away,
      kickoff: fix.kickoff,
      ...(kickoffUtc ? { kickoffUtc } : hit?.matchDate ? { matchDate: hit.matchDate } : {}),
      link: fix.link,
      probs: mp || model.probs || null,
      probsSource: mp ? 'market' : model.probs ? 'model' : 'unavailable',
      ...(mp && hit?.ex.market ? { market: marketFor(hit.ex, hit.reversed) } : {}),
      ...(mp && hit ? goalFields(hit.ex, hit.reversed) : {}),
      ...(model.meta ? { modelInfo: model.meta } : {}),
      forecasts: makeForecasts({ draws: sport.draws, createdAt, marketProbs: mp, market: mp && hit ? marketFor(hit.ex, hit.reversed) : null, modelProbs: model.probs }),
      hasExpert: expertTips.some((t) => t.source !== 'oddsapi'),
      tips: dedupeTips([...expertTips, ...stamp(model.tips, {})]),
    }
  })()))

  // Matches a scraped source covered that bettingexpert didn't list are added as
  // their own fixtures so those sources' predictions always appear.
  if (sportExtras) {
    /** @type {Array<{ entry: Extra, match: SlMatch }>} */
    const added = []
    const ids = new Set(matches.map((m) => m.id))
    // An added match never takes an id already on the slate (a duplicate React key, and the
    // ledger keys matches by id).
    const freeId = (/** @type {string} */ slug) => {
      let id = slug
      for (let n = 2; ids.has(id); n++) id = `${slug}-${n}`
      ids.add(id)
      return id
    }
    for (const [key, ex] of sportExtras) {
      if (matchedKeys.has(key) || !ex.tips.length) continue
      // Two sources covering the same unlisted match make one match, not two.
      const same = added.find((a) => sameMatch(sport.key, a.entry, ex))
      if (same) {
        const tips = stamp(sameMatch(sport.key, same.entry, ex) === 'reversed' ? orientTips(ex.tips) : ex.tips, ex)
        same.match.tips = dedupeTips([...same.match.tips, ...tips])
        same.match.hasExpert ||= tips.some((t) => t.source !== 'oddsapi')
        // The kick-off and competition a later source states are kept too (live 2026-12-13:
        // Western Sydney v Wellington took Sportskeeda's missing time, not SoccerVital's 08:00 UTC).
        if (ex.kickoffUtc && !same.match.kickoffUtc) {
          same.match.kickoffUtc = ex.kickoffUtc
          if (!same.match.kickoff || same.match.kickoff === 'TBD') same.match.kickoff = ex.kickoffUtc.slice(11, 16)
          delete same.match.matchDate
        } else if (ex.matchDate && !same.match.kickoffUtc && !same.match.matchDate) same.match.matchDate = ex.matchDate
        if (ex.league && !same.match.league) same.match.league = ex.league
        continue
      }
      const kickoff = ex.kickoff || 'TBD'
      const fix = { slug: freeId(key.replace('|', '-vs-')), home: ex.home, away: ex.away, kickoff, link: ex.link }
      const model = modelPredict({ ...fix, league: ex.league ?? null }, sport, dateISO, footballModel, ex.probs || null)
      /** @type {SlMatch} */
      const match = {
        id: fix.slug, sport: sport.key, league: ex.league ?? null,
        home: ex.home, away: ex.away, kickoff, link: ex.link,
        probs: ex.probs || model.probs || null,
        probsSource: ex.probs ? 'market' : model.probs ? 'model' : 'unavailable',
        ...(ex.probs && ex.market ? { market: ex.market } : {}),
        ...goalFields(ex, false),
        ...(model.meta ? { modelInfo: model.meta } : {}),
        forecasts: makeForecasts({ draws: sport.draws, createdAt, marketProbs: ex.probs, market: ex.market, modelProbs: model.probs }),
        hasExpert: ex.tips.some((t) => t.source !== 'oddsapi'),
        tips: dedupeTips([...stamp(ex.tips, ex), ...stamp(model.tips, {})]),
        ...(ex.kickoffUtc ? { kickoffUtc: ex.kickoffUtc } : ex.matchDate ? { matchDate: ex.matchDate } : {}),
      }
      matches.push(match)
      added.push({ entry: ex, match })
    }
  }
  return matches
}

/**
 * The model's line in the ingest report: how many matches got model probabilities.
 * @param {SlSport[]} sportsOut @param {unknown} model @param {Date} now
 * @param {boolean} fault a published file is there but unreadable or invalid: a failure, not a model still being tested
 */
function modelReport(sportsOut, model, now, fault) {
  const at = now.toISOString()
  const count = sportsOut.reduce((n, s) => n + s.matches.filter((m) => m.forecasts?.model).length, 0)
  if (count) return { status: 'ok', count, at, note: 'Dixon–Coles from football-data.co.uk results, in leagues where it beat the closing market' }
  if (fault) return { status: 'error', count: 0, at, error: 'The published model file could not be read, so the model is off.' }
  return { status: 'unavailable', count: 0, at, note: model ? "No match today is in a league where tests show the model beats bookmakers' prices." : MODEL_UNAVAILABLE_REASON }
}

/**
 * Assemble the full payload.
 * @param {object} p
 * @param {string} p.dateISO
 * @param {Record<string, Fixture[] | { error: string } | undefined>} p.fixturesBySport by sport key: fixture[] or { error }
 * @param {Record<string, Map<string, Extra> | undefined>} p.extras by sport key
 * @param {object} [p.providers] integration report entries keyed by provider id
 * @param {string} [p.startedAt]
 * @param {Date} [p.now]
 * @param {import('./models/football-model.mjs').FootballModel | null} [p.model]
 * @param {boolean} [p.modelFault] the published model file could not be used
 */
export function buildSlate({ dateISO, fixturesBySport, extras, providers, startedAt, now = new Date(), model = null, modelFault = false }) {
  /** @type {SlSport[]} */
  const sportsOut = []
  for (const sport of SPORTS) {
    const fixtures = fixturesBySport[sport.key]
    // No fixture list (its source off, empty or failing) still leaves the matches the other sources
    // name (live 2026-12-25: they were dropped, and the site had no match at all).
    const matches = buildSportMatches(sport, Array.isArray(fixtures) ? fixtures : [], extras[sport.key], dateISO, startedAt ?? now.toISOString(), model)
    if (!matches.length) continue
    sportsOut.push({ key: sport.key, name: sport.name, icon: sport.icon, count: matches.length, matches })
  }
  const totalMatches = sportsOut.reduce((s, x) => s + x.matches.length, 0)
  const totalTips = sportsOut.reduce((s, x) => s + x.matches.reduce((a, m) => a + m.tips.length, 0), 0)
  /** @type {Record<string, number>} */
  const tipsBySource = {}
  for (const s of sportsOut) for (const m of s.matches) for (const t of m.tips) tipsBySource[String(t.source)] = (tipsBySource[String(t.source)] || 0) + 1

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    slateDate: dateISO,
    totals: { sports: sportsOut.length, matches: totalMatches, tips: totalTips },
    sources: SOURCES,
    ingest: {
      startedAt: startedAt ?? now.toISOString(),
      finishedAt: now.toISOString(),
      // Keyed by provider id; the fetch script adds more after this (e.g. footballdata).
      providers: /** @type {Record<string, Record<string, unknown>>} */ ({
        ...providers,
        model: modelReport(sportsOut, model, now, modelFault),
      }),
      tipsBySource,
    },
    sports: sportsOut,
  }
}

/**
 * Fold the slate already stored for this date into a refetch of it, so a second run on
 * the same day never rewrites history:
 *  - a frozen forecast is kept (the earliest wins; see shared/forecasts.mjs),
 *  - a settled result is kept,
 *  - a match the refetch no longer lists (finished games drop off fixture pages) is kept,
 *  - BetPredict accumulators already published for the date are kept, not rebuilt.
 * Mutates and returns `next`. `prev` may be null (first run of the day).
 */
/**
 * Prediction history across refreshes of one day (ING-08), for an unsettled match:
 * - a tip seen again keeps when it was first seen (`firstSeenAt`);
 * - a tip a provider replaced with another pick in the same market moves to `tipHistory`
 *   (`replacedAt`), as does one it no longer gives for a match it still covers (`withdrawnAt`);
 * - tips of a provider that returned nothing for the match this time are kept as they were
 *   (the source was unreachable or the page dropped off its index: what it published stands).
 * Retired placeholder model tips are not carried. For a match that has not started; once it has,
 * carryForward keeps the picks it had (pick-lock.mjs).
 * @param {SlTip[]} [prevTips] @param {SlTip[]} [nextTips] @param {string} [at]
 */
export function mergeTipHistory(prevTips = [], nextTips = [], at = new Date().toISOString()) {
  const market = (/** @type {SlTip} */ t) => `${t.source}|${canonicalMarket(t.market).toLowerCase()}`
  const nextByKey = new Map(nextTips.map((t) => [tipKey(t), t]))
  const nextMarkets = new Set(nextTips.map(market))
  const nextSources = new Set(nextTips.map((t) => t.source))
  const tips = nextTips.map((t) => t)
  /** @type {SlTip[]} */
  const history = []
  for (const p of prevTips) {
    if (isRetiredModelTip(p)) continue
    const again = nextByKey.get(tipKey(p))
    if (again) {
      const i = tips.indexOf(again)
      tips[i] = { ...again, firstSeenAt: p.firstSeenAt ?? p.retrievedAt ?? null }
    } else if (!nextSources.has(p.source)) {
      tips.push(p)
    } else {
      history.push({ ...p, ...(nextMarkets.has(market(p)) ? { replacedAt: at } : { withdrawnAt: at }) })
    }
  }
  return { tips, history }
}

/**
 * Whether the published tickets must be rebuilt: a leg names no match on the slate (its id
 * is gone) or one ticket holds the same match twice (I-05: 8 tickets on 2026-12-07 held
 * Venezia v Sassuolo under both of its ids).
 * @param {{ sports?: Array<{ key: string, matches?: Array<{ id: string, formerIds?: string[] }> }>, accumulators?: SlTicket[] }} slate
 */
export function ticketsNeedRebuild(slate) {
  /** @type {Map<string, unknown>} */
  const where = new Map()
  for (const sp of slate.sports ?? []) {
    for (const m of sp.matches ?? []) {
      where.set(`${sp.key}|${m.id}`, m)
      for (const id of m.formerIds ?? []) where.set(`${sp.key}|${id}`, m)
    }
  }
  return (slate.accumulators ?? []).some((a) => {
    if (a.status !== 'built') return false
    const seen = new Set()
    return (a.legs ?? []).some((l) => {
      const m = where.get(`${l.sport}|${l.matchId}`)
      if (!m || seen.has(m)) return true
      seen.add(m)
      return false
    })
  })
}

/**
 * A women's match an earlier run stored under the men's names ("Inter Milan v Arsenal" in
 * "Women&#039;s Champions League", before SportsMole's women's games were named as such on
 * 2026-12-15), named the way a run names it now ("Inter Milan Women v Arsenal Women"), so the
 * two are found to be one match. Null when the match is not a women's game or is already so named.
 */
const WOMEN = /\bwomen\b|\bwsl\b|feminin|femenin|frauen/i
/**
 * @template {{ home?: string | null, away?: string | null, league?: unknown }} M
 * @param {M | null | undefined} m
 * @returns {M | null}
 */
export function asWomen(m) {
  const trailing = /\s+(W|Women|Ladies|Wfc)$/i
  const marked = [m?.home, m?.away].some((n) => trailing.test(String(n ?? '')))
  if (!m || !(WOMEN.test(String(m.league ?? '')) || marked)) return null
  const name = (/** @type {unknown} */ n) => `${String(n ?? '').replace(trailing, '')} Women`
  const home = name(m.home), away = name(m.away)
  return home === m.home && away === m.away ? null : { ...m, home, away }
}

/** Lock every unsettled match's picks (pick-lock.mjs). Returns how many were set aside. @param {SlSlate} slate */
const lockSlate = (slate) => slate.sports.flatMap((s) => s.matches).reduce((n, m) => n + (m.result ? 0 : setAsideLate(m)), 0)

/** @param {SlSlate} slate */
function recount(slate) {
  slate.totals = {
    sports: slate.sports.length,
    matches: slate.sports.reduce((s, x) => s + x.matches.length, 0),
    tips: slate.sports.reduce((s, x) => s + x.matches.reduce((a, m) => a + (m.tips?.length || 0), 0), 0),
  }
}

/**
 * @param {SlSlate | null | undefined} prev
 * @param {SlSlate} next
 * @returns {SlSlate}
 */
export function carryForward(prev, next) {
  // Picks are stamped with the start of their run, so that is the time to hold against kick-off.
  const runAt = String(/** @type {{ startedAt?: string } | undefined} */ (next.ingest)?.startedAt ?? next.generatedAt ?? new Date().toISOString())
  if (!prev?.sports?.length) {
    if (lockSlate(next)) recount(next)
    stampClosing(next)
    return next
  }
  const nextSports = new Map(next.sports.map((s) => [s.key, s]))
  for (const ps of prev.sports) {
    let ns = nextSports.get(ps.key)
    if (!ns) {
      ns = { key: ps.key, name: ps.name, icon: ps.icon, count: 0, matches: [] }
      next.sports.push(ns)
      nextSports.set(ps.key, ns)
    }
    const byId = new Map(ns.matches.map((m) => [m.id, m]))
    for (const pm of ps.matches || []) {
      /** @type {SlMatch | undefined} */
      let nm = byId.get(pm.id)
      if (!nm) {
        // The same fixture under another id this run (I-05: a match a source added on its own
        // earlier, now listed by bettingexpert): fold it in, keeping the old id resolvable.
        const women = asWomen(pm)
        nm = ns.matches.find((m) => sameMatch(ps.key, m, pm) || (women && sameMatch(ps.key, m, women)))
        if (!nm) { ns.matches.push(pm); continue }
        const keepId = nm.id
        nm.formerIds = [...new Set([...(nm.formerIds ?? []), ...(pm.formerIds ?? []), pm.id])].filter((id) => id !== keepId)
      } else if (pm.formerIds?.length) {
        nm.formerIds = [...new Set([...(nm.formerIds ?? []), ...pm.formerIds])]
      }
      // A start a source stated on an earlier run outlives a run that lists the match without
      // one (live 2026-12-13: FC St. Pauli II v SV Atlas Delmenhorst lost its 13:00 UTC kick-off
      // once Statarea, which stated it, showed the match postponed and bettingexpert listed it
      // with no time). A stated time on this run always wins.
      if (!nm.kickoffUtc && pm.kickoffUtc) {
        nm.kickoffUtc = pm.kickoffUtc
        nm.kickoff = pm.kickoff && pm.kickoff !== 'TBD' ? pm.kickoff : pm.kickoffUtc.slice(11, 16)
        delete nm.matchDate
      }
      // The competition a source stated on an earlier run outlives a run that lists the match
      // without one (live 2026-12-14: Hibernian v Rangers lost Statarea's "SCOTLAND - LEAGUE CUP
      // KNOCKOUT STAGE" once the played match left Statarea's tips, so it read as a league game
      // Statarea's scores settle; a knockout's score may include extra time).
      if (!nm.league && pm.league) nm.league = pm.league
      const f = mergeForecasts(pm.forecasts, nm.forecasts)
      if (f && Object.keys(f).length) nm.forecasts = f
      // The closing line (shared/closing.mjs): the latest pre-kick-off snapshot outlives a run
      // that has none (odds gone, or taken after the start); stampClosing below adds this run's.
      const closing = laterClosing(pm.closing, nm.closing)
      if (closing) nm.closing = closing
      // Settlement's record of which source lists the match (I-03); the next settle updates it.
      if (pm.resultSource && !nm.resultSource) nm.resultSource = pm.resultSource
      if (pm.result) {
        // Settled: the tips stay exactly as graded (result.tipResults is aligned with them).
        nm.result = pm.result
        nm.tips = pm.tips
        if (pm.tipHistory) nm.tipHistory = pm.tipHistory
      } else if (startedBy(nm, runAt)) {
        // Locked: the picks, and their prices, stay as they were before the start, in the names
        // this run uses for the teams. What the sources say now is set aside.
        const late = nm.tips
        const reversed = sameFixture(pm, nm) === 'reversed'
        nm.tips = restatePicks((reversed ? orientTips(pm.tips) : pm.tips).filter((t) => !isRetiredModelTip(t)), pm, reversed, nm)
        if (pm.tipHistory) nm.tipHistory = pm.tipHistory
        noteLate(nm, late, runAt)
        nm.hasExpert = nm.tips.some((t) => !['oddsapi', 'model'].includes(String(t.source)))
      } else {
        const { tips, history } = mergeTipHistory(pm.tips, nm.tips, next.generatedAt ?? new Date().toISOString())
        nm.tips = tips
        const all = [...(pm.tipHistory ?? []), ...history]
        if (all.length) nm.tipHistory = all
        nm.hasExpert = tips.some((t) => !['oddsapi', 'model'].includes(String(t.source)))
      }
    }
    ns.count = ns.matches.length
  }
  lockSlate(next)
  recount(next)
  // Mixed batches (I-21) are posted for good, like the day's tickets.
  // Only the slate's own batches (ids start with its date): never another day's (I-22).
  const own = (prev.mixed?.batches || []).filter((b) => String(b.id).startsWith(`${next.slateDate}-`))
  if (own.length) next.mixed = { ...prev.mixed, batches: own }
  // Combos (iteration 157) stay as posted too.
  if (prev.combos && prev.slateDate === next.slateDate) next.combos = prev.combos
  // Provisional tickets (tomorrow's, built a day ahead: I-20) are rebuilt on every run.
  if (prev.accumulators?.some((a) => a.status === 'built') && !prev.accumulatorsMeta?.provisional) {
    next.accumulators = prev.accumulators
    if (prev.accumulatorsMeta) next.accumulatorsMeta = prev.accumulatorsMeta
  }
  stampClosing(next)
  return next
}

/**
 * Give the slate's football matches that have no stated start the one a source lists for the
 * same fixture (same teams, same order) on the slate's date: `starts` [{ home, away, date,
 * kickoffUtc }]. A stated start is never changed. Returns how many matches got one.
 * @param {{ slateDate?: string, sports?: Array<{ key: string, matches?: Array<{ home?: string | null, away?: string | null,
 *   kickoffUtc?: string | null, kickoff?: string, matchDate?: string | null }> }> } | null | undefined} slate
 * @param {Array<{ home: string, away: string, date: string, kickoffUtc: string }>} [starts]
 */
export function fillKickoffs(slate, starts = []) {
  const day = starts.filter((r) => r.date === slate?.slateDate && r.kickoffUtc)
  if (!day.length) return 0
  let n = 0
  for (const sp of slate?.sports ?? []) {
    if (sp.key !== 'football') continue
    for (const m of sp.matches ?? []) {
      if (m.kickoffUtc) continue
      const hits = day.filter((r) => sameFixture({ home: m.home, away: m.away }, { home: r.home, away: r.away }) === 'same')
      if (hits.length !== 1) continue
      m.kickoffUtc = hits[0].kickoffUtc
      m.kickoff = hits[0].kickoffUtc.slice(11, 16)
      delete m.matchDate
      n++
    }
  }
  return n
}
