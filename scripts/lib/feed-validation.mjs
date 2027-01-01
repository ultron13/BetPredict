/**
 * Ingestion validation for external feeds (ENTERPRISE_PROGRESS.md, Phase 2).
 *
 * Every source is a scraped page or a third-party API, and any of them can change shape or send
 * garbage: a team name that is a chunk of HTML, a kick-off of "NaN", odds of 0 or 1e9, a link to
 * another site. Before this, whatever a parser produced went straight into the slate the UI and
 * the accumulator builder read. Now each source's parsed entries pass through here first:
 *
 *   - An entry whose identity is unusable (team names, kick-off, date, link, score) is
 *     quarantined: dropped from the run, counted, and logged with its reasons.
 *   - A tip that is malformed is dropped on its own; the match keeps its other tips.
 *   - Market probabilities that are not a probability vector are removed (the match stays,
 *     without them).
 *
 * The result feeds the source's report (`rejected`, `rejectReasons`) so the admin console and
 * the job record show a degrading feed, and a source whose every entry was rejected is an error.
 * Bounds are deliberately loose: they stop corruption, not unusual-but-real data.
 */
import { logger } from '../../shared/logger.mjs'

export const LIMITS = {
  nameMax: 80,
  leagueMax: 120,
  marketMax: 80,
  pickMax: 120,
  oddsMin: 1, // exclusive: a decimal price must be above 1
  oddsMax: 1000,
  goalsMax: 30,
  // The most one side can have scored, by sport (iteration 203: 200-0 was accepted as a football score). Above
  // anything played at this level: 31 goals is football's international record. Cricket runs, and a score whose
  // sport is not stated (the owner's own), keep the widest limit.
  finalScoreMax: 999,
  finalScoreMaxBySport: /** @type {Record<string, number>} */ ({ football: 31, basketball: 300 }),
  kickoffWindowDays: 400,
  reasonsKept: 5,
}

const DAY_MS = 86_400_000
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/
const MARKUP = /[<>]|&#?\w+;/
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const CLOCK = /^(TBD|\d{1,2}:\d{2})$/

/** @typedef {Record<string, unknown>} Obj */
/** @type {(x: unknown) => x is Obj} */
const isObj = (x) => x != null && typeof x === 'object' && !Array.isArray(x)
/** @type {(x: unknown) => x is number} */
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)

/**
 * Why a display text is unusable, or null when it is fine.
 * @param {unknown} v @param {number} max @param {string} field
 * @returns {string | null}
 */
export function textProblem(v, max, field) {
  if (typeof v !== 'string') return `${field} is not text`
  const t = v.trim()
  if (!t) return `${field} is empty`
  if (t.length > max) return `${field} is longer than ${max} characters`
  if (CONTROL.test(t)) return `${field} has control characters`
  if (MARKUP.test(t)) return `${field} contains markup`
  return null
}

/**
 * Why a tip is unusable, or null.
 * @param {unknown} tip
 * @returns {string | null}
 */
export function tipProblem(tip) {
  if (!isObj(tip)) return 'tip is not an object'
  const text = textProblem(tip.market, LIMITS.marketMax, 'tip market') ?? textProblem(tip.pick, LIMITS.pickMax, 'tip pick')
  if (text) return text
  if (tip.odds != null && !(isNum(tip.odds) && tip.odds > LIMITS.oddsMin && tip.odds <= LIMITS.oddsMax)) return `tip odds ${JSON.stringify(tip.odds)} are not a decimal price in (1, ${LIMITS.oddsMax}]`
  if (tip.confidence != null && !(isNum(tip.confidence) && tip.confidence >= 0 && tip.confidence <= 100)) return `tip confidence ${JSON.stringify(tip.confidence)} is outside 0–100`
  if (tip.statedChance != null && !(isNum(tip.statedChance) && tip.statedChance > 0 && tip.statedChance < 1)) return `tip statedChance ${JSON.stringify(tip.statedChance)} is not between 0 and 1`
  return null
}

/**
 * Why a probability vector is unusable, or null. Draw may be 0 (two-way markets).
 * @param {unknown} probs
 * @returns {string | null}
 */
export function probsProblem(probs) {
  if (!isObj(probs)) return 'probabilities are not an object'
  const parts = [probs.home, probs.draw ?? 0, probs.away]
  if (!parts.every((p) => isNum(p) && p >= 0 && p <= 1)) return 'a probability is outside [0, 1]'
  const total = /** @type {number[]} */ (parts).reduce((a, b) => a + b, 0)
  if (Math.abs(total - 1) > 0.02) return `probabilities sum to ${total.toFixed(3)}, not 1`
  return null
}

/**
 * Problems with an entry's identity (any one quarantines the entry).
 * @param {Obj} e
 * @param {{ host?: string | null, now?: Date }} ctx
 * @returns {string[]}
 */
function identityProblems(e, { host = null, now = new Date() }) {
  const out = []
  const home = textProblem(e.home, LIMITS.nameMax, 'home team')
  const away = textProblem(e.away, LIMITS.nameMax, 'away team')
  if (home) out.push(home)
  if (away) out.push(away)
  if (!home && !away && String(e.home).trim().toLowerCase() === String(e.away).trim().toLowerCase()) out.push('home and away are the same team')
  if (e.kickoffUtc != null) {
    const t = typeof e.kickoffUtc === 'string' && ISO_INSTANT.test(e.kickoffUtc) ? Date.parse(e.kickoffUtc) : NaN
    if (!Number.isFinite(t)) out.push(`kickoffUtc ${JSON.stringify(e.kickoffUtc)} is not an ISO instant`)
    else if (Math.abs(t - now.getTime()) > LIMITS.kickoffWindowDays * DAY_MS) out.push(`kickoffUtc ${e.kickoffUtc} is more than ${LIMITS.kickoffWindowDays} days away`)
  }
  if (e.kickoff != null && !(typeof e.kickoff === 'string' && CLOCK.test(e.kickoff))) out.push(`kickoff ${JSON.stringify(e.kickoff)} is not HH:MM or TBD`)
  if (e.matchDate != null && !(typeof e.matchDate === 'string' && DAY.test(e.matchDate) && Number.isFinite(Date.parse(e.matchDate)))) out.push(`matchDate ${JSON.stringify(e.matchDate)} is not YYYY-MM-DD`)
  if (e.league != null) { const p = textProblem(e.league, LIMITS.leagueMax, 'league'); if (p) out.push(p) }
  for (const k of ['hg', 'ag']) {
    const g = e[k]
    if (g != null && !(Number.isInteger(g) && /** @type {number} */ (g) >= 0 && /** @type {number} */ (g) <= LIMITS.goalsMax)) out.push(`${k} ${JSON.stringify(g)} is not a score`)
  }
  if (e.link != null) {
    let url = null
    try { url = new URL(String(e.link)) } catch { /* reported below */ }
    if (!url || url.protocol !== 'https:') out.push('link is not an https URL')
    else if (host && url.hostname.replace(/^www\./, '') !== host) out.push(`link points to ${url.hostname}, not ${host}`)
  }
  return out
}

/**
 * The entry with malformed tips and probabilities removed, and what was removed.
 * @param {Obj} e
 * @returns {{ entry: Obj, dropped: string[] }}
 */
function pruneEntry(e) {
  /** @type {string[]} */
  const dropped = []
  /** @type {Obj} */
  const entry = { ...e }
  for (const key of ['extra', 'tips']) {
    const list = e[key]
    if (list == null) continue
    if (!Array.isArray(list)) { dropped.push(`${key} is not a list`); entry[key] = []; continue }
    entry[key] = list.filter((t) => {
      const p = tipProblem(t)
      if (p) dropped.push(p)
      return !p
    })
  }
  if (e.probs != null) {
    const p = probsProblem(e.probs)
    if (p) { dropped.push(p); delete entry.probs; delete entry.probsSource }
  }
  return { entry, dropped }
}

/**
 * @typedef {{ accepted: number, rejected: number, pruned: number, reasons: string[] }} FeedCheck
 *   `rejected` entries were quarantined; `pruned` counts tips / probability sets removed from
 *   entries that were kept; `reasons` holds the first few, labelled with the match.
 */

/**
 * Validate a source's parsed entries (a Map keyed by match, as the scrapers return).
 * @template V
 * @param {string} source the source id (for the log and the reasons)
 * @param {Map<string, V>} map
 * @param {{ host?: string | null, now?: Date, log?: import('../../shared/logger.mjs').LogFn }} [options]
 * @returns {{ map: Map<string, V>, check: FeedCheck }}
 */
export function validateEntries(source, map, { host = null, now = new Date(), log = logger } = {}) {
  /** @type {Map<string, V>} */
  const clean = new Map()
  /** @type {FeedCheck} */
  const check = { accepted: 0, rejected: 0, pruned: 0, reasons: [] }
  const note = (/** @type {string} */ key, /** @type {string} */ why) => { if (check.reasons.length < LIMITS.reasonsKept) check.reasons.push(`${key}: ${why}`) }
  for (const [key, value] of map) {
    if (!isObj(value)) { check.rejected++; note(key, 'entry is not an object'); continue }
    const problems = identityProblems(value, { host, now })
    if (problems.length) {
      check.rejected++
      note(key, problems.join('; '))
      log('warn', 'feed_entry_rejected', { source, match: key.slice(0, 160), problems })
      continue
    }
    const { entry, dropped } = pruneEntry(value)
    if (dropped.length) {
      check.pruned += dropped.length
      note(key, `removed ${dropped.join('; ')}`)
      log('warn', 'feed_entry_pruned', { source, match: key.slice(0, 160), dropped })
    }
    clean.set(key, /** @type {V} */ (/** @type {unknown} */ (entry)))
    check.accepted++
  }
  return { map: clean, check }
}

/**
 * Validate a list of entries (bettingexpert fixtures): the same checks, keyed by position.
 * @template V
 * @param {string} source
 * @param {V[]} list
 * @param {{ host?: string | null, now?: Date, log?: import('../../shared/logger.mjs').LogFn }} [options]
 * @returns {{ list: V[], check: FeedCheck }}
 */
export function validateList(source, list, options = {}) {
  const keyed = new Map(list.map((v, i) => {
    /** @type {Obj} */
    const o = isObj(v) ? v : {}
    return [`${i}:${String(o.home ?? '?')} v ${String(o.away ?? '?')}`, v]
  }))
  const { map, check } = validateEntries(source, keyed, options)
  return { list: [...map.values()], check }
}

/**
 * Validate one raw The Odds API event before it is turned into an entry. Bookmaker outcomes
 * with an impossible price are removed (so they cannot skew the consensus average); the event
 * is rejected when its teams or start time are unusable. A returned event has usable team names
 * and start time and only well-formed outcomes, so it is typed as the client's `OddsEvent`.
 * @param {unknown} event
 * @param {{ now?: Date }} [options]
 * @returns {{ event: import('./odds-api.mjs').OddsEvent | null, problems: string[], pruned: number }}
 */
export function validateOddsEvent(event, { now = new Date() } = {}) {
  if (!isObj(event)) return { event: null, problems: ['event is not an object'], pruned: 0 }
  const problems = identityProblems({ home: event.home_team, away: event.away_team, kickoffUtc: event.commence_time }, { now })
  if (event.commence_time == null) problems.push('commence_time is missing')
  if (problems.length) return { event: null, problems, pruned: 0 }
  let pruned = 0
  const bookmakers = (Array.isArray(event.bookmakers) ? event.bookmakers : []).filter(isObj).map((bk) => ({
    ...bk,
    markets: (Array.isArray(bk.markets) ? bk.markets : []).filter(isObj).filter((m) => {
      const outcomes = Array.isArray(m.outcomes) ? m.outcomes : []
      const ok = outcomes.length > 0 && outcomes.every((o) => isObj(o) && typeof o.name === 'string' && o.name.length <= LIMITS.nameMax && isNum(o.price) && o.price > LIMITS.oddsMin && o.price <= LIMITS.oddsMax && (o.point == null || isNum(o.point)))
      if (!ok) pruned++
      return ok
    }),
  }))
  const checked = /** @type {import('./odds-api.mjs').OddsEvent} */ (/** @type {unknown} */ ({ ...event, bookmakers }))
  return { event: checked, problems: [], pruned }
}

/**
 * A source report with the validation outcome folded in: the count is what was accepted, a
 * source whose every entry was rejected is an error, and some rejections are visible.
 * @template {{ status: string, count: number, error?: string }} R
 * @param {R} report
 * @param {FeedCheck} check
 * @param {{ count: number, ahead?: Record<string, number> }} [kept] accepted entries of the slate's own
 *   day, and per coming day, for a source read for more than one: `count` and the status are the day's
 * @returns {R & { rejected?: number, pruned?: number, rejectReasons?: string[] }}
 */
export function withCheck(report, check, kept = { count: check.accepted }) {
  if (!check.rejected && !check.pruned) return report
  const out = { ...report, ...kept, rejected: check.rejected, pruned: check.pruned, rejectReasons: check.reasons }
  if (check.rejected && !check.accepted && report.status !== 'error') {
    return { ...out, status: 'error', error: `All ${check.rejected} entries failed validation (${check.reasons[0] ?? 'see the log'})`.slice(0, 200) }
  }
  if (report.count > 0 && !kept.count && report.status !== 'error') {
    return { ...out, status: 'error', error: `All ${report.count} entries of the day failed validation (${check.reasons[0] ?? 'see the log'})`.slice(0, 200) }
  }
  return out
}

/**
 * A scraper's result with its entries checked and the outcome in its report. `later` says which
 * entries belong to a coming day (Statarea, iteration 144); the rest are the slate's own day's.
 * @template {{ map: Map<string, unknown>, report: { status: string, count: number, error?: string, ahead?: Record<string, number> }, later?: Map<string, string> }} T
 * @param {string} id @param {T} r
 * @param {{ host?: string | null, now?: Date, log?: import('../../shared/logger.mjs').LogFn }} [options]
 * @returns {T}
 */
export function checkFeed(id, r, options) {
  const { map, check } = validateEntries(id, r.map, options)
  const { later } = r
  if (!later) return { ...r, map, report: withCheck(r.report, check) }
  const kept = { count: 0, ahead: Object.fromEntries(Object.keys(r.report.ahead ?? {}).map((d) => [d, 0])) }
  for (const key of map.keys()) {
    const day = later.get(key)
    if (day) kept.ahead[day] = (kept.ahead[day] ?? 0) + 1
    else kept.count++
  }
  return { ...r, map, report: withCheck(r.report, check, kept) }
}

/**
 * Why a final score from a results feed is unusable (an empty list when it is fine). Scores
 * arrive as numbers or numeric strings ("2"); they must be whole and within what the sport allows, so a
 * half-written "2.5", a negative or a runaway value never grades a tip.
 * @param {{ home: unknown, away: unknown, hg: unknown, ag: unknown, date?: unknown, sport?: string }} r
 * @returns {string[]}
 */
export function finalScoreProblems({ home, away, hg, ag, date = null, sport = undefined }) {
  const out = []
  const max = LIMITS.finalScoreMaxBySport[sport ?? ''] ?? LIMITS.finalScoreMax
  const h = textProblem(home, LIMITS.nameMax, 'home team')
  const a = textProblem(away, LIMITS.nameMax, 'away team')
  if (h) out.push(h)
  if (a) out.push(a)
  if (!h && !a && String(home).trim().toLowerCase() === String(away).trim().toLowerCase()) out.push('home and away are the same team')
  for (const [k, v] of /** @type {const} */ ([['home score', hg], ['away score', ag]])) {
    const n = typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : v
    if (!(Number.isInteger(n) && /** @type {number} */ (n) >= 0 && /** @type {number} */ (n) <= max)) out.push(`${k} ${JSON.stringify(v)} is not a whole number from 0 to ${max}`)
  }
  if (date != null && !(typeof date === 'string' && DAY.test(date) && Number.isFinite(Date.parse(date)))) out.push(`date ${JSON.stringify(date)} is not YYYY-MM-DD`)
  return out
}
