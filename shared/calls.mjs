// "Your own calls" (iteration 207): the reader's own chances for a match, given before kick-off, and how
// they turned out beside the bookmaker market's at the same moment. Practice at judging chances: no stakes,
// points, prizes, streaks or ranking, and nothing here suggests a bet (betpredict-data-rules).
import { asLegSaw, matchById } from './slip.mjs'
import { addDays } from './dates.mjs'
import { sameFixture, teamKey } from './identity.mjs'
import { brier } from './metrics.mjs'

/** @typedef {'home' | 'draw' | 'away'} CallOutcome */
/** Chances in whole percent, adding to 100; no `draw` where a match cannot be drawn. @typedef {{ home: number, draw?: number, away: number }} CallChances */
/**
 * @typedef {{ date: string, sport: string, matchId: string, home: string, away: string, kickoffUtc: string, at: string, p: CallChances,
 *   market?: CallChances, model?: CallChances, outcome?: CallOutcome | 'none', score?: string }} Call
 * `market`, `model`: their chances when the call was made. `outcome` 'none': there is a result, but it does not settle the call.
 * @typedef {{ id?: string, home?: string | null, away?: string | null, kickoffUtc?: string | null, probsSource?: string | null,
 *   probs?: { home?: number, draw?: number, away?: number } | null, result?: { score?: string, status?: string } | null }} CallMatch
 */

/** The newest are kept, in a browser or an account. A call takes about 300 characters. */
export const MAX_CALLS = 500
/** Days a match list, and so a result, can still be looked up (RETAIN_DAYS in scripts/lib/store.mjs; a test checks). */
export const RESULT_DAYS = 31
/** A result can be corrected: a call is looked up again for this many days after the match. */
const RECHECK_DAYS = 2

/** @param {{ home?: unknown, draw?: unknown, away?: unknown }} p @returns {CallOutcome[]} */
export const callKeys = (p) => (p.draw == null ? ['home', 'away'] : ['home', 'draw', 'away'])
/** @param {{ date: string, sport: string, matchId: string }} c */
export const callKey = (c) => `${c.date}|${c.sport}|${c.matchId}`

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** Games near in time with a word in common that `mergeCalls` compares one with. */
const MAX_ALIKE = 50
/**
 * Whether two entries are one game, and if so whether they list the teams the same way. A game can be on two days'
 * lists, and a source can rename it between two fetches: each would have been called, and counted, again. A team
 * plays one football game a day; in other sports the same two can meet on consecutive days.
 * @typedef {{ date: string, sport: string, matchId: string, home: string, away: string, kickoffUtc: string }} Listed
 * @param {Listed} a @param {Listed} b
 * @returns {'same' | 'reversed' | null}
 */
export function sameGame(a, b) {
  if (callKey(a) === callKey(b)) return 'same'
  const apart = Math.abs(Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc))
  if (a.sport !== b.sport || !(apart <= (a.sport === 'football' ? 24 * 60 : 15) * MINUTE)) return null
  return sameFixture({ home: a.home, away: a.away }, { home: b.home, away: b.away })
}
/** Chances with home and away swapped. @param {CallChances} p @returns {CallChances} */
export const turned = (p) => ({ ...p, home: p.away, away: p.home })

/**
 * The outcomes a call on this sport gives a chance to, or null where our results could not settle it: football's
 * are after 90 minutes, but a final score in ice hockey or handball may include overtime, which hides a draw.
 * @param {string} sport @param {boolean} draws
 * @returns {CallOutcome[] | null}
 */
export const callOutcomes = (sport, draws) => (sport === 'football' ? ['home', 'draw', 'away'] : draws ? null : ['home', 'away'])

/**
 * Chances typed as whole percentages. One may be left empty: it is what the others leave.
 * @param {string[]} texts
 * @returns {{ values: number[] } | { error: string }}
 */
export function parseChances(texts) {
  const read = texts.map((t) => t.trim().replace(/\s*%$/, ''))
  if (read.some((t) => t && !/^\d{1,3}$/.test(t))) return { error: 'Use whole numbers from 0 to 100, for example 45.' }
  const empty = read.filter((t) => !t).length
  if (empty > 1) return { error: texts.length > 2 ? 'Fill in at least two of the three.' : 'Fill in at least one of the two.' }
  const sum = read.reduce((s, t) => s + Number(t), 0)
  if (sum > 100) return { error: `These add up to ${sum}%. Together they must make 100%.` }
  if (!empty && sum < 100) return { error: `These add up to ${sum}%. Together they must make 100%, or leave one empty and we fill it in.` }
  return { values: read.map((t) => (t ? Number(t) : 100 - sum)) }
}

/** Published chances as whole percents adding to 100 (largest remainder), or null without one for each outcome. */
/** @param {CallMatch['probs']} probs @param {CallOutcome[]} keys @returns {CallChances | null} */
export function wholeChances(probs, keys) {
  const v = keys.map((k) => probs?.[k])
  const sum = v.reduce((/** @type {number} */ s, p) => s + (typeof p === 'number' && p >= 0 ? p : NaN), 0)
  if (!(sum > 0)) return null
  const exact = v.map((p) => (/** @type {number} */ (p) / sum) * 100)
  const out = exact.map(Math.floor)
  const order = exact.map((x, i) => i).sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]) || a - b)
  const left = 100 - out.reduce((a, b) => a + b, 0)
  for (let i = 0; i < left; i++) out[order[i]]++
  return toChances(keys, out)
}
/** @param {CallOutcome[]} keys @param {number[]} values */
export const toChances = (keys, values) => /** @type {CallChances} */ (Object.fromEntries(keys.map((k, i) => [k, values[i]])))

const isTime = (/** @type {unknown} */ v) => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v))
/** @param {CallChances} p @returns {CallChances} */
const only = (p) => toChances(callKeys(p), callKeys(p).map((k) => p[k] ?? 0))
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
/** @param {unknown} x @returns {x is CallChances} */
function isChances(x) {
  if (!x || typeof x !== 'object') return false
  const p = /** @type {Record<string, unknown>} */ (x)
  const v = callKeys(p).map((k) => p[k])
  return v.every((n) => Number.isInteger(n) && Number(n) >= 0) && v.reduce((/** @type {number} */ s, n) => s + Number(n), 0) === 100
}
/** The longest text a match's id, sport or team may have. */
const MAX_TEXT = 200
/** Stored or sent calls, checked: what is not a call, or not part of one, is left out. @param {unknown} raw @returns {Call[]} */
export function cleanCalls(raw) {
  if (!Array.isArray(raw)) return []
  return raw.filter((c) => c && ['sport', 'matchId', 'home', 'away'].every((k) => typeof c[k] === 'string' && c[k] && c[k].length <= MAX_TEXT)
    && ISO_DAY.test(c.date) && isTime(c.at) && isTime(c.kickoffUtc) && isChances(c.p))
    .map((/** @type {Call} */ { date, sport, matchId, home, away, kickoffUtc, at, p, market, model, outcome, score }) => ({
      date, sport, matchId, home, away, kickoffUtc, at, p: only(p),
      ...(isChances(market) ? { market: only(market) } : {}), ...(isChances(model) ? { model: only(model) } : {}),
      ...(outcome && ['home', 'draw', 'away', 'none'].includes(outcome) ? { outcome, ...(typeof score === 'string' && score.length <= 20 ? { score } : {}) } : {}),
    })).slice(-MAX_CALLS)
}

/**
 * The list with this call added, or put in place of any on the same game. Unchanged once the match has started.
 * @param {Call[]} list @param {Call} call @param {number} [now]
 */
export function withCall(list, call, now = Date.now()) {
  if (!(Date.parse(call.kickoffUtc) > now)) return list
  return [...list.filter((c) => !sameGame(c, call)), call].slice(-MAX_CALLS)
}

/**
 * The list with `more` beside it, oldest first. A game in both keeps the call in `list`.
 * @param {Call[]} list @param {Call[]} more
 */
export function mergeCalls(list, more) {
  // Names that are one team share a word, so only calls sharing one, close in time, are compared in full: 500
  // against 500 took up to 4 seconds, which held up everybody else on the server (iteration 212).
  /** @type {Set<string>} */
  const keys = new Set()
  /** @type {Map<string, Array<{ c: Call, at: number }>>} by sport and word */
  const byWord = new Map()
  const words = (/** @type {string[]} */ ...names) => new Set(names.flatMap((n) => teamKey(n).split(' ')))
  const note = (/** @type {Call} */ c) => {
    keys.add(callKey(c))
    for (const w of words(c.home, c.away)) {
      const at = Date.parse(c.kickoffUtc)
      const k = `${c.sport}|${w}`
      const held = byWord.get(k)
      if (held) held.push({ c, at })
      else byWord.set(k, [{ c, at }])
    }
  }
  const has = (/** @type {Call} */ c) => {
    if (keys.has(callKey(c))) return true
    const at = Date.parse(c.kickoffUtc)
    const near = new Set([...words(c.home)].flatMap((w) => (byWord.get(`${c.sport}|${w}`) ?? []).filter((x) => Math.abs(x.at - at) <= DAY).map((x) => x.c)))
    // Nobody calls that many games of one name in a day; a made-up list must not cost more.
    return [...near].slice(0, MAX_ALIKE).some((x) => sameGame(x, c))
  }
  list.forEach(note)
  /** @type {Call[]} */
  const added = []
  for (const c of more) if (!has(c)) { added.push(c); note(c) }
  return added.length ? [...list, ...added].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-MAX_CALLS) : list
}

/** The days to look up: matches played with no result yet, or only just settled. @param {Call[]} calls @param {string} today */
export const datesToCheck = (calls, today) => [...new Set(calls
  .filter((c) => c.date <= today && c.date >= addDays(today, c.outcome ? -RECHECK_DAYS : -RESULT_DAYS)).map((c) => c.date))]

/** @param {Call} call @param {CallMatch | null | undefined} match as the day's list has it now @returns {Call} */
function settleCall(call, match) {
  const m = asLegSaw(/** @type {import('./slip.mjs').SlipLeg} */ (/** @type {unknown} */ (call)), /** @type {import('./slip.mjs').SlipMatch} */ (match))
  const score = m?.result?.score
  if (!m?.result) return call
  const sc = /^(\d+)-(\d+)$/.exec(String(score ?? ''))
  const diff = sc ? Number(sc[1]) - Number(sc[2]) : NaN
  // Moved to a start before the call was made: it was not given in advance.
  const late = m.kickoffUtc && Date.parse(m.kickoffUtc) <= Date.parse(call.at)
  const outcome = late || Number.isNaN(diff) || (diff === 0 && call.p.draw == null) ? 'none' : diff > 0 ? 'home' : diff < 0 ? 'away' : 'draw'
  if (outcome === call.outcome && (score ?? undefined) === call.score) return call
  const { score: _old, ...rest } = call
  return { ...rest, outcome, ...(typeof score === 'string' ? { score } : {}) }
}

/**
 * The calls with the results the given days hold; the same list when nothing changed.
 * @param {Call[]} calls @param {Map<string, { sports: Array<{ key: string, matches: CallMatch[] }> }>} slates by date
 */
export function settleCalls(calls, slates) {
  const next = calls.map((c) => {
    const matches = slates.get(c.date)?.sports.find((s) => s.key === c.sport)?.matches
    return matches ? settleCall(c, matchById(/** @type {Array<CallMatch & { formerIds?: string[] }>} */ (matches), c.matchId)) : c
  })
  return next.some((c, i) => c !== calls[i]) ? next : calls
}

/** @param {Call} c @returns {c is Call & { outcome: CallOutcome }} */
export const isSettled = (c) => Boolean(c.outcome) && c.outcome !== 'none'
/** The one outcome given the most chance, or null when two share it. @param {CallChances} p */
export function favourite(p) {
  const keys = callKeys(p)
  const top = Math.max(...keys.map((k) => p[k] ?? 0))
  const at = keys.filter((k) => p[k] === top)
  return at.length === 1 ? at[0] : null
}
/** How far chances were from what happened (Brier score): 0 is perfect, 2 is certain and wrong. @param {CallChances} p @param {CallOutcome} outcome */
export const miss = (p, outcome) => { const keys = callKeys(p); return brier(keys.map((k) => (p[k] ?? 0) / 100), keys.indexOf(outcome)) }
const mean = (/** @type {number[]} */ v) => v.reduce((a, b) => a + b, 0) / v.length

/** Ranges of chance, in percent; both ends are in the range. */
const BANDS = [[0, 19], [20, 39], [40, 59], [60, 79], [80, 100]]

/** How the settled calls turned out. @param {Call[]} calls */
export function callReport(calls) {
  const settled = calls.filter(isSettled)
  const backed = settled.filter((c) => favourite(c.p))
  /** Against another forecaster, on the matches where it had chances too. @param {'market' | 'model'} who */
  const beside = (who) => {
    const both = settled.flatMap((c) => { const q = c[who]; return q && callKeys(q).length === callKeys(c.p).length ? [{ c, q }] : [] })
    return both.length ? { n: both.length, you: mean(both.map(({ c }) => miss(c.p, c.outcome))), them: mean(both.map(({ c, q }) => miss(q, c.outcome))) } : null
  }
  const given = settled.flatMap((c) => callKeys(c.p).map((k) => ({ p: c.p[k] ?? 0, hit: k === c.outcome })))
  return {
    n: settled.length,
    favourite: { n: backed.length, won: backed.filter((c) => favourite(c.p) === c.outcome).length },
    miss: settled.length ? mean(settled.map((c) => miss(c.p, c.outcome))) : null,
    // The same chance for every outcome: what knowing nothing scores on these matches.
    even: settled.length ? mean(settled.map((c) => 1 - 1 / callKeys(c.p).length)) : null,
    market: beside('market'),
    model: beside('model'),
    bands: BANDS.map(([lo, hi]) => {
      const inBand = given.filter((g) => g.p >= lo && g.p <= hi)
      return { lo, hi, n: inBand.length, won: inBand.filter((g) => g.hit).length, said: inBand.length ? mean(inBand.map((g) => g.p)) : null }
    }).filter((b) => b.n > 0),
  }
}
