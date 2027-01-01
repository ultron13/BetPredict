// Aggregate accuracy statistics over a set of daily slates.
//
// Two levels, never mixed:
//  - match level  (`overall`, `bySource`, `bySport`, `byMarket`, `daily`): one graded
//    headline tip per match — what the card shows.
//  - prediction level (`predictions.*`): every individual tip graded against the score,
//    de-duplicated per match/source/market/pick so repeated tips count once.
// Accuracy = won / (won + lost). Void grades and pending matches are excluded and
// reported separately so the sample size is always visible.
//
// Every rate carries its evidence: `n` (= won + lost), `rate` (unrounded proportion),
// `ci` (95 % Wilson interval, proportions) and `small` (n < SMALL_SAMPLE). `accuracy`
// (percent, 1 dp) and `settled` (= n) are kept for display and older clients.
import { RETAIN_DAYS } from './store.mjs'
import { gradeAccumulator } from '../../shared/accumulators.mjs'
import { pickHeadline, normalizeMatch, marketGroup } from '../../shared/predictions.mjs'
import { losingRuns, wilson, SMALL_SAMPLE, logLoss, rps, brier, skillScore, dieboldMariano } from '../../shared/metrics.mjs'
import { FORECASTERS, outcomeIndex, isPreKickoff } from '../../shared/forecasts.mjs'
import { buildConsensus, probsSourceOf, CONSENSUS_KEYS } from '../../shared/predictions.mjs'
import { sourceDependence } from '../../shared/aggregate.mjs'
import { reliabilityBins, ece, murphy, oneVsRest, calibrationMethodFor } from '../../shared/calibration.mjs'
import { fixtureIdentities, dedupeSlates, occurrenceKey } from '../../shared/identity.mjs'
import { isNoResultSource, settlementCoverage } from '../../shared/coverage.mjs'
import { realPrice } from './track-record.mjs'

/**
 * @typedef {{ n: number, won: number, implied: number }} Priced the graded picks that had a real price: how many,
 *   how many won, and how many their prices implied would (the sum of 1 / odds, margin included)
 * @typedef {{ won: number, lost: number, void: number, priced?: Priced }} Tally
 * @typedef {import('../../shared/predictions.mjs').Tip} Tip
 * @typedef {{ status?: string, score?: string, tip?: Tip | null, tipResults?: Array<string | null>, twinOf?: string | null }} StatsResult
 * @typedef {Omit<import('../../shared/accumulators.mjs').AccMatch, 'result'> & { result?: StatsResult | null, forecasts?: Partial<Record<'market' | 'model', Partial<import('../../shared/forecasts.mjs').FrozenForecast>>> | null }} StatsMatch
 * @typedef {import('../../shared/accumulators.mjs').LegRef & { prob?: number | null }} TicketLeg
 * @typedef {{ status?: string, size: number, ticket?: number, legacy?: boolean, combinedProb?: number | null, fairOdds?: number | null, legs: TicketLeg[] }} Ticket
 * @typedef {{ slateDate: string, sports: Array<{ key: string, matches: StatsMatch[] }>, accumulators?: Ticket[], mixed?: { batches?: Array<{ batch?: number, tickets?: Ticket[] }> }, combos?: { tickets: Ticket[] } }} StatsSlate
 */

/** @returns {Tally} */
const blank = () => ({ won: 0, lost: 0, void: 0 })
/**
 * Count one grade, with its price when it has one (iteration 90): a hit rate means little
 * beside 50 %, as picks at 1.50 should win 67 %. Expected and actual cover the same picks.
 * @param {Tally} tally @param {'won' | 'lost' | 'void'} grade @param {number | null} [odds]
 */
function count(tally, grade, odds = null) {
  tally[grade]++
  if (odds == null || grade === 'void') return
  const p = (tally.priced ??= { n: 0, won: 0, implied: 0 })
  p.n++
  if (grade === 'won') p.won++
  p.implied += 1 / odds
}
/** @template {{ won: number, lost: number }} T @param {T} o */
export function withAcc(o) {
  const n = o.won + o.lost
  const rate = n ? o.won / n : null
  return {
    ...o,
    settled: n,
    accuracy: rate != null ? Math.round(rate * 1000) / 10 : null,
    n,
    rate,
    ci: n ? wilson(o.won, n) : null,
    small: n < SMALL_SAMPLE,
  }
}
/** @template {{ won: number, lost: number }} T @param {Record<string, T>} obj */
const finalise = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, withAcc(v)]))
const GRADES = new Set(['won', 'lost', 'void'])

/**
 * Per-date summary used by /api/dates and data/dates.json.
 * @param {StatsSlate} slate @param {Date} [now]
 */
export function summariseSlate(slate, now = new Date()) {
  const ms = slate.sports.flatMap((s) => s.matches)
  // I-03: no result source lists it and it kicked off 48 h ago: it will never settle.
  const noSrc = (/** @type {StatsMatch} */ m) => isNoResultSource(m, slate.slateDate, now)
  const count = (/** @type {string} */ st) => ms.filter((m) => m.result?.status === st).length
  const won = count('won')
  const lost = count('lost')
  const voided = count('void')
  return {
    date: slate.slateDate,
    total: ms.length,
    settled: won + lost,
    won,
    lost,
    void: voided,
    // Waiting for a result: unsettled matches that have something to grade. A match without
    // any gradable tip can never settle, so it is `untipped`, not pending (FRESH, 2026-12-07:
    // 247 of 247 matches showed as pending).
    // A postponed match (a source says so) is not waiting for a result: counted apart.
    pending: ms.filter((m) => !m.result && gradable(m) && !noSrc(m) && !m.postponed).length,
    postponed: ms.filter((m) => !m.result && gradable(m) && m.postponed).length,
    untipped: ms.filter((m) => !m.result && !gradable(m)).length,
    noSource: ms.filter((m) => noSrc(m) && !m.postponed).length,
  }
}

/**
 * Per-date summaries with each fixture counted once (I-01): a match also listed on another
 * slate is counted on its preferred slate only, and `duplicates` says how many were left out.
 * @param {StatsSlate[]} slates @param {Date} [now]
 */
export function summariseSlates(slates, now = new Date()) {
  const ids = fixtureIdentities(slates)
  const kept = dedupeSlates(slates, ids)
  return kept.map((s, i) => {
    const own = /** @type {StatsSlate} */ (slates[i])
    let all = 0
    for (const sp of own.sports) all += sp.matches.length
    const row = summariseSlate(s, now)
    // Which of this slate's matches those are ("sport|id"), so a page listing the day can leave
    // them out of its figures as the record does (live 2026-12-14: Results showed 11 Dec as
    // 58–44 under a chart reading 39–29).
    const date = own.slateDate
    const duplicateIds = own.sports.flatMap((sp) => sp.matches.filter((m) => ids.duplicates.has(occurrenceKey(date, sp.key, m.id))).map((m) => `${sp.key}|${m.id}`))
    return { ...row, duplicates: all - row.total, duplicateIds: [...new Set(duplicateIds)] }
  })
}

const gradable = (/** @type {StatsMatch} */ m) => Boolean(pickHeadline(normalizeMatch(m).tips))

/**
 * Accumulator record per size, graded from each slate's ledger. An accumulator is
 * won only when every non-void leg won; legs are also counted individually.
 */
// `tickets` picks which tickets of a slate to count: its daily ones by default; I-23 counts
// mixed batches separately (`mixedTickets`), so neither record inflates the other.
/** @param {StatsSlate} slate @returns {Ticket[]} */
export const mixedTickets = (slate) => (slate.mixed?.batches || []).flatMap((b) => b.tickets || [])

/**
 * @param {StatsSlate[]} slates @param {{ idOf: Map<string, string>, duplicates: Set<string> }} [ids]
 * @param {{ tickets?: (s: StatsSlate) => Ticket[] }} [opts]
 */
export function accumulatorStats(slates, ids = fixtureIdentities(slates), { tickets = (s) => s.accumulators || [] } = {}) {
  /** @typedef {Tally & { built: number, tickets: number, days: number, pending: number, legs: Tally, _dates: Set<string>, _legs: Set<string>, _results: Array<{ date: string, status: string }> }} SizeRow */
  /** @type {Record<string, SizeRow>} */
  const out = {}
  const seen = new Set()
  for (const slate of slates) {
    if (seen.has(slate.slateDate)) continue
    seen.add(slate.slateDate)
    for (const a of tickets(slate)) {
      if (a.status !== 'built') continue
      const row = (out[a.size] ??= { built: 0, tickets: 0, days: 0, ...blank(), pending: 0, legs: blank(), _dates: new Set(), _legs: new Set(), _results: [] })
      const g = gradeAccumulator(a, slate)
      row._results.push({ date: slate.slateDate, status: g.status })
      row.built++
      row.tickets++
      row._dates.add(slate.slateDate)
      row.days = row._dates.size
      if (g.status === 'won' || g.status === 'lost' || g.status === 'void') row[g.status]++
      else if (g.status === 'pending') row.pending++
      // A leg is counted once per size: the same pick on the same fixture, in several
      // tickets or on several slates (I-01), is one leg.
      a.legs.forEach((l, i) => {
        const r = g.legResults[i]
        if (r !== 'won' && r !== 'lost' && r !== 'void') return
        // A mixed leg's own day (I-23); a daily leg's is its slate's.
        const occ = occurrenceKey(l.date ?? slate.slateDate, l.sport, l.matchId)
        const fixture = ids.idOf.get(occ) ?? occ
        const lk = `${fixture}|${l.market}|${l.pick}`.toLowerCase()
        if (row._legs.has(lk)) return
        row._legs.add(lk)
        row.legs[r]++
      })
    }
  }
  // Losing runs (iteration 193): by day, then in the order the day lists them.
  const runs = (/** @type {SizeRow['_results']} */ rs) => losingRuns([...rs].sort((a, b) => a.date.localeCompare(b.date)).map((r) => r.status))
  return Object.fromEntries(Object.entries(out).map(([k, { _dates, _legs, _results, ...v }]) => [k, { ...withAcc(v), legs: withAcc(v.legs), runs: runs(_results) }]))
}

/**
 * Every BetPredict accumulator built in the retained window, newest first, each graded
 * from its slate's ledger with per-leg results. `status` filters ('won', 'lost', …).
 * `kind: 'mixed'` lists the mixed batches' tickets instead (iteration 132), each with its
 * `batch`. There are twice as many of those as daily ones, so their legs come only when one
 * batch is asked for (`date` and `batch`), each with its own day. `kind: 'combos'` lists the
 * same-match combos (iteration 158), whose `size` is their number of matches.
 * @param {StatsSlate[]} slates
 * @param {{ status?: string, kind?: 'daily' | 'mixed' | 'combos', date?: string, batch?: number }} [opts]
 */
export function accumulatorHistory(slates, { status = undefined, kind = 'daily', date = undefined, batch = undefined } = {}) {
  const mixed = kind === 'mixed'
  const withLegs = !mixed || batch !== undefined
  /** @type {Array<Record<string, unknown> & { date: string, size: number, ticket: number, batch?: number }>} */
  const out = []
  const seen = new Set()
  for (const slate of slates) {
    if (seen.has(slate.slateDate)) continue
    seen.add(slate.slateDate)
    if (date && slate.slateDate !== date) continue
    /** @type {Array<{ a: Ticket, n?: number }>} */
    const tickets = mixed
      ? (slate.mixed?.batches || []).flatMap((b, i) => (b.tickets || []).map((a) => ({ a, n: b.batch ?? i + 1 })))
      : ((kind === 'combos' ? slate.combos?.tickets : slate.accumulators) || []).map((a) => ({ a }))
    for (const { a, n } of tickets) {
      if (a.status !== 'built' || (batch !== undefined && n !== batch)) continue
      const g = gradeAccumulator(a, slate)
      if (status && g.status !== status) continue
      out.push({
        date: slate.slateDate, ...(mixed ? { batch: n } : {}), size: a.size, ticket: a.ticket ?? 1, status: g.status,
        // Accumulators built from the retired placeholder model: their chance and fair
        // odds came from seeded numbers, so they are withheld (shared/predictions.mjs).
        ...(a.legacy ? { legacy: true, combinedProb: null, fairOdds: null } : { combinedProb: a.combinedProb, fairOdds: a.fairOdds }),
        won: g.won, lost: g.lost, void: g.void, pending: g.pending,
        ...(withLegs ? { legs: a.legs.map((l, i) => ({ ...(mixed ? { date: l.date ?? slate.slateDate } : {}), sport: l.sport, home: l.home, away: l.away, market: l.market, pick: l.pick, prob: l.prob, result: g.legResults[i] })) } : {}),
      })
    }
  }
  return out.sort((x, y) => y.date.localeCompare(x.date) || (y.batch ?? 0) - (x.batch ?? 0) || x.size - y.size || x.ticket - y.ticket)
}

// ---------------------------------------------------------------------------
// Proper scores of the frozen probability forecasts (match result).
//
// Each settled match with a usable final score contributes one score per forecaster
// whose vector was frozen before the start (shared/forecasts.mjs). Log loss is primary;
// RPS (ordered home, draw, away) and Brier are reported beside it. The model is compared
// with the market only on matches both forecast (paired), as a skill score
// 1 − S_model / S_market and a Diebold–Mariano test on per-match log loss.
// Probabilities are floored at 1e-15 for log loss, so a confident miss scores ≈ 34.5
// nats instead of Infinity (which JSON cannot carry).

const P_FLOOR = 1e-15
const RULES = { logLoss, rps, brier }
/** @typedef {{ logLoss: number, rps: number, brier: number }} MatchScore */
/** @typedef {keyof MatchScore} Rule */

/** @param {number[]} v */
function floored(v) {
  if (v.every((p) => p >= P_FLOOR)) return v
  const f = v.map((p) => Math.max(p, P_FLOOR))
  const s = f.reduce((a, b) => a + b, 0)
  return f.map((p) => p / s)
}

/** @param {number[]} v @param {number} o @returns {MatchScore} */
function scoreOne(v, o) {
  return { logLoss: logLoss(floored(v), o), rps: rps(v, o), brier: brier(v, o) }
}

/**
 * @typedef {{ n: number, logLoss: number | null, rps: number | null, brier: number | null }} MeanScore
 *   a forecaster's average scores (null with no scored match)
 * @typedef {{ n: number, model: MeanScore, market: MeanScore, skill: Record<string, number | null>,
 *   dm: ReturnType<typeof dieboldMariano> | null }} PairedScores the model against the market on matches both forecast
 * @typedef {{ market: MeanScore, model: MeanScore, paired: PairedScores | null,
 *   excluded: { inPlay: number, unscorable: number, unverifiedTiming: number },
 *   calibration: Record<string, ReturnType<typeof calibrationReport>> }} ForecastScores stats.scores
 */

/** @param {MatchScore[]} rows @returns {MeanScore} */
const meanOf = (rows) => {
  const n = rows.length
  const avg = (/** @type {Rule} */ k) => (n ? rows.reduce((s, r) => s + r[k], 0) / n : null)
  return { n, logLoss: avg('logLoss'), rps: avg('rps'), brier: avg('brier') }
}

/**
 * Score the frozen forecasts of the given matches. See the block comment above.
 * @param {StatsMatch[]} matches
 * @returns {ForecastScores}
 */
export function forecastScores(matches) {
  /** @type {Record<string, MatchScore[]>} */
  const per = Object.fromEntries(FORECASTERS.map((f) => [f, []]))
  /** @type {Record<string, { v: number[][], o: number[] }>} */
  const vecs = Object.fromEntries(FORECASTERS.map((f) => [f, { v: [], o: [] }]))
  /** @type {Array<{ market: MatchScore, model: MatchScore }>} */
  const pairs = []
  const excluded = { inPlay: 0, unscorable: 0, unverifiedTiming: 0 }
  for (const m of matches) {
    const fc = m.forecasts
    if (!m.result || !fc) continue
    const sm = String(m.result.score ?? '').match(/^(\d+)-(\d+)$/)
    const start = fc.market?.commenceAt
    /** @type {Partial<Record<'market' | 'model', MatchScore>>} */
    const row = {}
    for (const name of FORECASTERS) {
      const f = fc[name]
      if (!f || !Array.isArray(f.probs)) continue
      const o = sm ? outcomeIndex(+sm[1], +sm[2], f.probs.length === 3) : null
      if (o == null) { excluded.unscorable++; continue }
      const timing = isPreKickoff({ ...f, commenceAt: f.commenceAt ?? start })
      if (timing === false) { excluded.inPlay++; continue }
      if (timing === null) excluded.unverifiedTiming++
      /** @type {MatchScore} */
      let s
      try {
        s = scoreOne(f.probs, o)
      } catch {
        excluded.unscorable++
        continue
      }
      row[name] = s
      per[name]?.push(s)
      vecs[name]?.v.push(f.probs)
      vecs[name]?.o.push(o)
    }
    if (row.market && row.model) pairs.push({ market: row.market, model: row.model })
  }
  /** @type {PairedScores | null} */
  let paired = null
  if (pairs.length) {
    const model = meanOf(pairs.map((r) => r.model))
    const market = meanOf(pairs.map((r) => r.market))
    paired = {
      n: pairs.length,
      model,
      market,
      skill: Object.fromEntries(/** @type {Rule[]} */ (Object.keys(RULES)).map((k) => [k, skillScore(model[k], market[k])])),
      dm: pairs.length >= 2 ? dieboldMariano(pairs.map((r) => r.model.logLoss), pairs.map((r) => r.market.logLoss)) : null,
    }
  }
  return {
    market: meanOf(per.market ?? []),
    model: meanOf(per.model ?? []),
    paired,
    excluded,
    calibration: Object.fromEntries(FORECASTERS.map((f) => [f, calibrationReport(vecs[f]?.v ?? [], vecs[f]?.o ?? [])])),
  }
}

/** Below this many one-vs-rest points the reliability diagram is not drawn (too few per bin). */
export const MIN_RELIABILITY_POINTS = 30

/**
 * How well calibrated one forecaster's frozen forecasts were (backlog A9): one-vs-rest pairs
 * over every outcome, 10 equal-mass reliability bins with Wilson intervals, ECE, the Murphy
 * decomposition, and the recalibration the sample could support. Null bins below
 * MIN_RELIABILITY_POINTS; the counts are always given.
 * @param {number[][]} vectors @param {number[]} outcomes
 */
export function calibrationReport(vectors, outcomes) {
  const { ps, ys } = oneVsRest(vectors, outcomes)
  const n = ps.length
  if (n < MIN_RELIABILITY_POINTS) return { forecasts: vectors.length, points: n, bins: null, ece: null, murphy: null, recalibration: calibrationMethodFor(vectors.length) }
  const bins = reliabilityBins(ps, ys, { bins: 10 })
  return { forecasts: vectors.length, points: n, bins, ece: ece(bins), murphy: murphy(ps, ys), recalibration: calibrationMethodFor(vectors.length) }
}

export const STATS_PERIODS = [7, 14, RETAIN_DAYS]

/**
 * Slates within the last `days` days, counted back from the newest slate date (inclusive).
 * @template {{ slateDate: string }} S @param {S[]} slates @param {number | null | undefined} days
 */
export function withinDays(slates, days) {
  if (!days || days >= RETAIN_DAYS || !slates.length) return slates
  const newest = slates.reduce((d, s) => (s.slateDate > d ? s.slateDate : d), '')
  const from = new Date(`${newest}T00:00:00Z`)
  from.setUTCDate(from.getUTCDate() - (days - 1))
  const cutoff = from.toISOString().slice(0, 10)
  return slates.filter((s) => s.slateDate >= cutoff)
}

/** @param {StatsSlate[]} allSlates @param {Date} [now] @param {{ days?: number }} [opts] */
export function computeStats(allSlates, now = new Date(), { days = RETAIN_DAYS } = {}) {
  const windowed = withinDays(allSlates, days)
  // Each fixture once (I-01): a match listed on several slates is counted on one of them.
  const ids = fixtureIdentities(windowed)
  const slates = dedupeSlates(windowed, ids)
  const overall = blank()
  /** @type {Record<string, Tally>} */
  const bySource = {}
  /** @type {Record<string, Tally>} */
  const bySport = {}
  /** @type {Record<string, Tally>} */
  const byMarket = {}
  /** @type {{ overall: Tally, bySource: Record<string, Tally>, byMarket: Record<string, Tally>, bySport: Record<string, Tally>, bySourceSport: Record<string, Record<string, Tally>>, bySourceMarket: Record<string, Record<string, Tally>> }} */
  const pred = { overall: blank(), bySource: {}, byMarket: {}, bySport: {}, bySourceSport: {}, bySourceMarket: {} }
  /** @type {ReturnType<typeof withAcc<Tally & { date: string, pending: number, postponed: number, untipped: number, noSource: number }>>[]} */
  const daily = []
  const seenMatches = new Set()
  let pending = 0
  let untipped = 0
  let noSource = 0
  let postponed = 0
  let totalMatches = 0
  /** @type {Array<Record<string, string>>} */
  const expertPicks = [] // { source: outcome } per match with ≥ 2 expert picks
  /** @type {Record<string, Record<string, Record<string, number>>>} */
  const confusion = {} // source → actual outcome → pick → n (settled match-result picks)
  const favourite = { n: 0, hits: 0 } // how often the bookmaker favourite won
  /** @type {StatsMatch[]} */
  const scored = []

  for (const slate of slates) {
    const day = { date: slate.slateDate, ...blank(), pending: 0, postponed: 0, untipped: 0, noSource: 0 }
    for (const sport of slate.sports) {
      const sportTally = (bySport[sport.key] ??= blank())
      for (const m of sport.matches) {
        const mk = `${slate.slateDate}|${sport.key}|${m.id}`
        if (seenMatches.has(mk)) continue
        seenMatches.add(mk)
        totalMatches++
        // Every expert's match-result pick, settled or not: dependence is about the picks.
        const experts = buildConsensus(m).experts
        if (experts.length >= 2) expertPicks.push(Object.fromEntries(experts.map((e) => [e.source, e.outcome])))
        if (!m.result) {
          // As in summariseSlate: a match with no gradable tip can never settle, so it is
          // `untipped`, not pending (live 2026-12-13: "Pending 1,496 of 1,856" over 31 days).
          if (!gradable(m)) { untipped++; day.untipped++ } else if (m.postponed) { postponed++; day.postponed++ } else if (isNoResultSource(m, slate.slateDate, now)) { noSource++; day.noSource++ } else { pending++; day.pending++ }
          continue
        }
        const actual = actualOutcome(m, sport.key)
        if (actual) {
          for (const e of experts) {
            const row = ((confusion[e.source] ??= {})[actual] ??= {})
            row[e.outcome] = (row[e.outcome] ?? 0) + 1
          }
          const probs = m.probs
          if (probsSourceOf(m) === 'market' && probs) {
            const keys = CONSENSUS_KEYS.filter((k) => Number.isFinite(probs[k]))
            const fav = keys.reduce((a, b) => ((probs[b] ?? 0) > (probs[a] ?? 0) ? b : a))
            favourite.n++
            if (fav === actual) favourite.hits++
          }
        }
        scored.push(m)
        const st = m.result.status
        if (st !== 'won' && st !== 'lost' && st !== 'void') continue
        const head = m.result.tip
        const at = (m.tips ?? []).findIndex((t) => t.source === head?.source && t.market === head?.market && t.pick === head?.pick)
        // A quarter line's half win or half loss is not the win or loss its price implies.
        const halved = String(m.result.tipResults?.[at] ?? '').startsWith('half')
        const price = halved ? null : realPrice(m.tips?.[at])
        count(overall, st, price)
        day[st]++
        count(sportTally, st, price)
        const src = m.result.tip?.source ?? 'unknown'
        count((bySource[src] ??= blank()), st, price)
        const market = m.result.tip ? marketGroup(m.result.tip, m.home ?? null, m.away ?? null) : 'Unknown'
        count((byMarket[market] ??= blank()), st, price)

        const grades = m.result.tipResults
        if (!Array.isArray(grades)) continue
        const seenTips = new Set()
        ;(m.tips ?? []).forEach((t, i) => {
          // A quarter line's half win counts as won and its half loss as lost (the side was right
          // or wrong); the backtest prices them exactly (scripts/lib/track-record.mjs).
          const g = grades[i] === 'half-won' ? 'won' : grades[i] === 'half-lost' ? 'lost' : grades[i]
          if (g !== 'won' && g !== 'lost' && g !== 'void') return
          const source = t.source ?? 'unknown'
          const tk = `${t.source}|${t.market}|${t.pick}`.toLowerCase()
          if (seenTips.has(tk)) return
          seenTips.add(tk)
          const odds = grades[i] === g ? realPrice(t) : null
          count(pred.overall, g, odds)
          count((pred.bySource[source] ??= blank()), g, odds)
          const mg = marketGroup(t, m.home ?? null, m.away ?? null)
          count((pred.byMarket[mg] ??= blank()), g, odds)
          // Sources tip different mixes of markets (Statarea only results; the others also
          // correct scores, which rarely hit), so a like-for-like comparison is per market.
          count(((pred.bySourceMarket[source] ??= {})[mg] ??= blank()), g, odds)
          count((pred.bySport[sport.key] ??= blank()), g, odds)
          count(((pred.bySourceSport[source] ??= {})[sport.key] ??= blank()), g, odds)
        })
      }
    }
    daily.push(withAcc(day))
  }

  return {
    updatedAt: now.toISOString(),
    windowDays: Math.min(days, RETAIN_DAYS),
    // Days in the window with a graded pick: the record's real span while history is younger
    // than the window (2026-12-15: "Hit rate, 31 days" over 5 days of results).
    settledDays: daily.filter((d) => d.settled > 0).length,
    totalMatches,
    pending,
    // Tipped matches a source says were postponed: not graded, not pending.
    postponed,
    untipped,
    // Tipped matches no result source lists, 48 h past kick-off: never settle (I-03).
    noSource,
    overall: withAcc(overall),
    bySource: finalise(bySource),
    bySport: finalise(bySport),
    byMarket: finalise(byMarket),
    predictions: {
      overall: withAcc(pred.overall),
      bySource: finalise(pred.bySource),
      byMarket: finalise(pred.byMarket),
      bySport: finalise(pred.bySport),
      // Each provider's record on each sport: source → sport → record.
      bySourceSport: Object.fromEntries(Object.entries(pred.bySourceSport).map(([k, v]) => [k, finalise(v)])),
      bySourceMarket: Object.fromEntries(Object.entries(pred.bySourceMarket).map(([k, v]) => [k, finalise(v)])),
    },
    daily: daily.sort((a, b) => a.date.localeCompare(b.date)),
    // Which competitions' tipped matches a result source lists (I-03).
    coverage: settlementCoverage(windowed, now),
    // Fixtures listed on more than one slate and counted once.
    duplicates: ids.duplicates.size,
    // Tickets are graded on their own slate, so they use every slate; legs count once.
    accumulators: accumulatorStats(windowed, ids),
    mixedAccumulators: accumulatorStats(windowed, ids, { tickets: mixedTickets }),
    comboAccumulators: accumulatorStats(windowed, ids, { tickets: (s) => s.combos?.tickets ?? [] }), // by matches, not legs (iteration 157)
    scores: forecastScores(scored),
    // How alike the expert sources pick (A10): ρ for "≈ n independent", or null until measured.
    dependence: sourceDependence(expertPicks),
    // Inputs of the consensus probability (A10 slice 2): each expert source's settled
    // match-result picks by actual outcome, and how often the market favourite won.
    consensusModel: { confusion, favourite: { ...favourite, rate: favourite.n ? favourite.hits / favourite.n : null } },
  }
}

/**
 * The settled result as home / draw / away from the final score; null when it cannot be read.
 * @param {{ result?: { score?: string } | null, probs?: { draw?: number } | null }} m @param {string} sportKey
 */
export function actualOutcome(m, sportKey) {
  const sc = String(m.result?.score ?? '').match(/^(\d+)-(\d+)$/)
  if (!sc) return null
  const draws = sportKey === 'football' || Number.isFinite(m.probs?.draw)
  const i = outcomeIndex(Number(sc[1]), Number(sc[2]), draws)
  return i == null ? null : (draws ? CONSENSUS_KEYS : ['home', 'away'])[i]
}
