// The verifiable track record behind the backtesting dashboard (ENTERPRISE_PROGRESS.md, Phase 3).
//
// `trackRecordLedger(slates)` flattens the retained slates into one row per graded prediction,
// counted the way the prediction-level statistics count them (scripts/lib/stats.mjs): each
// fixture once across slates (shared/identity.mjs), each source / market / pick once per match,
// retired placeholder picks never. `backtestReport(rows, filters)` filters those rows by sport,
// league, market group, source and slate date range and reports:
//
//   - hit rate = won ÷ (won + lost), with its 95 % Wilson interval (voids excluded; a quarter
//     line's half win counts as won and its half loss as lost);
//   - a flat-stake backtest: one unit on every graded pick that carries a real price (a
//     bookmaker's or one quoted by the source; never the model's own fair price). A win
//     returns odds − 1, a loss −1, a half win (odds − 1) ÷ 2, a half loss −0.5, a void 0 and
//     is not staked. Yield = profit ÷ staked, with a
//     95 % Student-t interval over the per-pick returns (it says whether the yield can be told
//     from zero, like the Wilson interval does for a hit rate);
//   - closing-line value (shared/closing.mjs) for priced result and over/under picks with a closing
//     snapshot: the mean, and the share of picks taken at a better price than the close;
//   - the same figures by source, market, league and sport, and the cumulative profit per day.
//
// Past results only: a positive backtest yield does not predict future returns.
import { marketGroup, TIP_GRADES } from '../../shared/predictions.mjs'
import { dedupeSlates, fixtureIdentities, occurrenceKey } from '../../shared/identity.mjs'
import { losingRuns, wilson, SMALL_SAMPLE } from '../../shared/metrics.mjs'
import { tCritical95 } from '../../shared/value.mjs'
import { isValidOdds } from '../../shared/slip.mjs'
import { SOURCES } from '../../shared/sources.mjs'
import { closingValue } from '../../shared/closing.mjs'

/**
 * The slate fields the ledger reads (stored slates carry more).
 * @typedef {import('../../shared/predictions.mjs').Tip} Tip
 * @typedef {{ id: string, home?: string | null, away?: string | null, league?: unknown, tips?: Tip[],
 *   kickoffUtc?: string | null, result?: { tipResults?: unknown, score?: string | null } | null, closing?: import('../../shared/closing.mjs').Closing | null }} TrMatch
 * @typedef {{ slateDate: string, sports?: Array<{ key: string, matches?: TrMatch[] }> }} TrSlate
 * @typedef {import('../../shared/predictions.mjs').TipGrade} Grade
 * @typedef {{ date: string, sport: string, league: string, source: string, market: string, grade: Grade,
 *   odds: number | null, fixture: string, clv?: number | null, chance?: number, kickoff?: string }} LedgerRow `fixture`: the fixture's identity
 *   across slates (shared/identity.mjs), so an archived day and the retained window never count a
 *   match twice; `clv`: closing-line value of a priced result pick (shared/closing.mjs), null
 *   without one (absent on rows archived before iteration 51); `chance`: the chance (0–1) the source itself gave
 *   the pick, on the rows that have one (from iteration 147); `kickoff`: the match's, when known (from iteration 193)
 * @typedef {{ sport?: string, league?: string, market?: string, source?: string, from?: string, to?: string }} BacktestFilters
 * @typedef {{ won: number, lost: number, void: number, priced: number, staked: number, profit: number,
 *   sum: number, sumSq: number, clvN: number, clvSum: number, clvBeat: number }} Acc
 */

/** Prices a bettor could actually have taken. */
const REAL_PRICE = new Set(/** @type {Array<string | null | undefined>} */ (['bookmaker', 'quoted']))
/** A tip's real price (a bookmaker's or one its source quoted), or null: never a model's fair odds. @param {Tip | null | undefined} t */
export const realPrice = (t) => (t && REAL_PRICE.has(t.oddsKind) && isValidOdds(t.odds) ? Number(t.odds) : null)
/** @param {unknown} p @returns {p is number} */
const isChance = (p) => typeof p === 'number' && p > 0 && p < 1
export const UNKNOWN_LEAGUE = 'Unknown league'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const FILTER_KEYS = /** @type {const} */ (['sport', 'league', 'market', 'source'])
const r4 = (/** @type {number} */ x) => Math.round(x * 1e4) / 1e4
const r2 = (/** @type {number} */ x) => Math.round(x * 100) / 100

/**
 * Every graded prediction with its match: the one walk behind the ledger and `recentPicks`, so
 * a source's list of picks and its totals count the same ones.
 * @param {Array<TrSlate | null | undefined>} allSlates
 * @returns {Generator<{ date: string, sport: string, match: TrMatch, tip: Tip, grade: Grade, fixture: string }>}
 */
function* gradedPicks(allSlates) {
  const present = allSlates.filter(/** @returns {s is TrSlate} */ (s) => Boolean(s))
  const ids = fixtureIdentities(/** @type {import('../../shared/identity.mjs').Slate[]} */ (/** @type {unknown} */ (present)))
  const seenMatches = new Set()
  for (const slate of dedupeSlates(present, ids)) {
    for (const sport of slate.sports ?? []) {
      for (const m of sport.matches ?? []) {
        const mk = occurrenceKey(slate.slateDate, sport.key, m.id)
        if (seenMatches.has(mk)) continue
        seenMatches.add(mk)
        const grades = m.result?.tipResults
        if (!Array.isArray(grades)) continue
        const seenTips = new Set()
        for (const [i, t] of (m.tips ?? []).entries()) {
          const grade = /** @type {Grade} */ (grades[i])
          if (!TIP_GRADES.has(grade) || t.retired) continue
          const tk = `${t.source}|${t.market}|${t.pick}`.toLowerCase()
          if (seenTips.has(tk)) continue
          seenTips.add(tk)
          yield { date: slate.slateDate, sport: sport.key, match: m, tip: t, grade, fixture: ids.idOf.get(mk) ?? mk }
        }
      }
    }
  }
}

/** How many picks a source's record page lists. */
export const RECENT_PICKS = 20

/**
 * Each source's latest graded picks, newest first (the source record page, iteration 131). From
 * the retained slates only: the archive keeps no team names.
 * @param {Array<TrSlate | null | undefined>} allSlates @param {number} [limit]
 */
export function recentPicks(allSlates, limit = RECENT_PICKS) {
  const all = [...gradedPicks(allSlates)].map(({ date, sport, match: m, tip, grade }) => {
    const t = /** @type {Tip & { firstSeenAt?: string | null, retrievedAt?: string | null }} */ (tip)
    return {
      source: /** @type {string} */ (t.source), date, sport, id: m.id, home: m.home ?? null, away: m.away ?? null,
      kickoffUtc: m.kickoffUtc ?? null, market: t.market ?? null, pick: String(t.pick ?? ''), odds: realPrice(t), grade,
      score: m.result?.score ?? null, firstSeenAt: t.firstSeenAt ?? t.retrievedAt ?? null,
    }
  }).sort((a, b) => b.date.localeCompare(a.date) || String(b.kickoffUtc ?? '').localeCompare(String(a.kickoffUtc ?? '')))
  /** @type {Map<string, typeof all>} */
  const out = new Map()
  for (const p of all) {
    const list = out.get(p.source) ?? []
    if (list.length < limit) out.set(p.source, [...list, p])
  }
  return out
}

/**
 * One row per graded prediction: { date, sport, league, source, market, grade, odds, fixture },
 * `odds` null when the pick has no real price.
 * @param {Array<TrSlate | null | undefined>} allSlates
 * @returns {LedgerRow[]}
 */
export function trackRecordLedger(allSlates) {
  return [...gradedPicks(allSlates)].map(({ date, sport, match: m, tip: t, grade, fixture }) => ({
    date,
    sport,
    league: typeof m.league === 'string' && m.league.trim() ? m.league.trim() : UNKNOWN_LEAGUE,
    source: /** @type {string} */ (t.source),
    market: marketGroup(t, m.home, m.away),
    grade,
    odds: realPrice(t),
    fixture,
    clv: closingValue(t, m),
    ...(isChance(t.statedChance) ? { chance: t.statedChance } : {}),
    ...(m.kickoffUtc ? { kickoff: m.kickoffUtc } : {}),
  }))
}

/**
 * A stored ledger row as written by trackRecordLedger (the archive is read back as JSON).
 * @param {unknown} r
 * @returns {r is LedgerRow}
 */
export function isLedgerRow(r) {
  if (!r || typeof r !== 'object') return false
  const o = /** @type {Record<string, unknown>} */ (r)
  return typeof o.date === 'string' && DATE_RE.test(o.date)
    && ['sport', 'league', 'source', 'market', 'fixture'].every((k) => typeof o[k] === 'string' && o[k] !== '')
    && TIP_GRADES.has(/** @type {Grade} */ (o.grade))
    && (o.odds === null || isValidOdds(o.odds))
    && (o.chance === undefined || isChance(o.chance))
    && (o.kickoff === undefined || typeof o.kickoff === 'string')
    && (o.clv == null || (typeof o.clv === 'number' && Number.isFinite(o.clv)))
}

/**
 * The full track record: archived days before the retained window, then the window's own rows.
 * An archived day inside the window is ignored (the window is graded afresh), and a fixture
 * already counted on an archived day is not counted again from the window (a match listed on
 * the last archived day and the first retained one). Rows that fail `isLedgerRow` are dropped.
 * @param {Array<{ date: string, rows: unknown[] }>} archived
 * @param {LedgerRow[]} live
 * @param {string | null} windowFrom the oldest retained slate date (null: no retained slates)
 * @returns {{ rows: LedgerRow[], archivedDays: number, dropped: number }}
 */
export function withArchive(archived, live, windowFrom) {
  /** @type {LedgerRow[]} */
  const old = []
  let dropped = 0
  let archivedDays = 0
  for (const day of archived) {
    if (windowFrom && day.date >= windowFrom) continue
    let kept = false
    for (const r of day.rows) {
      if (isLedgerRow(r) && r.date === day.date) { old.push(r); kept = true } else dropped++
    }
    if (kept) archivedDays++
  }
  const counted = new Set(old.map((r) => r.fixture))
  return { rows: [...old, ...live.filter((r) => !counted.has(r.fixture))], archivedDays, dropped }
}

/**
 * Each slate date's ledger rows, for the archive: every date in `dates` appears, with no rows
 * when nothing on it is graded (so settlement can clear a day that lost its grades).
 * @param {LedgerRow[]} rows @param {string[]} dates
 * @returns {Map<string, LedgerRow[]>}
 */
export function rowsByDate(rows, dates) {
  /** @type {Map<string, LedgerRow[]>} */
  const out = new Map(dates.map((d) => [d, []]))
  for (const r of rows) out.get(r.date)?.push(r)
  return out
}

/**
 * Check backtest query parameters. Returns { filters } or { error, message } (a 400 for the
 * API). Every filter is optional; values are exact matches against the ledger.
 * @param {Record<string, unknown>} [query]
 * @returns {{ filters: BacktestFilters, error?: undefined, message?: undefined }
 *   | { filters?: undefined, error: string, message: string }}
 */
export function parseBacktestQuery(query = {}) {
  /** @type {BacktestFilters} */
  const filters = {}
  for (const k of /** @type {const} */ ([...FILTER_KEYS, 'from', 'to'])) {
    const v = query[k]
    if (v === undefined || v === '') continue
    if (typeof v !== 'string' || v.length > 120) return { error: 'invalid_filter', message: `${k} must be one text value of at most 120 characters` }
    if ((k === 'from' || k === 'to') && !(DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)))) return { error: 'invalid_date', message: `${k} must be a date as YYYY-MM-DD` }
    filters[k] = v
  }
  if (filters.from && filters.to && filters.from > filters.to) return { error: 'invalid_date_range', message: 'from must not be after to' }
  return { filters }
}

/** @returns {Acc} */
const blank = () => ({ won: 0, lost: 0, void: 0, priced: 0, staked: 0, profit: 0, sum: 0, sumSq: 0, clvN: 0, clvSum: 0, clvBeat: 0 })

/** @param {Acc} acc @param {LedgerRow} row */
function add(acc, row) {
  const g = row.grade
  acc[g === 'half-won' ? 'won' : g === 'half-lost' ? 'lost' : g]++
  // Closing-line value does not depend on the result: a voided pick still had a price and a close.
  if (row.clv != null) {
    acc.clvN++
    acc.clvSum += row.clv
    if (row.clv > 0) acc.clvBeat++
  }
  if (row.odds == null) return
  acc.priced++
  if (g === 'void') return
  const ret = g === 'won' ? row.odds - 1 : g === 'half-won' ? (row.odds - 1) / 2 : g === 'half-lost' ? -0.5 : -1
  acc.staked++
  acc.profit += ret
  acc.sum += ret
  acc.sumSq += ret * ret
}

/**
 * The hit rate and yield of an accumulator, each with its 95 % interval.
 * @param {Acc} acc
 */
export function summarise(acc) {
  const n = acc.won + acc.lost
  const ci = n ? wilson(acc.won, n) : null
  const s = acc.staked
  const mean = s ? acc.sum / s : null
  let yieldCi = null
  if (s >= 2 && mean != null) {
    const variance = Math.max(0, (acc.sumSq - s * mean * mean) / (s - 1))
    const half = tCritical95(s - 1) * Math.sqrt(variance / s)
    yieldCi = [r4(mean - half), r4(mean + half)]
  }
  return {
    won: acc.won, lost: acc.lost, void: acc.void, n,
    hitRate: n ? r4(acc.won / n) : null,
    ci: ci ? [r4(ci[0]), r4(ci[1])] : null,
    small: n < SMALL_SAMPLE,
    priced: acc.priced, staked: s,
    profit: r2(acc.profit),
    yield: mean == null ? null : r4(mean),
    yieldCi,
    // Closing-line value: mean over the picks that have one, and the share that beat the close.
    clvN: acc.clvN,
    clv: acc.clvN ? r4(acc.clvSum / acc.clvN) : null,
    beatClose: acc.clvN ? r4(acc.clvBeat / acc.clvN) : null,
  }
}

/** @param {LedgerRow[]} rows @param {'sport' | 'league' | 'market' | 'source'} k */
const sortedValues = (rows, k) => [...new Set(rows.map((r) => r[k]))].sort((a, b) => String(a).localeCompare(String(b)))

/**
 * Filter the ledger and report the backtest (see the header).
 * @param {LedgerRow[]} rows
 * @param {BacktestFilters} [filters]
 */
export function backtestReport(rows, filters = {}) {
  const facets = {
    sports: sortedValues(rows, 'sport'),
    leagues: sortedValues(rows, 'league'),
    markets: sortedValues(rows, 'market'),
    sources: sortedValues(rows, 'source'),
    from: rows.reduce(/** @param {string | null} d */ (d, r) => (!d || r.date < d ? r.date : d), null),
    to: rows.reduce(/** @param {string | null} d */ (d, r) => (!d || r.date > d ? r.date : d), null),
  }
  const keep = rows.filter((r) => FILTER_KEYS.every((k) => filters[k] == null || r[k] === filters[k])
    && (!filters.from || r.date >= filters.from) && (!filters.to || r.date <= filters.to))
  const overall = blank()
  /** @type {Record<'bySource' | 'byMarket' | 'byLeague' | 'bySport', Record<string, Acc>>} */
  const groups = { bySource: {}, byMarket: {}, byLeague: {}, bySport: {} }
  /** @type {Record<string, Acc>} */
  const days = {}
  for (const r of keep) {
    add(overall, r)
    add(groups.bySource[r.source] ??= blank(), r)
    add(groups.byMarket[r.market] ??= blank(), r)
    add(groups.byLeague[r.league] ??= blank(), r)
    add(groups.bySport[r.sport] ??= blank(), r)
    add(days[r.date] ??= blank(), r)
  }
  let cumulative = 0
  const daily = Object.keys(days).sort().map((date) => {
    const d = summarise(days[date])
    cumulative += days[date].profit
    return { date, n: d.n, won: d.won, lost: d.lost, staked: d.staked, profit: d.profit, cumulative: r2(cumulative) }
  })
  const table = (/** @type {Record<string, Acc>} */ obj) => Object.entries(obj)
    .map(([key, acc]) => ({ key, ...summarise(acc) }))
    .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))
  return {
    filters,
    facets,
    overall: summarise(overall),
    bySource: table(groups.bySource),
    byMarket: table(groups.byMarket),
    byLeague: table(groups.byLeague),
    bySport: table(groups.bySport),
    daily,
  }
}

/** @typedef {{ n: number, won: number, stated: number, rate: number, ci: [number, number], small: boolean }} ChanceCheck `stated`: the mean chance the source gave */

/**
 * How often a source's picks won against the chances it gave them: overall, and in bands ten
 * points wide ("40 to 49%"). Only won or lost picks with a stated chance; a void says nothing.
 * @param {LedgerRow[]} rows one source's
 * @returns {{ overall: ChanceCheck | null, bands: Array<ChanceCheck & { from: number }> }}
 */
export function chanceReport(rows) {
  /** @type {Map<number, { n: number, won: number, sum: number }>} */
  const bands = new Map()
  const all = { n: 0, won: 0, sum: 0 }
  for (const r of rows) {
    if (r.chance === undefined || r.grade === 'void') continue
    // Whole points first: 0.29 * 100 is 28.999999999999996.
    const from = Math.floor(Math.round(r.chance * 100) / 10) * 10
    const band = bands.get(from) ?? { n: 0, won: 0, sum: 0 }
    bands.set(from, band)
    for (const a of [all, band]) {
      a.n++
      a.sum += r.chance
      if (r.grade === 'won' || r.grade === 'half-won') a.won++
    }
  }
  const check = (/** @type {typeof all} */ a) => {
    const [lo, hi] = /** @type {[number, number]} */ (wilson(a.won, a.n))
    return { n: a.n, won: a.won, stated: r4(a.sum / a.n), rate: r4(a.won / a.n), ci: /** @type {[number, number]} */ ([r4(lo), r4(hi)]), small: a.n < SMALL_SAMPLE }
  }
  return { overall: all.n ? check(all) : null, bands: [...bands].sort((a, b) => a[0] - b[0]).map(([from, a]) => ({ from, ...check(a) })) }
}

/**
 * A source's losing runs: its picks by day and kick-off. Picks of one match, or of matches that start
 * together, have no order of their own, so the fixture and market settle it: never the result.
 * @param {LedgerRow[]} rows one source's
 */
export function runsReport(rows) {
  const key = (/** @type {LedgerRow} */ r) => `${r.date}|${r.kickoff ?? ''}|${r.fixture}|${r.market}`
  const keyed = rows.map((r) => ({ k: key(r), grade: r.grade })).sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
  return losingRuns(keyed.map((r) => r.grade))
}

/** One source's record: the backtest over its own picks, its losing runs, and its stated chances checked. @param {LedgerRow[]} rows @param {string} source */
export function sourceReport(rows, source) {
  const own = rows.filter((r) => r.source === source)
  const statesChance = SOURCES.some((s) => /** @type {{ statesChance?: boolean }} */ (s).statesChance && s.tipSources.some((id) => id === source))
  return { ...backtestReport(own), runs: runsReport(own), chances: { statesChance, ...chanceReport(own) } }
}
