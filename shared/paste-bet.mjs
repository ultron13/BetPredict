/**
 * Reading the text of a bet already placed (iteration 218): "Home v Away" lines are looked up among the days'
 * matches, and the market, pick and price beside each are read by fixed rules. What is not understood for certain
 * is left for the person to choose, with the reason; nothing is guessed. Runs in the browser: the text is never sent.
 */
import { sameTeam, teamKey } from './identity.mjs'
import { normName, pickHeadline } from './predictions.mjs'
import { dedupeByOutcome, matchFitsName, ownSelection, selectionOptions } from './selections.mjs'
import { CURRENCIES, MAX_LEGS, isValidOdds, isValidStake, isValidTotalOdds } from './slip-fields.mjs'
import { DOUBLE_CHANCE, DRAW_NO_BET, csPick, gradeSlipLeg, legSpec, parseHandicap } from './slip.mjs'

/**
 * @typedef {'home' | 'draw' | 'away'} Side
 * @typedef {{ kind: 'result', side: Side } | { kind: 'dnb', side: 'home' | 'away' } | { kind: 'dc', not: Side }
 *   | { kind: 'btts', yes: boolean } | { kind: 'total', over: boolean, line: number }
 *   | { kind: 'cs', home: number, away: number } | { kind: 'ah', side: 'home' | 'away', line: number }} Bet what was backed, by the sides as the text names them
 * @typedef {{ kind: Bet['kind'], line?: number }} Market
 * @typedef {import('./slip.mjs').SlipMatch & { id: string, tips?: import('./predictions.mjs').Tip[] }} PasteMatch
 * @typedef {{ date: string, sport: string, match: PasteMatch, turned: boolean }} Found `turned`: listed the other way round
 * @typedef {{ fixture: string, found: Found[], bets: Bet[], why: string | null, price: number | null, unread: string[] }} PastedMatch
 * @typedef {{ matches: PastedMatch[], stake: number | null, currency: string, totalOdds: number | null, notes: string[], tooLong: boolean }} PastedBet
 * @typedef {import('./slip.mjs').Selection} Selection
 */

export const MAX_PASTE = 10_000

// --- Lines -------------------------------------------------------------------------------------------------

const VERSUS = /\s+(?:vs?\.?|versus|@)\s+/i
const NUMBER = String.raw`\d{1,4}[.,]\d{1,3}`
const LONE_PRICE = new RegExp(String.raw`^(?:(?:odds?|price)\s*)?[@=]?\s*(${NUMBER})$`, 'i')
const END_PRICE = new RegExp(String.raw`^(.*[^\s@])(?:\s*@\s*|\s+)(${NUMBER})$`)
const DAY = '(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?'
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*'
const WHEN = `(?:${DAY}|today|tomorrow|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?|20\\d\\d|\\d{4}-\\d\\d-\\d\\d|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d{1,2}[:h]\\d{2}(?:\\s*[ap]m)?|ko|kick[- ]?off|sast|gmt|utc)`
const ONLY_WHEN = new RegExp(`^(?:[\\s,()|-]*${WHEN}(?![a-z0-9]))+[\\s,()|-]*$`, 'i')
const END_WHEN = new RegExp(`(?:[\\s,(|-]+${WHEN})+[\\s)]*$`, 'i')
const NOISE = /^(?:bet ?slip|my bets?|open bets?|bet (?:placed|accepted|confirmed)|open|pending|placed|live|selections?|legs?|won|lost|unsettled|singles?|doubles?|trebles?|multiples?|multi|accumulator|acca|odds|price|market|pick|selection|status|remove|share|cash ?out|football|soccer|18\+|booking code|(?:bet ?)?(?:id|ref(?:erence)?)|(?:free|bonus) ?bet(?: stake)?)[\s:!.]*$|^(?:bet ?slip|bet|ticket|receipt|ref(?:erence)?|(?:booking )?code|id)(?: (?:id|no|number|ref|code))?[\s:#.]*[a-z]{0,4}[\d-]{4,}[\w-]*$|^\d{1,2}[- ]?(?:selections?|folds?|legs?|picks?)(?:\s*[@(].*)?$/i
const CURRENCY = '(?:R|ZAR|£|GBP|\\$|USD|€|EUR|₦|NGN|KSh|KES)'
/** What the bet would pay, and lines of the text BetPredict itself copies: nothing about a selection. */
const PAYOUT = new RegExp(`^(?:(?:potential|possible|estimated|est\\.?|max(?:imum)?|total) (?:win(?:nings?)?|returns?|payout|profit)s?|to return|to win|returns?|payout|pays|winnings?|profit|tax|balance|win bonus|bonus)\\s*[:=]?\\s*${CURRENCY}?\\s*[\\d., ]+$|^(?:potential|possible|estimated|est\\.?|max(?:imum)?|total) (?:win(?:nings?)?|returns?|payout|profit)s?:?$|^${CURRENCY}\\s?\\d[\\d., ]*$|^betpredict (?:accumulator|combo)\\b|^combined odds (?:multiply|are)\\b|^an estimate, not\\b`, 'i')
/** Words that change what a bet is on: a pick beside one is not read as the plain pick. */
const CONDITION = /\b(?:half|halves|half[- ]?time|ht|h\/t|(?:1st|2nd|3rd|4th|first|second|third|fourth) (?:half|quarter|period|set|innings?|goal|team)|quarters?|periods?|minutes?|mins?|corners?|cards?|bookings?|shots?|fouls?|offsides?|scorers?|goalscorer|to score|scores?|assists?|player|penalt(?:y|ies)|extra[- ]time|qualify|advance|lift|trophy|to nil|clean sheet|margin|handicap|both|and|or|either|neither|no|not|without|exactly|at least|odd|even|early payout|team total|sets?|games|race to|last|next|\d ?up|totals?|goals?|points?)\b|[&+]/i

/**
 * Money as a bookmaker prints it: "R1,000.00", "R 1 000,00", "50", or null when the amount could be read two ways ("1,000").
 * @param {string} text
 */
function readMoney(text) {
  const m = /^(R|ZAR|£|GBP|\$|USD|€|EUR|₦|NGN|KSh|KES)?\s*(\d[\d., \u00a0\u202f]*)/i.exec(text.trim())
  if (!m) return null
  const raw = m[2].replace(/[\s\u00a0\u202f]+/g, ' ').replace(/[., ]+$/, '')
  const amount = readAmount(raw)
  if (amount == null) return null
  const sign = (m[1] ?? '').toUpperCase()
  const names = /** @type {Record<string, string>} */ ({ ZAR: 'R', GBP: '£', USD: '$', EUR: '€', NGN: '₦', KES: 'KSh', KSH: 'KSh' })
  const currency = names[sign] ?? sign
  return { amount, currency: CURRENCIES.includes(currency) ? currency : '' }
}

/** @param {string} raw */
function readAmount(raw) {
  if (/^\d+$/.test(raw)) return Number(raw)
  const m = /^(\d+|\d{1,3}(?:([., ])\d{3})(?:\2\d{3})*)([.,])(\d{1,2})$/.exec(raw)
  if (m && m[2] !== m[3]) return Number(`${m[1].replace(/\D/g, '')}.${m[4]}`)
  return /^\d{1,3}(?: \d{3})+$/.test(raw) ? Number(raw.replace(/ /g, '')) : null
}

const priceOf = (/** @type {string} */ text) => { const n = Number(text.replace(',', '.')); return isValidOdds(n) ? n : null }

/** Parts of a line, each a team pair, a market, a pick or a price. @param {string} line */
function partsOf(line) {
  return line
    .replace(/(^|\s)(\d{1,2})\s+[-:–]\s+(\d{1,2})(?![\d.,])/g, '$1$2-$3') // "2 - 1" is one score
    .replace(/\(([^()]*\s(?:vs?\.?|versus)\s[^()]*)\)/gi, ' | $1 | ')
    .split(/\s+[—–|•·-]\s+|:\s+|:$|\t+|\s{3,}|→/)
    .map((x) => x.trim()).filter(Boolean)
}

// --- Markets and picks ---------------------------------------------------------------------------------------

/** @type {Array<[RegExp, Bet['kind']]>} */
const MARKETS = [
  [/^(?:(?:match|full[- ]?time|ft|final|game) )?(?:result|winner|betting)$|^(?:1x2|match odds|to win|(?:win[-/ ]draw[-/ ]win)|home\/draw\/away|3[- ]?way|moneyline|money line|match up)$/, 'result'],
  [/^double chance$/, 'dc'],
  [/^(?:draw no bet|dnb)$/, 'dnb'],
  [/^(?:both teams to score|both teams score|btts|gg\/ng)$/, 'btts'],
  [/^(?:totals?|(?:match |game )?total (?:goals|points|runs)|(?:match )?goals|(?:total )?(?:goals |points |runs )?(?:over\/under|over \/ under|o\/u)(?: (?:goals|points|runs))?|total (?:goals|points|runs) over\/under)$/, 'total'],
  [/^(?:correct|exact) score$/, 'cs'],
  [/^asian handicap$/, 'ah'],
]

/** @param {string} text @returns {Market | null} */
function marketOf(text) {
  const t = text.toLowerCase().replace(/\s+/g, ' ').replace(/[?:]$/, '').trim()
    .replace(/\s*[([]?(?:1x2|(?:90|ninety) min(?:ute)?s?|regular time|full time|3[- ]way|yes ?\/ ?no)[)\]]?$/, (x, /** @type {number} */ at) => (at === 0 ? x : ''))
  for (const [re, kind] of MARKETS) if (re.test(t)) return { kind }
  const line = /^(.*?)\s*\(?(\d+(?:\.\d+)?)\)?( goals| points| runs)?$/.exec(t)
  if (line && Number(line[2]) * 4 % 1 === 0 && MARKETS.some(([re, kind]) => kind === 'total' && re.test(`${line[1]}${line[3] ?? ''}`))) return { kind: 'total', line: Number(line[2]) }
  return null
}

/** Which side a name in the text is; "Home", "1" and the like count too. @param {string} text @param {string[]} teams @returns {Side | null} */
function sideOf(text, teams) {
  const t = text.trim().toLowerCase()
  if (/^(?:the )?draw$|^x$|^tie$/.test(t)) return 'draw'
  if (/^(?:home(?: team| win)?|1)$/.test(t)) return 'home'
  if (/^(?:away(?: team| win)?|2)$/.test(t)) return 'away'
  // Every word must be the team's: "Arsenal Saka" is a player.
  const is = teams.map((name) => {
    const words = new Set(teamKey(name).split(' '))
    return normName(text) !== '' && (text.trim().toLowerCase() === name.trim().toLowerCase() || (sameTeam(text, name) && teamKey(text).split(' ').every((w) => words.has(w))))
  })
  return is[0] === is[1] ? null : is[0] ? 'home' : 'away'
}

/**
 * What a pick backs in a market, or with no market named when the pick says it itself; null when that is not certain.
 * @param {string} raw @param {Market | null} market @param {string[]} teams @returns {Bet | null}
 */
function betOf(raw, market, teams) {
  const text = raw.replace(/\s+/g, ' ').trim()
  const kind = market?.kind ?? null
  const total = /^(over|under|o|u)\s*\(?(\d+(?:[.,]\d+)?)?\)?(?: (?:goals?|points?|runs?))?$/i.exec(text)
  if (total) {
    const line = total[2] != null ? Number(total[2].replace(',', '.')) : market?.line
    if ((kind && kind !== 'total') || line == null || (market?.line != null && market.line !== line) || line * 4 % 1 !== 0 || line <= 0) return null
    return { kind: 'total', over: /^o/i.test(total[1]), line }
  }
  const yesNo = /^(yes|no|gg|ng)$/i.exec(text)
  if (yesNo) return kind === 'btts' || (!kind && /g/i.test(text)) ? { kind: 'btts', yes: /^(?:yes|gg)$/i.test(text) } : null
  if (!kind || kind === 'dc') {
    const code = /^(1x|x2|12)$/i.exec(text)
    if (code && (kind || !/^12$/.test(text))) return { kind: 'dc', not: /** @type {Record<string, Side>} */ ({ '1x': 'away', x2: 'home', 12: 'draw' })[code[1].toLowerCase()] }
    const two = text.split(/\s+or\s+|\s*\/\s*/i).map((x) => sideOf(x, teams))
    if (two.length === 2 && two[0] && two[1] && two[0] !== two[1]) return { kind: 'dc', not: /** @type {Side} */ (['home', 'draw', 'away'].find((s) => !two.includes(/** @type {Side} */ (s)))) }
  }
  const own = /^(.*?)\s*\(?(?:draw no bet|dnb)\)?$/i.exec(text)
  if ((kind === 'dnb' || (!kind && own)) ) {
    const side = sideOf((own ? own[1] : text).replace(/\s+to win$/i, ''), teams)
    return side === 'home' || side === 'away' ? { kind: 'dnb', side } : null
  }
  if (kind === 'ah') {
    const h = parseHandicap(text.replace(/[()]/g, '').replace(/[−–]/g, '-').replace(/^(home|1)\s/i, `${teams[0]} `).replace(/^(away|2)\s/i, `${teams[1]} `), teams[0], teams[1])
    return h && /[-+]|\s0(?:\.0+)?$/.test(text) ? { kind: 'ah', side: h.side, line: h.line } : null
  }
  if (kind === 'cs') {
    const m = /^(.*?)\s*(\d{1,2}\s*[-:–]\s*\d{1,2})$/.exec(text)
    const score = m && csPick(m[2])
    if (!score) return null
    const [x, y] = score.split('-').map(Number)
    if (!m[1]) return { kind: 'cs', home: x, away: y }
    const side = sideOf(m[1], teams)
    // "Chelsea 1-2": whose goals come first is not said.
    if (!side || x < y || (side === 'draw') !== (x === y)) return null
    return { kind: 'cs', home: side === 'away' ? y : x, away: side === 'away' ? x : y }
  }
  if (kind && kind !== 'result') return null
  const wins = /\s+(?:to win|wins?)$/i
  const side = sideOf(text.replace(wins, ''), teams)
  // A team alone, with no market named, could be any bet on it.
  return side && (kind || wins.test(text) || side === 'draw') ? { kind: 'result', side } : null
}

/** @typedef {{ market?: Market, pick?: string, bet?: Bet, price?: number, text: string }} Token */

/** A pick in some market, for telling picks from other words. @param {string} text @param {string[]} teams */
const isPick = (text, teams) => /^(?:over|under)$/i.test(text) || [null, ...MARKETS.map(([, kind]) => ({ kind }))].some((m) => betOf(text, m, teams)) || sideOf(text, teams) != null

/** @param {string} text @param {string[]} teams @returns {Token | null} */
function tokenOf(text, teams) {
  const market = marketOf(text)
  // "1" to "3" and "12" are picks and never markets; a market's own name is never a pick.
  if (market) return { market, text }
  if (isPick(text, teams)) return { pick: text, text }
  const words = text.split(' ')
  for (let i = words.length - 1; i > 0; i--) {
    const [a, b] = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
    for (const [name, pick] of [[a, b], [b, a]]) {
      const m = marketOf(name)
      const bet = m && betOf(pick.replace(/^\((.*)\)$/, '$1'), m, teams)
      if (bet) return { bet, text }
    }
  }
  return null
}

/**
 * The tokens of one match's text. @param {string[]} parts @param {string[]} teams
 * @returns {{ tokens: Token[], unread: string[] }}
 */
function readParts(parts, teams) {
  /** @type {Token[]} */
  const tokens = []
  /** @type {string[]} */
  const unread = []
  for (const text of parts) {
    const whole = tokenOf(text, teams)
    if (whole) { tokens.push(whole); continue }
    const lone = LONE_PRICE.exec(text)
    if (lone) { const price = priceOf(lone[1]); if (price) tokens.push({ price, text }); else unread.push(text); continue }
    if (ONLY_WHEN.test(text) || NOISE.test(text) || PAYOUT.test(text)) continue
    const end = END_PRICE.exec(text)
    const rest = end && tokenOf(end[1].trim(), teams)
    const price = end && priceOf(end[2])
    if (rest && price) tokens.push(rest, { price, text })
    else unread.push(text)
  }
  return { tokens, unread }
}

/**
 * @param {string[]} parts @param {string[]} teams
 * @returns {{ bets: Bet[], why: string | null, price: number | null, unread: string[] }}
 */
function readBets(parts, teams) {
  const { tokens, unread } = readParts(parts, teams)
  const prices = new Set(tokens.flatMap((t) => t.price ?? []))
  const price = prices.size === 1 ? [...prices][0] : null
  const no = (/** @type {string} */ why) => ({ bets: [], why, price, unread })
  const strange = unread.find((x) => CONDITION.test(x))
  if (strange) return no(`“${strange.slice(0, 60)}” is not a bet BetPredict can read.`)
  const markets = tokens.flatMap((t) => t.market ?? [])
  const picks = [...new Set(tokens.flatMap((t) => t.pick ?? []))]
  const said = tokens.flatMap((t) => t.bet ?? [])
  if (!picks.length && !said.length) return no('The text beside this match does not say what was backed.')
  // With other words beside it, a pick that names no market may belong to one that was not understood.
  if (!markets.length && !said.length && unread.length) return no('The text does not say which market this is.')
  const paired = markets.length === picks.length ? picks.map((p, i) => betOf(p, markets[i], teams))
    : markets.length === 0 ? picks.map((p) => betOf(p, null, teams))
      : picks.length === 0 && said.length === 1 && markets.every((m) => m.kind === said[0].kind) ? []
        : [null]
  if (paired.some((b) => !b)) return no(markets.length ? 'The market and the pick beside this match do not fit together.' : 'The text does not say which market this is.')
  const bets = [...new Map([...said, .../** @type {Bet[]} */ (paired)].map((b) => [JSON.stringify(b), b])).values()]
  if (bets.filter((b) => b.kind === 'result').length > 1) return no('The text names more than one result for this match.')
  return { bets, why: null, price, unread }
}

// --- The matches ---------------------------------------------------------------------------------------------

const SQUAD = /\b(?:u-?\d{2}|ii|iii|b|w|women|ladies|reserves?|youth)\b/gi
const squad = (/** @type {unknown} */ name) => (String(name ?? '').toLowerCase().match(SQUAD) ?? []).map((w) => (/^(?:w|women|ladies)$/.test(w) ? 'w' : w.replace('-', ''))).join(' ')

/**
 * The matches a "Home v Away" text may be: the same names first, and only without one, names that hold them.
 * @param {string[]} teams @param {Iterable<import('./slip.mjs').SlipSlate>} slates @returns {Found[]}
 */
function findMatches(teams, slates) {
  /** @type {Found[]} */
  const exact = []
  /** @type {Found[]} */
  const near = []
  const [a, b] = teams
  for (const slate of slates) for (const s of slate.sports) for (const m of s.matches) {
    const match = /** @type {PasteMatch} */ (m)
    const { home, away } = match
    const fits = (/** @type {(x: unknown, y: unknown) => boolean} */ same) => (same(home, a) && same(away, b) ? 1 : same(home, b) && same(away, a) ? 2 : 0)
    const own = fits(sameTeam)
    const loose = own || !matchFitsName(match, `${a} v ${b}`) ? 0 : fits((x, y) => squad(x) === squad(y) && matchFitsName({ home: x, away: '' }, y))
    if (own || loose) (own ? exact : near).push({ date: String(slate.slateDate), sport: s.key, match, turned: (own || loose) === 2 })
  }
  const all = exact.length ? exact : near
  // One match on two days' lists is one match.
  return all.filter((x, i) => !x.match.kickoffUtc || all.findIndex((y) => y.match.kickoffUtc === x.match.kickoffUtc && y.sport === x.sport && sameTeam(y.match.home, x.match.home)) === i)
}

/** @param {string} text */
const tidy = (text) => text.replace(END_WHEN, '').replace(/^\s*(?:\d{1,2}[.)]\s+|[•*✓✔✅❌⚽-]\s*)/u, '').trim()

/** The two teams of a part, or null. @param {string} part @returns {string[] | null} */
function teamsOf(part) {
  let text = tidy(part)
  const priced = END_PRICE.exec(text)
  if (priced && VERSUS.test(priced[1])) text = tidy(priced[1])
  const sides = text.split(VERSUS).map((x) => x.trim())
  return sides.length === 2 && sides.every((x) => /[a-z]{2}/i.test(x) && x.length <= 60) && !/^[\d.,]+$/.test(sides[1]) ? sides : null
}

// --- The whole text ------------------------------------------------------------------------------------------

const STAKE = /^(?:total |your |bet )?(?:stake|wager|bet amount|amount staked)\b\s*[:=-]?\s*(.*)$/i
const TOTAL_ODDS = /\b(?:total|combined|acca|accumulator|multi|multiple|overall)\s+(?:odds|price)\b\s*[:=@-]?\s*(\d[\d ,.]*)?$/i
const SYSTEM = /\b(?:system bet|trixie|patent|yankee|canadian|heinz|goliath|lucky ?\d+|each[- ]way|per (?:line|bet)|doubles|trebles|singles)\b|\b\d+\s*x\s*(?:singles?|doubles?|trebles?|bets?)\b/i
const FREE = /\b(?:free ?bet|bonus (?:bet|stake|money)|bet credits?)\b/i

/**
 * @param {string} input @param {Iterable<import('./slip.mjs').SlipSlate>} slates the days to look in
 * @returns {PastedBet}
 */
export function readPastedBet(input, slates) {
  const days = [...slates]
  const tooLong = input.length > MAX_PASTE
  /** @type {string[]} */
  const lines = input.slice(0, MAX_PASTE).replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  /** @type {Array<{ amount: number, currency: string }>} */
  const stakes = []
  /** @type {number[]} */
  const totals = []
  let stakeSeen = false
  let count = 0
  /** @type {Array<{ line: number, part: string, teams?: string[] }>} */
  const parts = []
  const teamsListed = (/** @type {string} */ x, /** @type {string} */ y) => { const pair = [tidy(x), tidy(y)]; return findMatches(pair, days).length ? pair : null }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const counted = /\b(\d{1,2})[- ]?(?:selections?|folds?|legs?|picks?)\b/i.exec(line) ?? /^(double|treble)\b(?! chance)/i.exec(line)
    if (counted) count = Number(counted[1]) || (/^d/i.test(counted[1]) ? 2 : 3)
    const stake = STAKE.exec(line)
    if (stake) {
      stakeSeen = true
      const money = readMoney(stake[1] || lines[i + 1] || '')
      if (money) { stakes.push(money); if (!stake[1]) i++ }
      continue
    }
    const total = TOTAL_ODDS.exec(line)
    if (total) {
      const text = total[1] ?? (/^@?\s*\d[\d ,.]*$/.test(lines[i + 1] ?? '') ? lines[++i].replace(/^@\s*/, '') : '')
      const n = readAmount(text.trim()) ?? Number(text.replace(',', '.'))
      if (isValidTotalOdds(n)) totals.push(n)
      continue
    }
    if (PAYOUT.test(line)) continue
    const split = partsOf(line)
    for (let k = 0; k < split.length; k++) {
      const own = teamsOf(split[k])
      // "Arsenal - Chelsea": a match only when it is listed, as "Draw No Bet - Arsenal" is written the same way.
      const pair = own ?? (k + 1 < split.length ? teamsListed(split[k], split[k + 1]) : null)
      if (pair && !own) k++
      parts.push({ line: i, part: split[k], ...(pair ? { teams: pair } : {}) })
      const price = own && END_PRICE.exec(split[k])
      if (price) parts.push({ line: i, part: price[2] })
    }
  }

  const at = parts.flatMap((p, i) => (p.teams ? [i] : [])).slice(0, MAX_LEGS)
  /** Parts of each match: those on its own line, and those between it and the next one (or the one before). @param {boolean} after */
  const blocks = (after) => at.map((i, n) => {
    const own = parts.filter((p, k) => !p.teams && p.line === parts[i].line && (n === 0 || k > at[n - 1] || parts[at[n - 1]].line !== p.line) && (k < i || at[n + 1] == null || k < at[n + 1]))
    const from = after ? i + 1 : n === 0 ? 0 : at[n - 1] + 1
    const to = after ? at[n + 1] ?? parts.length : i
    const between = parts.slice(from, to).filter((p) => p.line !== parts[i].line && !at.some((j) => parts[j].line === p.line))
    return at.length === 1 ? parts.filter((p) => !p.teams).map((p) => p.part) : [...own, ...between].sort((x, y) => parts.indexOf(x) - parts.indexOf(y)).map((p) => p.part)
  })
  const read = (/** @type {boolean} */ after) => blocks(after).map((b, n) => readBets(b, /** @type {string[]} */ (parts[at[n]].teams)))
  // The pick stands under its match or above it: the order that reads more of the matches; equal and different means neither.
  const [below, above] = [read(true), read(false)]
  const n = (/** @type {typeof below} */ r) => r.filter((x) => x.bets.length).length
  const clear = n(below) !== n(above) || JSON.stringify(below.map((x) => x.bets)) === JSON.stringify(above.map((x) => x.bets))
  const best = n(above) > n(below) ? above : below
  // A price left over on the far side (picks above their match, prices under it) means the prices belong elsewhere.
  const over = at.length < 2 ? [] : best === above ? parts.slice(at[at.length - 1] + 1).filter((p) => p.line !== parts[at[at.length - 1]].line) : parts.slice(0, at[0]).filter((p) => p.line !== parts[at[0]].line)
  const pricesUnsure = over.some((p) => LONE_PRICE.test(p.part) || END_PRICE.test(p.part))
  const matches = at.map((i, k) => {
    const teams = /** @type {string[]} */ (parts[i].teams)
    const r = clear ? best[k] : { ...best[k], bets: [], price: null, why: 'The text does not show which pick belongs to which match.' }
    return { fixture: teams.join(' v '), found: findMatches(teams, days), ...r, ...(pricesUnsure ? { price: null } : {}) }
  })

  /** @type {string[]} */
  const notes = []
  const system = SYSTEM.test(input.slice(0, MAX_PASTE))
  const free = FREE.test(input.slice(0, MAX_PASTE))
  const sameStake = stakes.every((s) => s.amount === stakes[0].amount)
  const stake = !system && !free && stakes.length && sameStake && isValidStake(stakes[0].amount) ? stakes[0].amount : null
  const total = !system && new Set(totals).size === 1 ? totals[0] : null
  if (system) notes.push('This looks like several bets in one (singles, doubles or a system). BetPredict tracks one accumulator at a time, so the stake and total odds were left out.')
  else if (free) notes.push('This looks like a free or bonus bet, so the stake was left out: a stake you did not pay would change your results.')
  else if (stakeSeen && stake == null) notes.push('The stake could not be read for certain. Enter it in the builder.')
  if (pricesUnsure) notes.push('It is not clear which price belongs to which match, so the prices were left out. Enter them in the builder.')
  const picks = matches.reduce((sum, m) => sum + Math.max(1, m.bets.length), 0)
  if (matches.length && count && count !== picks) notes.push(`The text says ${count} selections, and ${picks} ${picks === 1 ? 'was' : 'were'} found in it. Check that none is missing.`)
  // One price beside several picks on one match (a bet builder) is the price of the whole bet.
  let totalOdds = total ?? (!system && matches.length === 1 && matches[0].bets.length > 1 ? matches[0].price : null)
  if (total != null && matches.length && matches.every((m) => m.price && m.bets.length === 1)) {
    const product = matches.reduce((x, m) => x * /** @type {number} */ (m.price), 1)
    // The selections' own prices are kept when they give the same: a void one can then still be worked out.
    if (Math.abs(product / total - 1) < 0.005) totalOdds = null
    else notes.push(`The prices read multiply to ${product.toFixed(2)}, and the text says ${total.toFixed(2)} in total. Check that no selection is missing.`)
  }
  return { matches, stake, currency: stake != null ? stakes[0].currency : '', totalOdds, notes, tooLong }
}

// --- Selections ----------------------------------------------------------------------------------------------

const turn = (/** @type {Side} */ s) => /** @type {Side} */ ({ home: 'away', away: 'home', draw: 'draw' }[s])

/** A bet as the builder writes it, for the match as it is listed. @param {Bet} bet @param {Found} f @returns {{ market: string, pick: string } | null} */
function writtenFor(bet, { match, sport, turned }) {
  const side = (/** @type {Side} */ s) => (turned ? turn(s) : s)
  const name = (/** @type {Side} */ s) => String(side(s) === 'home' ? match.home : match.away)
  const football = sport === 'football'
  if (bet.kind === 'result') {
    if (bet.side === 'draw') return football ? { market: 'Match Result', pick: 'Draw' } : null
    return { market: football ? 'Match Result' : 'Moneyline', pick: `${name(bet.side)} to win` }
  }
  if (bet.kind === 'total') {
    const market = football ? 'Total Goals' : /** @type {Record<string, string>} */ ({ basketball: 'Total Points', 'american-football': 'Total Points', baseball: 'Total Runs' })[sport]
    return market ? { market, pick: `${bet.over ? 'Over' : 'Under'} ${bet.line % 1 ? bet.line : bet.line.toFixed(1)}` } : null
  }
  if (!football) return null
  if (bet.kind === 'btts') return { market: 'Both Teams To Score', pick: bet.yes ? 'Yes' : 'No' }
  if (bet.kind === 'dnb') return { market: DRAW_NO_BET, pick: name(bet.side) }
  if (bet.kind === 'cs') return { market: 'Correct Score', pick: turned ? `${bet.away}-${bet.home}` : `${bet.home}-${bet.away}` }
  if (bet.kind === 'ah') return { market: 'Asian Handicap', pick: `${name(bet.side)} ${bet.line > 0 ? '+' : ''}${bet.line}` }
  const not = side(bet.not)
  return { market: DOUBLE_CHANCE, pick: not === 'away' ? `${match.home} or Draw` : not === 'home' ? `Draw or ${match.away}` : `${match.home} or ${match.away}` }
}

/** The listed selections of a match, to choose from. @param {Found} f */
export const choicesFor = (f) => dedupeByOutcome(selectionOptions(f.match, f.sport, f.date))

/**
 * The selection a bet is on a match: the listed one that means the same, else one of its own; null when the final
 * score could not settle it.
 * @param {Bet} bet @param {Found} f @returns {Selection | null}
 */
export function selectionFor(bet, f) {
  const w = writtenFor(bet, f)
  if (!w) return null
  const own = ownSelection(f.match, f.sport, f.date, w.market, w.pick)
  const spec = JSON.stringify(legSpec(own))
  const listed = choicesFor(f).find((o) => (o.market === own.market && o.pick.toLowerCase() === own.pick.toLowerCase())
    || (spec !== 'null' && JSON.stringify(legSpec(o)) === spec))
  const selection = listed ?? own
  const settles = ['1-0', '0-3', '120-90'].some((score) => gradeSlipLeg(selection, { ...f.match, result: { score } }) !== 'void')
  return settles ? selection : null
}

/** Whether the match's final score will be recorded: one without a pick that can be marked never gets it (settleMatch). @param {Found} f */
export const isFollowed = (f) => Boolean(f.match.result || pickHeadline(f.match.tips ?? []))
