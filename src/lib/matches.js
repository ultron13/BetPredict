// Turns a normalised slate into a flat list of "view matches" with everything the UI
// needs precomputed once per slate (headline, consensus, status), plus filtering.
import { pickHeadline, buildConsensus, pickOutcome, sourceKind, marketGroup } from '../../shared/predictions.mjs'
import { sportMeta, SPORT_ORDER } from './catalog.js'
import { fmtDayMonth, fmtKickoff, localDateOf } from './format.js'
import { isNoResultSource } from '../../shared/coverage.mjs'
import { teamKey } from '../../shared/identity.mjs'
import { bestValue } from '../../shared/value.mjs'

/**
 * A match as a slate stores it, with the settlement and kick-off fields the views read.
 * @typedef {import('../../shared/predictions.mjs').Tip} Tip
 * @typedef {{ status?: string, score?: string, tip?: Tip | null, tipResults?: Array<string | null>, settledAt?: string | null, source?: string | null }} MatchResult
 * @typedef {Omit<import('../../shared/accumulators.mjs').AccMatch, 'result' | 'tips'> & { id: string, tips: Tip[], result?: MatchResult | null,
 *   kickoff?: string | null, kickoffUtc?: string | null }} SlateMatch
 * @typedef {{ slateDate: string, sports?: Array<{ key: string, name?: string, matches?: SlateMatch[] }>,
 *   statsMeta?: { status?: string } | null }} ViewSlate
 * @typedef {ReturnType<typeof enrichSlate>[number]} ViewMatch a match with what the pages show precomputed
 * @typedef {typeof FILTER_DEFAULTS} Filters
 */

const fold = (/** @type {unknown} */ s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const SEARCH_JOINERS = new Set(['v', 'vs', 'vs.', '-', 'x', '@', 'at'])

/**
 * Whether a match fits a typed search. It matched the text as one exact piece of "Home Away",
 * so "arsenal v chelsea", "chelsea arsenal", "Besiktas" for "Beşiktaş" and "manchester city"
 * for "Man City" found nothing. Now every word must appear in the teams' names (accents and
 * case ignored) or in their full names ("Man City" is also "manchester city"); "v", "vs"
 * and "-" between the teams are ignored.
 * @param {{ home?: string | null, away?: string | null }} m @param {string} q
 */
export function matchesQuery(m, q) {
  const words = fold(q).split(/\s+/).filter((w) => w && !SEARCH_JOINERS.has(w))
  if (!words.length) return true
  const hay = `${fold(m.home)} ${fold(m.away)} ${teamKey(m.home ?? '')} ${teamKey(m.away ?? '')}`
  return words.every((w) => hay.includes(w))
}

/**
 * Match status:
 *  - won / lost / void: graded by settlement (ledger result)
 *  - upcoming: current-day slate, listed kick-off not yet reached
 *  - awaiting: kick-off passed (or past slate) without a settled result
 *  - scheduled: current-day slate, kick-off time not published (TBD)
 *  - postponed: a result source says the match was postponed (unsettled, never graded)
 * @param {SlateMatch} m @param {string} slateDate @param {Date} [now] @param {string} [todayISO]
 * @returns {string}
 */
export function matchStatus(m, slateDate, now = new Date(), todayISO = undefined) {
  if (m.result?.status) return m.result.status
  if (m.postponed) return 'postponed'
  // No result source lists it, 48 h past kick-off: it will never settle (I-03).
  if (isNoResultSource(m, slateDate, now)) return 'no_source'
  // A stated UTC kick-off is an instant: compare it with now, whatever the slate's date
  // (a preview published today can be for tomorrow's match).
  const start = Date.parse(m.kickoffUtc ?? '')
  if (Number.isFinite(start)) return start > now.getTime() ? 'upcoming' : 'awaiting'
  if (!todayISO || slateDate < todayISO) return 'awaiting'
  if (slateDate > todayISO) return 'upcoming'
  const mm = /^(\d{1,2}):(\d{2})$/.exec(m.kickoff || '')
  if (!mm) return 'scheduled'
  const mins = +mm[1] * 60 + +mm[2]
  return mins > now.getHours() * 60 + now.getMinutes() ? 'upcoming' : 'awaiting'
}

/**
 * "8 Dec" when the kick-off falls on another date than the slate, in the viewer's time; otherwise null.
 * @param {{ kickoffUtc?: string | null }} m @param {string} slateDate @param {string | null} [timeZone]
 */
export function kickoffDay(m, slateDate, timeZone) {
  const d = localDateOf(m.kickoffUtc, timeZone)
  return d && d !== slateDate ? fmtDayMonth(d) : null
}

/**
 * A start as the viewer reads it: "21:45", or "15 Dec 04:45" when it falls on another date than
 * the slate in their zone. The Builder's picker showed the sources' UTC clock (live 2026-12-14:
 * Juventus v Monza "19:45" in Johannesburg, where it starts at 21:45). Null with no time.
 * @param {import('./format.js').KickoffLike} m @param {string} slateDate @param {string | null} [timeZone]
 */
export function kickoffLabel(m, slateDate, timeZone) {
  const time = fmtKickoff(m, timeZone)
  if (!time) return null
  const day = kickoffDay(m, slateDate, timeZone)
  return day ? `${day} ${time}` : time
}

/** The viewer's date ("YYYY-MM-DD") of a ticket or slip leg: from its start, else the date it was built for. */
export const legDate = (/** @type {{ date?: string | null }} */ leg, /** @type {string | null | undefined} */ start, /** @type {string | null} */ timeZone = null) => localDateOf(start, timeZone) ?? leg.date ?? null

/**
 * The day's matches that count towards its figures: those the dates index does not count on
 * another day (`duplicateIds`, "sport|id"). Without that list, all of them.
 * @template {{ sportKey: string, id: string }} M
 * @param {M[]} matches @param {{ duplicateIds?: string[] } | null | undefined} row
 */
export function countedMatches(matches, row) {
  const elsewhere = new Set(row?.duplicateIds ?? [])
  return elsewhere.size ? matches.filter((m) => !elsewhere.has(`${m.sportKey}|${m.id}`)) : matches
}

/** @type {ReadonlySet<string>} */
export const SETTLED = new Set(['won', 'lost', 'void'])

/**
 * The matches a page lists (I-19, user decision 2026-12-08): on today's slate finished games
 * are left out everywhere except Results; other days' slates are shown whole.
 * @template {{ status: string }} M
 * @param {M[]} matches @param {{ slateDate?: string | null, today?: string | null, path?: string }} where
 */
export function visibleMatches(matches, { slateDate, today, path }) {
  if (slateDate !== today || path === '/results') return matches
  return matches.filter((m) => !SETTLED.has(m.status))
}

/**
 * @param {ViewSlate | null | undefined} slate
 * @param {{ now?: Date, todayISO?: string, timeZone?: string }} [opts]
 */
export function enrichSlate(slate, { now = new Date(), todayISO, timeZone } = {}) {
  if (!slate) return []
  const out = []
  for (const sport of slate.sports || []) {
    for (const m of sport.matches || []) {
      const settledTip = m.result?.tip
      const headline = settledTip
        ? m.tips.find((t) => t.source === settledTip.source && t.market === settledTip.market && t.pick === settledTip.pick) ?? settledTip
        : pickHeadline(m.tips)
      const consensus = buildConsensus(m)
      // Retired placeholder model tips stay in m.tips (result grades are indexed by
      // position) but are not predictions: never counted, listed or badged.
      const live = m.tips.filter((t) => !t.retired)
      const sources = [...new Set(live.map((t) => t.source))]
      out.push({
        ...m,
        sportKey: sport.key,
        sportName: sportMeta(sport.key).name || sport.name,
        draws: sportMeta(sport.key).draws,
        headline,
        headlineOutcome: headline ? pickOutcome(headline, m.home, m.away) : null,
        consensus,
        sources,
        predictionCount: live.length,
        retiredTips: m.tips.length - live.length,
        hasExternal: m.tips.some((t) => sourceKind(t.source) !== 'model'),
        hasExpert: m.tips.some((t) => sourceKind(t.source) === 'expert'),
        hasMarket: m.tips.some((t) => sourceKind(t.source) === 'market') || m.probsSource === 'market',
        hasOdds: m.tips.some((t) => typeof t.odds === 'number' && Number.isFinite(t.odds) && t.oddsKind !== 'model-fair'),
        // The strongest +EV outcome at the best price (Phase 3), or null: the row's +EV marker and filter.
        value: bestValue(/** @type {Parameters<typeof bestValue>[0]} */ (m)),
        status: matchStatus(m, slate.slateDate, now, todayISO),
        kickoffDay: kickoffDay(m, slate.slateDate, timeZone),
        time: fmtKickoff(m, timeZone),
        // Why a match has no statistics (B12): the provider's state on the run that built the slate.
        statsStatus: sport.key === 'football' ? (slate.statsMeta?.status ?? 'not_configured') : 'not_supported',
      })
    }
  }
  return out.sort((a, b) => kickoffKey(a.time ?? a.kickoff) - kickoffKey(b.time ?? b.kickoff) || String(a.home ?? '').localeCompare(String(b.home ?? '')))
}

const kickoffKey = (/** @type {string | null | undefined} */ k) => {
  const mm = /^(\d{1,2}):(\d{2})$/.exec(k || '')
  return mm ? +mm[1] * 60 + +mm[2] : 24 * 60
}

// ---------------------------------------------------------------------------
// Filters (serialised to the URL; defaults are omitted)
// ---------------------------------------------------------------------------
export const FILTER_DEFAULTS = {
  sport: 'all',
  q: '',
  status: 'all',
  source: 'all',
  type: 'all',
  outcome: 'all',
  market: 'all',
  agreement: 'all',
  odds: 'all',
  value: 'all',
  teams: 'all', // 'followed': only the teams and competitions the reader follows (applied on the page: src/hooks/useFollowed.js)
}

export const STATUS_OPTIONS = [
  ['all', 'Any status'],
  ['upcoming', 'Upcoming'],
  ['awaiting', 'Awaiting result'],
  ['no_source', 'No result source'],
  ['postponed', 'Postponed'],
  ['settled', 'Settled (any)'],
  ['won', 'Won'],
  ['lost', 'Lost'],
  ['void', 'Void'],
]
export const TYPE_OPTIONS = [
  ['all', 'Any prediction type'],
  ['expert', 'Has expert verdict'],
  ['market', 'Has bookmaker market'],
  ['model', 'Model only'],
  ['picked', 'Has a pick'],
]
export const OUTCOME_OPTIONS = [
  ['all', 'Any top pick'],
  ['home', 'Home win'],
  ['draw', 'Draw'],
  ['away', 'Away win'],
]
export const AGREEMENT_OPTIONS = [
  ['all', 'Any agreement'],
  ['agree', 'Sources agree'],
  ['disagree', 'Sources disagree'],
  ['none', 'No external verdict'],
]
export const ODDS_OPTIONS = [
  ['all', 'Odds: any'],
  ['with', 'Has published odds'],
  ['without', 'No published odds'],
]
export const VALUE_OPTIONS = [
  ['all', 'Value: any'],
  ['positive', '+EV at the best price'],
]

export const disagrees = (/** @type {{ status?: string, modelDisagrees?: unknown, marketDisagrees?: unknown }} */ c) => Boolean(c.status === 'split' || c.status === 'majority' || c.modelDisagrees || c.marketDisagrees)

// A filter with a fixed list of choices takes only one of them from the address; anything else
// is left at its default (live 2026-12-14: "?status=xyz" or "?sport=nonsense" hid every match,
// "?type=xyz" was ignored, and the dropdown showed a blank).
/** @returns {Partial<Record<keyof Filters, string[]>>} */
const CHOICES = () => ({
  sport: ['all', ...SPORT_ORDER],
  status: STATUS_OPTIONS.map(([v]) => v),
  type: TYPE_OPTIONS.map(([v]) => v),
  outcome: OUTCOME_OPTIONS.map(([v]) => v),
  agreement: AGREEMENT_OPTIONS.map(([v]) => v),
  odds: ODDS_OPTIONS.map(([v]) => v),
  value: VALUE_OPTIONS.map(([v]) => v),
  teams: ['all', 'followed'],
})

/** @param {URLSearchParams} params @returns {Filters} */
export function filtersFromParams(params) {
  const f = { ...FILTER_DEFAULTS }
  const choices = CHOICES()
  for (const k of /** @type {Array<keyof Filters>} */ (Object.keys(FILTER_DEFAULTS))) {
    const v = params.get(k)
    const allowed = choices[k]
    if (v != null && v !== '' && (!allowed || allowed.includes(v))) f[k] = v
  }
  return f
}

/** @param {Filters} f */
export function activeFilterCount(f) {
  return /** @type {Array<keyof Filters>} */ (Object.keys(FILTER_DEFAULTS)).filter((k) => k !== 'sport' && k !== 'q' && k !== 'teams' && f[k] !== FILTER_DEFAULTS[k]).length
}

/** @param {ViewMatch[]} matches @param {Filters} f */
export function filterMatches(matches, f) {
  const q = f.q.trim()
  return matches.filter((m) => {
    if (f.sport !== 'all' && m.sportKey !== f.sport) return false
    if (q && !matchesQuery(m, q)) return false
    if (f.status === 'settled' ? !SETTLED.has(m.status) : f.status !== 'all' && m.status !== f.status) return false
    if (f.source !== 'all' && !m.sources.includes(f.source)) return false
    if (f.type === 'expert' && !m.hasExpert) return false
    if (f.type === 'market' && !m.hasMarket) return false
    if (f.type === 'model' && m.hasExternal) return false
    if (f.type === 'picked' && !hasPick(m)) return false
    if (f.outcome !== 'all' && m.headlineOutcome !== f.outcome) return false
    // A group (the filter's options) or a tip's own wording (links made before groups).
    if (f.market !== 'all' && !m.tips.some((t) => !t.retired && (marketGroup(t, m.home, m.away) === f.market || t.market === f.market))) return false
    if (f.agreement === 'agree' && !(m.consensus.n > 0 && !disagrees(m.consensus))) return false
    if (f.agreement === 'disagree' && !disagrees(m.consensus)) return false
    if (f.agreement === 'none' && m.consensus.n > 0) return false
    if (f.odds === 'with' && !m.hasOdds) return false
    if (f.odds === 'without' && m.hasOdds) return false
    if (f.value === 'positive' && !m.value) return false
    return true
  })
}

/**
 * Distinct values present in the slate, for filter dropdowns. Markets are the groups the
 * statistics count under (`marketGroup`), not each tip's wording (live 2026-12-14: the list
 * offered "Game feature fewer than 2.5 goals" and "Tottenham to score in the first half").
 * @param {Array<{ home?: string | null, away?: string | null, tips: Tip[] }>} matches
 */
export function filterFacets(matches) {
  /** @type {Set<string>} */
  const markets = new Set()
  /** @type {Set<string>} */
  const sources = new Set()
  for (const m of matches) {
    for (const t of m.tips) if (!t.retired) { markets.add(marketGroup(t, m.home, m.away)); if (t.source) sources.add(t.source) }
  }
  return { markets: [...markets].sort(), sources: [...sources].sort() }
}

/** A match with at least one current (not retired) tip: something to read and to grade. */
export const hasPick = (/** @type {{ tips: Tip[] }} */ m) => m.tips.some((t) => !t.retired)

/**
 * Overview KPIs, all derived from the slate in view.
 * @typedef {{ matches: number, predictions: number, external: number, upcoming: number, awaiting: number, won: number, lost: number,
 *   void: number, expertMatches: number, untipped: number, noSource: number, postponed: number, awaitingTipped: number }} KpiCounts
 * @param {Array<{ tips: Tip[], status: string, hasExpert?: boolean }>} matches
 * @returns {KpiCounts & Record<string, number | null> & { settled: number, pending: number, accuracy: number | null }}
 */
export function slateKpis(matches) {
  /** @type {KpiCounts & Record<string, number>} */
  const counts = { matches: matches.length, predictions: 0, external: 0, upcoming: 0, awaiting: 0, won: 0, lost: 0, void: 0, expertMatches: 0, untipped: 0, noSource: 0, postponed: 0, awaitingTipped: 0 }
  const k = counts
  for (const m of matches) {
    const live = m.tips.filter((t) => !t.retired)
    k.predictions += live.length
    k.external += live.filter((t) => sourceKind(t.source) !== 'model').length
    if (m.hasExpert) k.expertMatches++
    // Unsettled with no tip: nothing will ever be graded for it.
    if (!live.length && !SETTLED.has(m.status)) k.untipped++
    if (m.status === 'upcoming' || m.status === 'scheduled') k.upcoming++
    else if (m.status === 'awaiting') {
      k.awaiting++
      if (live.length) k.awaitingTipped++
    }
    else if (m.status === 'no_source') k.noSource++
    else k[m.status] = (k[m.status] ?? 0) + 1
  }
  return {
    ...k,
    settled: k.won + k.lost + k.void,
    pending: k.upcoming + k.awaiting,
    accuracy: k.won + k.lost ? Math.round((k.won / (k.won + k.lost)) * 1000) / 10 : null,
  }
}

/**
 * The slate match a ticket leg names: by its id, else by an id the match had before (a fixture
 * two sources listed apart, joined later). Null when no loaded slate has it.
 * @template {{ id: string, formerIds?: string[], kickoffUtc?: string | null }} M
 * @param {{ date?: string | null, sport?: string | null, matchId?: string | null }} leg
 * @param {Iterable<{ slateDate: string, sports?: Array<{ key: string, matches?: M[] }> } | null | undefined>} slates
 * @returns {M | null}
 */
export function legMatch(leg, slates) {
  for (const s of slates) {
    if (!s || (leg.date && s.slateDate !== leg.date)) continue
    for (const sp of s.sports || []) {
      const id = leg.matchId ?? ''
      const m = sp.key === leg.sport && (sp.matches?.find((x) => x.id === id) ?? sp.matches?.find((x) => x.formerIds?.includes(id)))
      if (m) return m
    }
  }
  return null
}

/**
 * A leg's start from its match on the slate (or, for a mixed ticket, the other day's slate):
 * legs of tickets and saved slips built before 2026-12-13 carry only a UTC clock, which may
 * also predate a corrected kick-off. Also by a match's earlier id (`formerIds`). Falls back to
 * what the leg itself stored.
 * @param {{ date?: string | null, sport?: string | null, matchId?: string | null, kickoffUtc?: string | null }} leg
 * @param {Parameters<typeof legMatch>[1]} slates
 */
export function legStart(leg, slates) {
  return legMatch(leg, slates)?.kickoffUtc ?? leg.kickoffUtc ?? null
}

