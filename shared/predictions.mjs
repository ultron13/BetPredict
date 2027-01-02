// Pure prediction logic shared by the pipeline (Node), the API and the React app.
// One implementation of "which tip is the headline", "which outcome does a tip back",
// how a tip is graded and how provider consensus is formed — so the UI always shows
// exactly what settlement graded.

/** How each source id contributes. Never treat bookmaker prices as expert opinion. */
import { nEff as effectiveSources, independentSources, naiveBayes, confusionPosterior } from './aggregate.mjs'
import { sameTeam, teamKey, canonicalMarket, DROP, GENERIC } from './identity.mjs'
import { unpackLegs } from './legPack.mjs'
import { settleScore } from './models/score-matrix.mjs'

/**
 * The fields this module reads. Callers pass their own wider tip, match and slate objects.
 * @typedef {'home' | 'draw' | 'away'} Outcome
 * @typedef {{ source?: string, market?: string | null, pick?: unknown, side?: string, retired?: boolean, note?: string | null, confidence?: number | null, odds?: number | null, oddsKind?: string | null, modelVersion?: unknown, prob?: number | null, statedChance?: number | null,
 *   period?: string, overtimeMargin?: number }} Tip `period: 'regulation'`: decided in regulation time, without overtime or
 *   a shootout; `statedChance`: the chance (0–1) the source gave its own pick, kept for its record and never served; `overtimeMargin`: the most that overtime or a shootout adds to the winning margin (1 in ice hockey)
 * @typedef {{ home?: number, draw?: number, away?: number }} ResultProbs
 * @typedef {{ home?: string | null, away?: string | null, tips?: Tip[], probs?: ResultProbs | null, probsSource?: string | null, link?: string | null, league?: string | null, modelVersion?: unknown, modelInfo?: unknown, forecasts?: { model?: { probs?: number[] }, market?: import('./forecasts.mjs').FrozenForecast } | null }} PredMatch
 * @typedef {{ source: string, outcome: Outcome, tip: Tip }} Vote
 */

/** Outcome keys of a match-result probability vector. @type {Array<'home' | 'draw' | 'away'>} */
export const CONSENSUS_KEYS = ['home', 'draw', 'away']
/** Settled market-priced matches needed before the favourite's hit rate is used as the prior accuracy. */
export const MIN_FAVOURITE_MATCHES = 30
/** Pseudo-matches per outcome row when shrinking a source's record toward that prior. */
export const TRACK_RECORD_STRENGTH = 20

/** @type {Record<string, string>} */
export const SOURCE_KINDS = {
  model: 'model',          // BetPredict Model (unavailable until a fitted model exists)
  oddsapi: 'market',       // bookmaker consensus prices (The Odds API)
  bettingexpert: 'fixtures',
  sm: 'expert',
  sa: 'expert',
  sv: 'expert',
  sk: 'expert',
  fw: 'expert',
  ds: 'expert',
  jb: 'expert',
}
// The model's badge (iteration 89): it read "AI", though it is a statistical goals model, not the
// language model behind the assistant and the summaries. Slates stored before still say "AI",
// so the badge uses this rather than the stored text.
export const MODEL_SHORT = 'BP'

/** @param {string | undefined} id */
export const sourceKind = (id) => (id === undefined ? undefined : SOURCE_KINDS[id]) ?? 'expert'

const RESULT_MARKET = /result|moneyline|winner/i
/** @param {string | null} [market] */
export const isResultMarket = (market = '') => RESULT_MARKET.test(market ?? '')

/** @param {unknown} s */
export const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '')

// Iteration 86 (code review F2): what a final score cannot settle. A market or pick that names
// part of the game, or a count other than the score, was graded from the full-time score as if
// it were the match result or total goals ("Half Time Result: Draw" lost at 2-1, "Total
// Corners: Over 9.5" lost on 3 goals). Such tips are void, as a scoreline cannot say.
const PART_OF_GAME = /\b(?:half|halves|halftime|ht|h\/t|1st|2nd|3rd|4th|quarters?|periods?|innings?|interval|minutes?|mins?)\b/i
const OTHER_COUNT = /\b(?:corners?|cards?|bookings?|shots?|fouls?|offsides?|throw[- ]?ins?|free[- ]?kicks?|tackles?|saves?|aces?|double faults?|games|sets?|frames?|maps?|legs?|rounds?|wickets?|sixes|fours|tries)\b/i
const TOTALS_MARKET = /total|goals|points|over\/under/i
const BTTS_MARKET = /both (?:teams|sides)|\bbtts\b/i
// Iteration 170 (code review G1): a second condition ("Arsenal to win and both teams to score", "to
// win to nil", "by 2+ goals", "not to win", "Arsenal -1") was ignored, so the pick was graded on the
// rest of it. A line needs its decimal or "goals": "England Under 21 to win" is a plain result.
const EXTRA_CONDITION = /\b(?:over|under) \d+\.\d|\b(?:goals?|points|btts|both (?:teams|sides)|to nil|clean sheet|handicap|margin|scores?|qualify|advance|progress|go through|no bet|dnb)\b/i
const NOT_A_WIN = /\bnot (?:to )?(?:win|lose|be beaten|draw)\b|\b(?:won't|will not|to lose|unbeaten)\b|\bby (?:at least |exactly |more than |over )?(?:\d|one|two|three|four)|(?:^|[\s(])[+-]\d/i

// Iteration 215 (release audit 2027-01-02, F1): the markets below are read the way result picks are since iteration 200.
// A market and a pick count only when every word of them is known to add nothing, so an unknown condition is void:
// "Both teams to score twice", "Over 2.5 goals with Saka scoring", "Penalty shootout winner", "LeBron James points".
const PLAIN_RESULT = /^(?:(?:match|game|fight|bout|full[- ]time|ft|final|home|away|draw|1x2|3[- ]way|2[- ]way|three[- ]way|two[- ]way|moneyline|money line|ml|result|results|winner|outcome|odds|betting|prediction|tip|to win|the|or)(?:[\s/():,-]+|$))+$/i
const PLAIN_TOTALS = /^(?:(?:totals?|goals?|points?|runs?|over|under|ou|match|game|full[- ]time|ft|asian|alternative|number|of|and|in|the|line|scored|\d+(?:\.\d+)?)(?:[\s/():,-]+|$))+$/i
const PLAIN_TOTAL_PICK = /^(over|under)\s*(\d+(?:\.\d+)?)(?:\s+(?:total|goals?|points?|runs?|scored|in total|in the (?:match|game)))*(?:\s*\((?:incl?\.?|including) (?:overtime|ot)\))?$/i
const SCORING_TIME = '(?:\\s+in (?:regular|normal|ordinary|full) time)?'
const PLAIN_BTTS = new RegExp(`^(?:both (?:teams|sides) (?:to )?score|btts|gg/ng)${SCORING_TIME}(?: ?[-–:(]? ?yes ?/ ?no\\)?)?$`, 'i')
const PLAIN_YES_NO = new RegExp(`^(?:yes|no)(?:[\\s,:–-]+both (?:teams|sides) (?:to )?score)?${SCORING_TIME}$`, 'i')
const CORRECT_SCORE = /correct score/i

/** Text without the spaces and full stop around it. @param {unknown} s */
const trimmed = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().replace(/[.!?]$/, '').trim()
/** A market's name; the final score of a sport with overtime includes it, so that note adds nothing. @param {unknown} s */
const marketText = (s) => trimmed(s).replace(/\s*\((?:incl?\.?|including) (?:overtime|ot)\)$/i, '')

/**
 * A total that says a line and nothing more ("Over 2.5", "under 3 goals"), or null.
 * @param {unknown} pick @returns {{ side: 'Over' | 'Under', line: string } | null}
 */
export function plainTotal(pick) {
  const m = PLAIN_TOTAL_PICK.exec(trimmed(pick))
  return m ? { side: /^over$/i.test(m[1]) ? 'Over' : 'Under', line: m[2] } : null
}

/**
 * The score a pick names, home goals first, or null when it says anything else: "2-1", "Chelsea 2-1" and "2-1 to
 * Chelsea" (that side's goals first), "Arsenal 2-1 Chelsea", "Draw 1-1".
 * @param {unknown} pick @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {[number, number] | null}
 */
function scoreNamed(pick, home, away) {
  const m = /^(.*?)\s*\b(\d{1,3})\s*[-:–]\s*(\d{1,3})\b\s*(.*)$/.exec(trimmed(pick))
  if (!m) return null
  const before = m[1].replace(/[\s:,-]+$/, '')
  const after = m[4]
  const x = Number(m[2])
  const y = Number(m[3])
  if (!before && !after) return [x, y]
  if (/^(?:a )?draw$/i.test(`${before}${after}`)) return x === y ? [x, y] : null
  const wins = /\s+(?:to win|wins?)$/i
  const first = before ? pickedSide(before.replace(wins, ''), home, away) : pickedSide(after.replace(/^(?:to|for)\s+/i, '').replace(wins, ''), home, away)
  if (!first) return null
  if (before && after) {
    const second = pickedSide(after, home, away)
    if (!second || second === first) return null
  // "1-2 Chelsea": whose goals come first is not said.
  } else if (after && !/^(?:to|for)\s/i.test(after)) return null
  // "Chelsea to win 1-2" and "Chelsea 1-2" may mean either order; only with both sides named is it said.
  if (x < y && !(before && after)) return null
  if ((wins.test(before) || wins.test(after)) && x <= y) return null
  return first === 'home' ? [x, y] : [y, x]
}

/**
 * Whether a tip asks for more than its market's plain answer.
 * @param {Tip} tip @param {string | null | undefined} home @param {string | null | undefined} away
 */
function isCombined(tip, home, away) {
  const q = questionTip(tip, home, away)
  const market = marketText(q.market)
  const pick = trimmed(q.pick)
  const text = `${market} | ${pick}`
  if (isResultMarket(market)) return !PLAIN_RESULT.test(market) || EXTRA_CONDITION.test(text) || NOT_A_WIN.test(pick)
  if (canonicalMarket(market) === 'Double Chance') return EXTRA_CONDITION.test(text) || NOT_A_WIN.test(pick)
  if (CORRECT_SCORE.test(market)) return !/^correct score(?: (?:prediction|tip))?$/i.test(market) || !scoreNamed(pick, home, away)
  if (BTTS_MARKET.test(market)) return !PLAIN_BTTS.test(market) || !PLAIN_YES_NO.test(pick)
  if (TOTALS_MARKET.test(market) && !FIRST_GOAL.test(market.toLowerCase())) return !PLAIN_TOTALS.test(market) || !plainTotal(pick)
  return false
}

/**
 * Why the final score cannot settle a tip, or null when it can: 'part' (a half, quarter, period,
 * inning or minutes), 'count' (corners, cards, shots and other counts that are not the score),
 * 'combined' (more than one condition, or a qualified one: "to win to nil", "by 2+ goals"), or
 * 'team' (one team's total: "Arsenal total goals", "Arsenal Over 1.5", per-team scores are not
 * kept). Checked by gradeTip, settleTip and isGradable before anything else.
 * @param {Tip | null | undefined} tip @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {'part' | 'count' | 'combined' | 'team' | null}
 */
export function unsettleable(tip, home, away) {
  if (!tip) return null
  const market = String(tip.market ?? '')
  const pick = String(tip.pick ?? '')
  // A source's own code in brackets ("Other (HT)") is a label, not words of the market.
  const text = `${market.replace(/\([^)]*\)/g, ' ')} ${pick}`
  if (PART_OF_GAME.test(text)) return 'part'
  if (OTHER_COUNT.test(text)) return 'count'
  if (TOTALS_MARKET.test(market) && !/^\s*(?:over|under)\b/i.test(pick) || /team (?:goals|total)/i.test(market)) {
    // A total that names a team: in the market ("Arsenal total goals") or before the line in the
    // pick ("Arsenal Over 1.5"). "Total Goals: Over 2.5" names none.
    if (/team (?:goals|total)/i.test(market)) return 'team'
    const before = /^(.+?)\s+(?:over|under)\b/i.exec(pick)?.[1]
    if (before && mentionsSide(before, home, away)) return 'team'
  }
  if (TOTALS_MARKET.test(market)) {
    const named = market.replace(/\b(?:total|goals?|points?|over\/under|match|full[- ]time|game)\b/gi, ' ').trim()
    if (named && mentionsSide(named, home, away)) return 'team'
    // "Over 2.5 - Chelsea", "Over 2.5 Chelsea goals" (iteration 200).
    const after = /^\s*(?:over|under)\s+\d+(?:\.\d+)?\W+(.+)$/i.exec(pick)?.[1].replace(/\b(?:total|goals?|points?|runs?)\b/gi, ' ').trim()
    if (after && sameTeam(after, home) !== sameTeam(after, away)) return 'team'
  }
  return isCombined(tip, home, away) ? 'combined' : null
}

/**
 * Which outcome a result-market tip backs: 'home' | 'draw' | 'away' | null.
 * Null for a pick that says more than who wins, or that it is a draw: whatever the condition is, the
 * pick is not that outcome (iteration 200). Before, only the conditions listed below were refused.
 * @param {Tip} tip @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {Outcome | null}
 */
export function pickOutcome(tip, home, away) {
  if (!tip || !isResultMarket(tip.market) || !PLAIN_RESULT.test(marketText(tip.market))) return null
  if (PLAIN_DRAW.test(String(tip.pick ?? '').trim().replace(/[.!]$/, ''))) return 'draw'
  return pickedSide(tip.pick, home, away)
}

/**
 * The outcome a result pick names by the full team name (or "draw"); null for a tip that is
 * not a result pick, undefined when the pick names neither team in full.
 * @param {Tip | null | undefined} tip @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {Outcome | null | undefined}
 */
export function namedOutcome(tip, home, away) {
  if (!tip || !isResultMarket(tip.market)) return null
  const p = normName(tip.pick)
  if (/draw/.test(String(tip.pick).toLowerCase())) return 'draw'
  const h = normName(home)
  const a = normName(away)
  const hitH = h && p.includes(h)
  const hitA = a && p.includes(a)
  if (hitH && hitA) return h.length >= a.length ? 'home' : 'away'
  if (hitH) return 'home'
  if (hitA) return 'away'
  return undefined
}

/** What may follow a team in a pick that says only that it wins. */
const WINS = /\s+(?:to win|wins?|victory|ml|moneyline)$/i
const PLAIN_DRAW = /^(?:(?:the )?(?:match|game) to (?:end|finish) (?:in |as )?)?(?:(?:a|the) )?draw$/i
/** Small words inside club names ("Deportivo de La Coruña"), and short forms identity.mjs does not list. */
const NAME_WORDS = new Set('de del da do dos das di la le el al of the and van der den und e y i utd hnk'.split(' '))
/** Words that are a condition even when written as part of a name ("Arsenal (ET)", "Arsenal On Penalties"). */
const CONDITION_WORDS = new Set('et aet ot extra time overtime penalties penalty pens pk on in after before with without no not or to win wins draw only from by if any anytime first last scorer comeback clean sheet nil both score goal goals easily lead qualify half ht ft gg ng btts cs early late twice comfortably shootout shutout over under youth'.split(' '))
/** @param {unknown} s */
const nameWords = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[A-Za-z0-9]+/g) ?? []

/**
 * Whether the words a pick adds to a team's own name could belong to a club's name ("West Ham
 * United" for West Ham, "1. FC Köln", "Schalke 04") and not be a condition ("Arsenal without
 * conceding"). Only words known from club names, unless the pick says "to win" in full (`asName`): what stands before
 * that is a name ("Partizan Belgrade to win"), so capitals, small name words or a year do too, never in brackets
 * or after a comma. Without it, capitals alone let "Arsenal Avoid Defeat" count as a win (iteration 204).
 * @param {string} name @param {string} team @param {boolean} asName
 */
function onlyNameWords(name, team, asName) {
  const own = new Set(nameWords(team).map((w) => w.toLowerCase()))
  const extra = nameWords(name).filter((w) => !own.has(w.toLowerCase()))
  if (!asName) return extra.every((w) => [DROP, GENERIC, NAME_WORDS].some((words) => words.has(w.toLowerCase())) || /^(?:0\d|1[89]\d\d)$/.test(w))
  if (extra.length && /[,;:()[\]+]/.test(name)) return false
  return extra.every((w, i) => {
    const l = w.toLowerCase()
    if (CONDITION_WORDS.has(l)) return false
    if (/^\d+$/.test(w)) return w.length > 1 || (i === 0 && name.startsWith(`${w}.`))
    return NAME_WORDS.has(l) || /^[A-Z][A-Za-z]*$/.test(w)
  })
}

/** The side a text is the name of, and nothing more. @param {string} name @param {string} home @param {string} away @param {boolean} [asName] see `onlyNameWords` @returns {'home' | 'away' | null} */
function sideNamed(name, home, away, asName = false) {
  // The exact name first: "Al Ahli" and "Al Ahli Jeddah" are both the same team by the loose rule.
  const exact = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (const same of [(/** @type {string} */ t) => t.trim().toLowerCase() === name.toLowerCase(), (/** @type {string} */ t) => exact(t) !== '' && exact(t) === exact(name)]) {
    if (same(home) !== same(away)) return same(home) ? 'home' : 'away'
  }
  const k = teamKey(name)
  const kh = teamKey(home)
  const ka = teamKey(away)
  if (k && kh !== ka) {
    if (k === kh) return 'home'
    if (k === ka) return 'away'
  }
  const h = sameTeam(name, home)
  const a = sameTeam(name, away)
  if (h === a) return null
  return onlyNameWords(name, h ? home : away, asName) ? (h ? 'home' : 'away') : null
}

/** Whether a text speaks of one of the sides, whatever else it says. @param {string} text @param {string | null | undefined} home @param {string | null | undefined} away */
const mentionsSide = (text, home, away) => sameTeam(text, home) || sameTeam(text, away)

/**
 * The side a pick backs to win, when it says that and nothing more: "X to win", "X win", "X", "X
 * to beat Y", the team under any name `sameTeam` knows ("QPR" for Queens Park Rangers). Null for a
 * pick that could be either side (PSG v Paris FC by the loose rule) or that says anything else
 * (iteration 200, release audit F1: "Arsenal to win without conceding" was graded as a win).
 * @param {unknown} pick @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {'home' | 'away' | null}
 */
function pickedSide(pick, home, away) {
  // The final score of a sport with overtime includes it.
  const text = String(pick ?? '').trim().replace(/[.!]$/, '').replace(/\s*\((?:incl?\.?|including) (?:overtime|ot)\)$/i, '').trim()
  if (!text || !home || !away) return null
  const beat = /^(.+?)\s+to beat\s+(.+)$/i.exec(text)
  if (beat) {
    const side = sideNamed(beat[1], home, away, true)
    const other = sideNamed(beat[2], home, away, true)
    return side && other && side !== other ? side : null
  }
  const name = text.replace(WINS, '')
  return name ? sideNamed(name, home, away, /\s+to win$/i.test(text)) : null
}

/**
 * Headline tip = what a match card leads with and what settlement grades.
 * Order: real sources before the model; result markets before side markets;
 * then the order the source published them in. Confidence only breaks ties
 * between model tips (the only tips whose confidence is calculated).
 * @template {Tip} T
 * @param {T[]} [tips]
 * @returns {T | undefined}
 */
export function pickHeadline(tips = []) {
  tips = tips.filter((t) => !t.retired)
  if (!tips.length) return undefined
  return tips
    .map((t, i) => ({ t, i }))
    .sort((x, y) => {
      const mx = x.t.source === 'model' ? 1 : 0
      const my = y.t.source === 'model' ? 1 : 0
      if (mx !== my) return mx - my
      const rx = isResultMarket(x.t.market) ? 0 : 1
      const ry = isResultMarket(y.t.market) ? 0 : 1
      if (rx !== ry) return rx - ry
      if (mx === 1) {
        const c = (y.t.confidence ?? 0) - (x.t.confidence ?? 0)
        if (c) return c
      }
      return x.i - y.i
    })[0].t
}

/**
 * A yes/no question tip in the app's markets (2026-12-13: Sportskeeda's "Over 2.5 goals: Yes",
 * "Game to feature more than 2.5 goals: Yes" and "Both sides to score: Yes" were graded void,
 * as the goals rule looks for a line in the pick and "both sides" was not "both teams"):
 * over/more than N goals → Total Goals Over N (No: Under N), under/fewer than N goals → Under N
 * (No: Over N) ("Game feature fewer than 2.5 goals", without "to", live 2026-12-14), both teams/sides to score → Both Teams To Score Yes/No. "<team> to score" and
 * "<team> to keep a clean sheet" become Team To Score / Clean Sheet with the side named, when
 * `home`/`away` are given and the pick names exactly one of them. Any other tip is unchanged.
 * @template {Tip | null | undefined} T
 * @param {T} tip @param {string | null | undefined} [home] @param {string | null | undefined} [away]
 * @returns {T}
 */
export function questionTip(tip, home, away) {
  if (!tip) return tip
  /** @param {Tip} t */
  const as = (t) => /** @type {T} */ (/** @type {unknown} */ (t))
  const m = String(tip.market ?? '').replace(/\s+/g, ' ').trim()
  const p = String(tip.pick ?? '').trim().toLowerCase().replace(/[.!]$/, '')
  const yes = p === 'yes' ? true : p === 'no' ? false : null
  if (yes == null) return tip
  const goals = /^(?:(?:the )?(?:game|match) (?:to )?(?:feature|have|see) )?(over|more than|under|fewer than|less than) (\d+(?:\.\d+)?) (?:total )?goals$/i.exec(m)
  if (goals) {
    const over = /^(over|more than)$/i.test(goals[1]) === yes
    return as({ ...tip, market: 'Total Goals', pick: `${over ? 'Over' : 'Under'} ${goals[2]}` })
  }
  if (/^both (?:teams|sides) to score$/i.test(m)) return as({ ...tip, market: 'Both Teams To Score', pick: yes ? 'Yes' : 'No' })
  // "<team> to score" / "<team> to keep a clean sheet" (2026-12-13: "Brest to keep a clean
  // sheet: Yes" was graded void), when the team is one of the two sides.
  const team = /^(.+?) to (score|keep a clean sheet)$/i.exec(m)
  const side = team ? pickedSide(team[1], home, away) : null
  if (team && side) return as({ ...tip, market: /^score$/i.test(team[2]) ? 'Team To Score' : 'Clean Sheet', side, pick: yes ? 'Yes' : 'No' })
  return tip
}

const MARKET_GROUPS = new Set(['Match Result', 'Both Teams To Score', 'Total Goals', 'Correct Score', 'Double Chance', 'Draw No Bet', 'Moneyline', 'Total Points', 'Total Runs', 'First Goal', 'Team To Score', 'Clean Sheet', 'Asian Handicap', 'European Handicap'])

/**
 * The market a tip is counted under in statistics (2026-12-13: the by-market table had 17 rows,
 * "Over 2.5 goals", "Both sides to score" and one per "<team> to score" among them): the app's
 * market for the tip as `questionTip` reads it, "Team To Score" / "Clean Sheet" for a team that
 * is not one of the two sides, "Corners" / "Cards", else "Other".
 * @param {Tip | null | undefined} tip @param {string | null | undefined} home @param {string | null | undefined} away
 */
export function marketGroup(tip, home, away) {
  const c = canonicalMarket(questionTip(tip, home, away)?.market)
  if (MARKET_GROUPS.has(c)) return c
  const k = c.toLowerCase()
  if (/\bto score$/.test(k)) return 'Team To Score'
  if (/clean sheet/.test(k)) return 'Clean Sheet'
  if (/corner/.test(k)) return 'Corners'
  if (/\bcards?\b|booking/.test(k)) return 'Cards'
  return 'Other'
}

const FIRST_GOAL = /^(first to score|first goal|team to score first|first team to score|first goalscorer team)$/

/**
 * A tip's grade in the settlement ledger. Quarter lines (Asian handicap "-0.75", totals
 * "Over 4.75") stake half on each neighbouring line, so they can half win or half lose.
 * @typedef {'won' | 'lost' | 'void' | 'half-won' | 'half-lost'} TipGrade
 */
/** @type {ReadonlySet<unknown>} */
export const TIP_GRADES = new Set(['won', 'lost', 'void', 'half-won', 'half-lost'])

/** Handicaps reach ±35.5 in basketball and handball; anything wider is a misread. */
const MAX_HANDICAP = 100

/**
 * A handicap pick "<team> <line>" ("Inter -1.75", "Kansas City Chiefs +3.5") or split
 * notation "Inter -1.5, -2" (= -1.75), the line a multiple of 0.25: the side and its line.
 * @param {unknown} pick @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {{ side: 'home' | 'away', line: number } | null}
 */
function handicapPick(pick, home, away) {
  const m = /^(.*?)\s+\(?([+-]?\d+(?:\.\d+)?)\)?(?:\s*,\s*([+-]?\d+(?:\.\d+)?))?$/.exec(String(pick ?? '').trim())
  if (!m) return null
  let line = Number(m[2])
  if (m[3] != null) {
    const b = Number(m[3])
    if (Math.abs(Math.abs(line - b) - 0.5) > 1e-9) return null
    line = (line + b) / 2
  }
  const side = pickedSide(m[1], home, away)
  if (!side || !Number.isFinite(line) || !Number.isInteger(line * 4) || Math.abs(line) > MAX_HANDICAP) return null
  return { side, line }
}

/** @param {{ win: number, push: number, lose: number }} s @returns {TipGrade} */
function fractionGrade(s) {
  if (s.win === 1) return 'won'
  if (s.lose === 1) return 'lost'
  if (s.push === 1) return 'void'
  return s.win > 0 ? 'half-won' : 'half-lost'
}

/**
 * The two outcomes of a double-chance pick ("1X", "Arsenal or Draw", "Arsenal/Chelsea"), as
 * the score-matrix pick, or null.
 * @param {unknown} pick @param {string | null | undefined} home @param {string | null | undefined} away
 */
function doubleChance(pick, home, away) {
  const p = String(pick ?? '').trim()
  const code = p.toUpperCase().replace(/\s+/g, '')
  if (code === '1X' || code === 'X1') return '1X'
  if (code === 'X2' || code === '2X') return 'X2'
  if (code === '12' || code === '21') return '12'
  const outs = new Set(p.split(/\s+or\s+|\s*\/\s*/i).map((part) => (/^(draw|x)$/i.test(part.trim()) ? 'draw' : pickedSide(part, home, away))))
  if (outs.size !== 2 || outs.has(null)) return null
  return !outs.has('away') ? '1X' : !outs.has('home') ? 'X2' : '12'
}

/**
 * Grade a regulation-time tip against a final score that may include overtime (bettingexpert's
 * "in ordinary time" totals and ice-hockey results): only where the final score settles it
 * either way, else 'void'. Overtime only adds goals or points, so a total under the line at the
 * end was under it after regulation, and an over that lost at the end lost then too. A result
 * stands when the final margin is wider than overtime can make it (`overtimeMargin`); without
 * one (basketball's overtime ends by any margin) a result is not known.
 * @template {string} G
 * @param {Tip} tip @param {number} hg @param {number} ag
 * @param {(t: Tip) => G} grade the grade of the same tip as a full-event one
 * @returns {G | 'void'}
 */
function regulationGrade(tip, hg, ag, grade) {
  const { period: _period, overtimeMargin, ...full } = tip
  const g = grade(full)
  const m = canonicalMarket(tip.market).toLowerCase()
  const p = String(tip.pick ?? '').toLowerCase()
  if (/total|goals|points|runs|over\/under/.test(m) && /\b(over|under)\b/.test(p)) {
    if (/\bunder\b/.test(p)) return g === 'won' ? g : 'void'
    return g === 'lost' ? g : 'void'
  }
  if (isResultMarket(m) && typeof overtimeMargin === 'number' && Math.abs(hg - ag) > overtimeMargin) return g
  return 'void'
}

/**
 * Grade one tip for the settlement ledger: `settleTip`'s grade, and also the markets a
 * scoreline settles that it leaves void: Asian handicap (any sport's line, quarter lines in
 * halves; a push is void), European handicap (three-way: a draw after the handicap loses), draw
 * no bet (a draw is void), double chance, and quarter-line totals.
 * @param {Tip | null | undefined} tip
 * @param {number | null | undefined} hg @param {number | null | undefined} ag
 * @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {TipGrade}
 */
export function gradeTip(tip, hg, ag, home, away) {
  if (hg == null || ag == null || !tip) return 'void'
  if (unsettleable(tip, home, away)) return 'void'
  if (tip.period === 'regulation') return regulationGrade(tip, hg, ag, (t) => gradeTip(t, hg, ag, home, away))
  const m = canonicalMarket(tip.market).toLowerCase()
  /** @param {import('./models/score-matrix.mjs').MarketSpec} spec @returns {TipGrade} */
  const at = (spec) => { try { return fractionGrade(settleScore(spec, hg, ag)) } catch { return 'void' } }
  if (m === 'asian handicap') {
    const h = handicapPick(tip.pick, home, away)
    return h ? at({ market: 'ah', pick: h.side, line: h.line }) : 'void'
  }
  if (m === 'european handicap') {
    const h = handicapPick(tip.pick, home, away)
    if (!h || !Number.isInteger(h.line)) return 'void'
    return (h.side === 'home' ? hg - ag : ag - hg) + h.line > 0 ? 'won' : 'lost'
  }
  if (m === 'draw no bet') {
    const side = pickedSide(String(tip.pick ?? '').replace(/\s+draw no bet$/i, ''), home, away)
    return side ? at({ market: 'dnb', pick: side }) : 'void'
  }
  if (m === 'double chance') {
    const dc = doubleChance(tip.pick, home, away)
    return dc ? at({ market: 'dc', pick: dc }) : 'void'
  }
  if (/total|goals|points|over\/under/.test(m) && !/team goals/.test(m)) {
    const p = String(tip.pick ?? '').toLowerCase()
    const line = Number(/(\d+(?:\.\d+)?)/.exec(p)?.[1])
    const side = /\bover\b/.test(p) ? 'over' : /\bunder\b/.test(p) ? 'under' : null
    if (side && Number.isInteger(line * 4) && !Number.isInteger(line * 2)) return at({ market: 'totals', pick: side, line })
  }
  return settleTip(tip, hg, ag, home, away)
}

/**
 * Grade one tip against a final score: 'won' | 'lost' | 'void'.
 * 'void' = a market a scoreline cannot settle (handicaps, scorers, unnamed lines).
 * @param {Tip | null | undefined} input
 * @param {number | null | undefined} hg @param {number | null | undefined} ag
 * @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {'won' | 'lost' | 'void'}
 */
export function settleTip(input, hg, ag, home, away) {
  if (hg == null || ag == null || !input) return 'void'
  if (unsettleable(input, home, away)) return 'void'
  if (input.period === 'regulation') return regulationGrade(input, hg, ag, (t) => settleTip(t, hg, ag, home, away))
  const tip = questionTip(input, home, away)
  if ((tip.market === 'Team To Score' || tip.market === 'Clean Sheet') && (tip.side === 'home' || tip.side === 'away')) {
    const yes = String(tip.pick).toLowerCase() === 'yes'
    const happened = tip.market === 'Team To Score' ? (tip.side === 'home' ? hg : ag) > 0 : (tip.side === 'home' ? ag : hg) === 0
    return yes === happened ? 'won' : 'lost'
  }
  // A player "to score (or assist) for <team>" (2026-12-13: "Louis Mafouta to score for Le
  // Mans: Yes" in a 2-0 home win): settled only when that team scored nothing, as nobody
  // scored or assisted for it; otherwise who scored is not known.
  const player = /^.+? to (?:score|assist|score or assist) for (.+)$/i.exec(String(tip.market || '').trim())
  if (player) {
    // "Saka not to score for Arsenal: Yes" asks the opposite (iteration 215).
    if (/\b(?:not|never|nor|fails?)\b/i.test(player[0])) return 'void'
    const yes = /^yes$/i.test(String(tip.pick).trim())
    const no = /^no$/i.test(String(tip.pick).trim())
    const side = pickedSide(player[1], home, away)
    if (!side || (!yes && !no) || (side === 'home' ? hg : ag) > 0) return 'void'
    return yes ? 'lost' : 'won'
  }
  // First to score (2026-12-13: "First to score: Sporting CP" was graded void): the score
  // settles it when at most one side scored; with both on the sheet the order is not known.
  if (FIRST_GOAL.test(String(tip.market || '').toLowerCase().trim())) {
    const none = /^(no goal|no goals|none|neither)$/i.test(String(tip.pick ?? '').trim())
    if (hg + ag === 0) return none ? 'won' : pickedSide(tip.pick, home, away) ? 'lost' : 'void'
    if (none) return 'lost'
    const picked = pickedSide(tip.pick, home, away)
    if (!picked) return 'void'
    if (hg > 0 && ag > 0) return 'void'
    return (hg > 0 ? 'home' : 'away') === picked ? 'won' : 'lost'
  }
  const m = String(tip.market || '').toLowerCase()
  const p = String(tip.pick || '').toLowerCase()
  const total = hg + ag

  if (m === 'double chance') {
    const dc = doubleChance(tip.pick, home, away)
    return !dc ? 'void' : dc.includes(hg > ag ? '1' : ag > hg ? '2' : 'X') ? 'won' : 'lost'
  }
  if (isResultMarket(m)) {
    // "Arsenal to win or draw", "Draw or Arsenal": a double chance written as a result pick
    // (iteration 86; the word "draw" made it a draw pick, lost on an Arsenal win).
    const plain = pickOutcome(tip, home, away) // first: "Bodo/Glimt to win" is one team
    if (!plain && /\bor\b|\//.test(p)) {
      const dc = doubleChance(String(tip.pick ?? '').replace(/\s+to win\b/i, ''), home, away)
      if (!dc) return 'void'
      const actual = hg > ag ? '1' : ag > hg ? '2' : 'X'
      return dc.includes(actual) ? 'won' : 'lost'
    }
    const o = plain
    if (!o) return 'void'
    const actual = hg > ag ? 'home' : ag > hg ? 'away' : 'draw'
    return o === actual ? 'won' : 'lost'
  }
  if (/correct score/.test(m)) {
    const score = scoreNamed(tip.pick, home, away)
    if (!score) return 'void'
    return score[0] === hg && score[1] === ag ? 'won' : 'lost'
  }
  if (/both teams/.test(m)) {
    const yes = hg > 0 && ag > 0
    if (/\byes\b/.test(p)) return yes ? 'won' : 'lost'
    if (/\bno\b/.test(p)) return !yes ? 'won' : 'lost'
    return 'void'
  }
  if (/total|goals|points|over\/under/.test(m)) {
    // Team-specific lines ("Hungary Over 2.5") need per-team scores we may not have.
    if (/team goals/.test(m)) return 'void'
    const mm = p.match(/(\d+(?:\.\d+)?)/)
    if (!mm) return 'void'
    const line = +mm[1]
    if (p.includes('over')) return total > line ? 'won' : total === line ? 'void' : 'lost'
    if (p.includes('under')) return total < line ? 'won' : total === line ? 'void' : 'lost'
    return 'void'
  }
  return 'void'
}

// ---------------------------------------------------------------------------
// Provenance normalisation
// ---------------------------------------------------------------------------
// Slates written before schema v2 carried placeholder odds/confidence for scraped
// tips (the pipeline filled in constants such as 1.72 / 7.5 / 1.83). Those numbers
// were never published by the source, so we drop them instead of showing them.

/** Odds provenance for a legacy tip that has no `oddsKind`. */
/** @param {Tip} tip */
function legacyOddsKind(tip) {
  if (tip.source === 'model') return 'model-fair'
  if (tip.source === 'oddsapi') return 'bookmaker'
  if (tip.source === 'sk' && /moneyline/i.test(tip.market ?? '')) return 'quoted'
  if (['fw', 'ds', 'jb'].includes(tip.source ?? '')) return 'quoted'
  return null
}

/**
 * A slate without the chances sources stated for their picks. They are read to check them (the
 * source's record shows totals), not to republish them match by match.
 * @template {{ sports?: Array<{ matches?: Array<{ tips?: Tip[], tipHistory?: Tip[] }> }> }} S
 * @param {S} slate @returns {S}
 */
export function withoutStatedChances(slate) {
  const drop = (/** @type {Tip[]} */ tips) => tips.map((t) => {
    if (t.statedChance === undefined) return t
    const { statedChance: _, ...rest } = t
    return rest
  })
  return {
    ...slate,
    sports: slate.sports?.map((s) => ({
      ...s,
      matches: s.matches?.map((m) => ({ ...m, ...(m.tips ? { tips: drop(m.tips) } : {}), ...(m.tipHistory ? { tipHistory: drop(m.tipHistory) } : {}) })),
    })),
  }
}

/**
 * A tip with its provenance made explicit: placeholder odds and confidence dropped.
 * @template {Tip} T
 * @param {T} tip
 */
export function normalizeTip(tip) {
  const oddsKind = 'oddsKind' in tip ? tip.oddsKind : legacyOddsKind(tip)
  const odds = oddsKind && typeof tip.odds === 'number' && Number.isFinite(tip.odds) ? tip.odds : null
  const confidence = tip.source === 'model' && typeof tip.confidence === 'number' && Number.isFinite(tip.confidence) ? tip.confidence : null
  return { ...tip, kind: sourceKind(tip.source), odds, oddsKind: odds == null ? null : oddsKind, confidence }
}

/**
 * Legacy repair: a scraped scoreline used the source's home/away order even when the
 * fixture listed the teams the other way round. If the same source's Match Result
 * contradicts its Correct Score orientation, flip the scoreline.
 * @template {Tip} T
 * @param {T[]} tips @param {string | null | undefined} home @param {string | null | undefined} away
 * @returns {T[]}
 */
function repairScoreOrientation(tips, home, away) {
  /** @type {Record<string, Outcome | null>} */
  const resultBySource = {}
  for (const t of tips) {
    const src = String(t.source)
    if (isResultMarket(t.market) && !(src in resultBySource)) resultBySource[src] = pickOutcome(t, home, away)
  }
  return tips.map((t) => {
    if (!/correct score/i.test(t.market ?? '')) return t
    const mm = String(t.pick).match(/^(\d+)-(\d+)$/)
    const o = resultBySource[String(t.source)]
    if (!mm || !o || o === 'draw') return t
    const [a, b] = [+mm[1], +mm[2]]
    const scoreSays = a > b ? 'home' : b > a ? 'away' : 'draw'
    return scoreSays !== 'draw' && scoreSays !== o ? { ...t, pick: `${b}-${a}` } : t
  })
}

/**
 * Where `match.probs` came from: bookmaker market prices or the model.
 * @param {PredMatch} match
 * @returns {string | null}
 */
export function probsSourceOf(match) {
  if (match.probsSource) return match.probsSource
  if (!match.probs) return null
  if (match.tips?.some((t) => t.source === 'oddsapi')) return 'market'
  const independent = match.link && !String(match.link).includes('bettingexpert')
  if (independent && match.tips?.some((t) => t.source === 'sk' && /moneyline/i.test(t.market ?? ''))) return 'market'
  return 'model'
}

// ---------------------------------------------------------------------------
// Retired placeholder model (backlog A3)
// ---------------------------------------------------------------------------
// Until A3 the "BetPredict Model" drew its probabilities, prices and confidence from a
// hash of the fixture and date. Slates stored before then still hold those numbers. A
// model tip without `modelVersion` (which a fitted model will carry) is such a tip: it
// is kept, so per-tip grades stay aligned by index, but marked `retired`, stripped of
// its numbers, and never used as a headline, consensus vote, selection or new grade.
// Seeded match probabilities are hidden the same way.

/** @param {Tip} t */
export const isRetiredModelTip = (t) => t.source === 'model' && !t.modelVersion

/** @template {Tip} T @param {T} t @returns {T} */
function retireTip(t) {
  return isRetiredModelTip(t) ? { ...t, retired: true, prob: null, odds: null, oddsKind: null, confidence: null } : t
}

/**
 * A stored match normalised on read: tip provenance, retired placeholder tips, probability source.
 * @template {PredMatch} M
 * @param {M} match
 */
export function normalizeMatch(match) {
  const tips = repairScoreOrientation((match.tips || []).map((t) => retireTip(normalizeTip(t))), match.home, match.away)
  const league = match.league && match.league !== 'Live fixture' ? match.league : null
  const src = probsSourceOf(match)
  if (src === 'model' && !match.modelVersion) return { ...match, league, tips, probs: null, probsSource: 'unavailable' }
  return { ...match, league, tips, probsSource: src }
}

/**
 * Old slates hold one BetPredict accumulator per size without a ticket number: read each
 * as ticket 1 of 1. Entries that already carry a ticket are returned unchanged.
 * @template {{ ticket?: unknown, status?: unknown }} A
 * @param {A[] | null | undefined} accas
 * @returns {Array<A & { ticket?: unknown, ticketsBuilt?: number }> | null | undefined}
 */
export function normalizeAccumulators(accas) {
  if (!Array.isArray(accas)) return accas
  return accas.map((a) => (a.ticket ? a : { ...a, ticket: 1, ...(a.status === 'built' ? { ticketsBuilt: 1 } : {}) }))
}

/**
 * Normalise a slate on read. `legacyModel` is true when the slate holds tips of the
 * retired placeholder; its accumulators built before tickets existed are flagged `legacy`
 * (their chances and fair odds came from the seeded numbers). Generic over the caller's slate type.
 * @template S
 * @param {S} packed
 * @returns {S}
 */
export function normalizeSlate(packed) {
  if (!packed) return packed
  const slate = /** @type {{ sports?: Array<{ matches: PredMatch[] }>, accumulators?: Array<{ ticket?: unknown, status?: unknown }> }} */ (unpackLegs(packed))
  const legacyModel = (slate.sports || []).some((s) => (s.matches || []).some((m) => (m.tips || []).some(isRetiredModelTip)))
  /** @type {Record<string, unknown>} */
  const out = { ...slate, legacyModel, sports: (slate.sports || []).map((s) => ({ ...s, matches: s.matches.map(normalizeMatch) })) }
  const stored = slate.accumulators
  if (Array.isArray(stored)) {
    // Only accumulators from before tickets existed (no `ticket` on the stored entry) can have
    // been built from the placeholder's numbers; tickets are always built from the
    // normalised slate, so a rebuilt slate that still holds old tips does not taint them.
    out.accumulators = (normalizeAccumulators(stored) ?? []).map((a, i) => {
      const was = stored[i]
      return legacyModel && was.status === 'built' && was.ticket == null ? { ...a, legacy: true } : a
    })
  }
  return /** @type {S} */ (/** @type {unknown} */ (out))
}

// ---------------------------------------------------------------------------
// Consensus
// ---------------------------------------------------------------------------

/**
 * Compare providers on the match-result market. One vote per provider (its first
 * result tip); tips we can't map to an outcome are ignored, never guessed.
 * Expert consensus excludes the bookmaker market and the model, which are reported
 * alongside it as separate signals.
 */
/**
 * The expert verdict on a match's result. Counts are the raw votes; `rho` (the measured
 * dependence of the expert sources, stats.dependence.rho) adds `nEff` and
 * `independentSources` ("≈ 1.5 independent"); without it both are null, never guessed.
 * @param {PredMatch} match
 * @param {{ rho?: number | null }} [opts]
 */
export function buildConsensus(match, { rho = null } = {}) {
  /** @type {Map<string, Vote>} */
  const votes = new Map()
  const conflicted = new Set()
  for (const t of match.tips || []) {
    if (t.retired) continue
    const o = pickOutcome(t, match.home, match.away)
    if (!o) continue
    const src = String(t.source)
    const had = votes.get(src)
    if (!had) votes.set(src, { source: src, outcome: o, tip: t })
    else if (had.outcome !== o) conflicted.add(src)
  }
  const experts = [...votes.values()].filter((v) => sourceKind(v.source) === 'expert')
  /** @type {Record<Outcome, number>} */
  const counts = { home: 0, draw: 0, away: 0 }
  for (const v of experts) counts[v.outcome]++
  const n = experts.length
  const max = Math.max(counts.home, counts.draw, counts.away)
  const leaders = /** @type {Outcome[]} */ (Object.keys(counts)).filter((k) => counts[k] === max && max > 0)
  const outcome = leaders.length === 1 ? leaders[0] : null

  let status = 'none'
  if (n === 1) status = 'single'
  else if (n > 1) status = !outcome ? 'split' : max === n ? 'unanimous' : 'majority'

  const marketVote = votes.get('oddsapi')?.outcome ?? null
  /** @type {Outcome | null} */
  let market = marketVote
  if (!market && probsSourceOf(match) === 'market' && match.probs) {
    const p = match.probs
    const [h, d, a] = [p.home ?? NaN, p.draw || 0, p.away ?? NaN]
    market = h >= a && h >= d ? 'home' : a >= d ? 'away' : 'draw'
  }
  // The model's side: a model tip, else the published football model's forecast (M-12/M-13),
  // which gives probabilities but no tips. Only a match carrying `modelInfo` has a real one.
  /** @type {Outcome | null} */
  let model = votes.get('model')?.outcome ?? null
  const mf = match.modelInfo && match.forecasts?.model?.probs
  if (!model && Array.isArray(mf) && mf.length >= 2) {
    /** @type {Outcome[]} */
    const keys = mf.length === 3 ? ['home', 'draw', 'away'] : ['home', 'away']
    model = keys[mf.indexOf(Math.max(...mf))]
  }
  const reference = outcome ?? market

  return {
    experts,
    counts,
    n,
    outcome,
    status,
    agreement: n ? max / n : null,
    market,
    model,
    conflicted: [...conflicted],
    modelDisagrees: Boolean(model && reference && model !== reference),
    marketDisagrees: Boolean(market && outcome && market !== outcome),
    rho,
    nEff: n && rho != null ? effectiveSources(n, rho) : null,
    independentSources: independentSources(n, rho),
  }
}

export const OUTCOME_LABEL = { home: 'Home', draw: 'Draw', away: 'Away' }

/**
 * The expert consensus as a probability (A10 slice 2). Starts from the de-margined market,
 * updates it with each expert's match-result pick (naive Bayes) using that source's settled
 * confusion matrix shrunk toward a symmetric prior whose accuracy is the market favourite's
 * hit rate, and tempers the update by n_eff / n. Without a measured ρ the sources are assumed
 * fully dependent (n_eff = 1): the cautious choice, stated in the result. Null (never a guess)
 * without a market price, an expert pick, or ≥ MIN_FAVOURITE_MATCHES settled priced matches.
 * `model` is stats.consensusModel; `rho` is stats.dependence.rho.
 * @param {PredMatch} match
 * @param {{ n: number, experts: Vote[] } | null | undefined} consensus
 * @param {{ favourite?: { n: number, rate: number | null } | null, confusion?: Record<string, Record<string, Record<string, number>> | undefined> } | null | undefined} model
 * @param {number | null} [rho]
 */
export function consensusProbability(match, consensus, model, rho = null) {
  const fav = model?.favourite
  const probs = match.probs
  if (!model || !consensus?.n || probsSourceOf(match) !== 'market' || !probs) return null
  // No settled favourite yet (rate null) is no measured accuracy: no estimate, as for 0 or 1.
  const rate = fav?.rate
  if (!fav || fav.n < MIN_FAVOURITE_MATCHES || rate == null || !(rate > 0 && rate < 1)) return null
  const keys = CONSENSUS_KEYS.filter((k) => Number.isFinite(probs[/** @type {Outcome} */ (k)]))
  if (keys.length < 2 || consensus.experts.some((e) => !keys.includes(e.outcome))) return null
  /** @type {Record<string, number>} */
  const prior = Object.fromEntries(keys.map((k) => [k, /** @type {number} */ (probs[/** @type {Outcome} */ (k)])]))
  const picks = consensus.experts.map((e) => ({ outcome: e.outcome, confusion: confusionPosterior(model.confusion?.[e.source], { priorAccuracy: rate, strength: TRACK_RECORD_STRENGTH, keys }) }))
  const n = picks.length
  const eff = rho == null ? 1 : effectiveSources(n, rho)
  return {
    prob: naiveBayes(prior, picks, { temper: eff / n }),
    prior, n, nEff: eff, assumedDependent: rho == null,
    favouriteRate: rate, favouriteN: fav.n,
    settledPicks: Object.fromEntries(consensus.experts.map((e) => [e.source, Object.values(model.confusion?.[e.source] ?? {}).reduce((s, row) => s + Object.values(row).reduce((a, b) => a + b, 0), 0)])),
  }
}
