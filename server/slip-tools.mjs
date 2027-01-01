/**
 * Tools the assistant calls to read the slate and change the user's accumulator.
 *
 * The server owns every number: the model picks tools and arguments, and each tool
 * reads the real slate (shared/slip.mjs) and returns structured JSON. The slip lives
 * in the browser and arrives with each request; tools return the new version.
 *
 * Arguments are checked against the tool's own JSON schema before it runs (unknown
 * arguments, types, enums, ranges), so the schema the model sees is the one enforced.
 * Anything that names a match or selection is resolved against the real slate; a name
 * or id that is not there is an error and nothing changes.
 */
import { slipSummary, legOdds, isValidStake, CURRENCIES, MAX_LEGS, matchKey, sanitizeSlip, isAsianHandicap, DRAW_NO_BET } from '../shared/slip.mjs'
import { findSelections, findSelection, selectionOptions, dedupeByOutcome, autoBuild, MARKET_FILTERS, RISK_TIERS, isHighUncertainty, hasStarted, matchFitsName } from '../shared/selections.mjs'
import { normName, buildConsensus, sourceKind, probsSourceOf, consensusProbability } from '../shared/predictions.mjs'
import { probFromLabel } from '../shared/accumulators.mjs'
import { categories } from './accumulators.mjs'
import { DbError } from '../scripts/lib/db.mjs'
import { kickoffText } from '../shared/dates.mjs'

/**
 * @typedef {import('../shared/slip.mjs').SlipLeg} SlipLeg
 * @typedef {import('../shared/slip.mjs').SlipMatch} SlipMatch
 * @typedef {import('../shared/predictions.mjs').Tip} Tip
 * @typedef {Record<string, { name?: string } | undefined>} Sources provider id → display details
 * @typedef {{ position?: number, tableSize?: number, played?: number, points?: number, goalsFor?: number, goalsAgainst?: number }} TableRow
 * @typedef {{ result?: string, venue?: string, opponent?: string, goalsFor?: number, goalsAgainst?: number }} FormGame
 * @typedef {{ games: number, over25: number, btts: number, cleanSheets: number }} TrendCounts
 * @typedef {{ team?: string, table?: TableRow | null, form?: { games: FormGame[], goalsFor?: number, goalsAgainst?: number } | null, trends?: { all: TrendCounts, venue: TrendCounts | null, rest: number } | null }} StatsSide
 * @typedef {{ provider?: string, competition: { name?: string }, retrievedAt?: string, home: StatsSide, away: StatsSide, h2h?: { matches?: number, homeWins?: number, draws?: number, awayWins?: number } | null }} MatchStats
 * @typedef {SlipMatch & { stats?: MatchStats | null }} ToolMatch
 * @typedef {{ slateDate: string, sports: Array<{ key: string, matches: ToolMatch[] }>, statsMeta?: { status?: string } }} ToolSlate
 * @typedef {{ won?: number, lost?: number, void?: number, n: number, accuracy?: number | null }} SourceRecord
 * @typedef {{ dependence?: { rho?: number | null }, consensusModel?: Parameters<typeof consensusProbability>[2], predictions?: { bySourceSport?: Record<string, Record<string, SourceRecord | undefined> | undefined> }, windowDays?: number, settledDays?: number }} ToolStats
 * @typedef {{ legs: SlipLeg[], stake?: number | null, currency?: string, name?: string, totalOdds?: number | null }} ToolSlip
 * @typedef {{
 *   slate: ToolSlate | null, slip: ToolSlip, sources?: Sources, stats?: ToolStats | null,
 *   retained?: { dates?: string[], slates?: (ToolSlate | null)[], ahead?: (ToolSlate | null)[] } | null,
 *   user?: { id: string } | null, getDb?: (() => Promise<import('../scripts/lib/db.mjs').Db>) | null,
 *   now?: Date, changed?: boolean,
 * }} ToolState what runTool reads and changes
 * @typedef {{ type: string, enum?: unknown[], minimum?: number, maximum?: number, maxLength?: number, pattern?: string, minItems?: number, maxItems?: number, items?: SchemaProp, description?: string }} SchemaProp
 * Arguments after validateArgs: each has its schema's type.
 * @typedef {{ date?: string, sport?: string, market?: string, team?: string, min_prob?: number, agreement?: string, limit?: number, match?: string, selection_ids?: string[], stake?: number, name?: string, id?: string, legs?: number, risk?: string, min_total_odds?: number, max_total_odds?: number, selection_id?: string, position?: number, weakest?: boolean, currency?: string, status?: string, sort?: string }} ToolArgs
 */

const MARKETS = Object.keys(MARKET_FILTERS)
/** @param {string} name @param {string} description @param {Record<string, SchemaProp>} [properties] @param {string[]} [required] */
const fn = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
})
const dateProp = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'YYYY-MM-DD: the day to take selections from, e.g. tomorrow. Omit for the current slate.' }
const filterProps = {
  date: dateProp,
  sport: { type: 'string', description: 'Sport key, e.g. football, basketball, ice-hockey. Omit for all sports.' },
  market: { type: 'string', enum: MARKETS, description: 'Market type. "any" mixes markets.' },
  team: { type: 'string', description: 'Only matches involving this team (partial name).' },
  min_prob: { type: 'number', description: 'Lowest estimated chance per selection, 0-1.' },
  agreement: { type: 'string', enum: ['any', 'expert', 'agree'], description: '"expert": backed by at least one expert source; "agree": expert sources and the model agree.' },
}

export const TOOL_DEFS = [
  fn('find_selections', 'Search open selections on a day\'s slate (the current one unless date is given), best first. Use before adding a specific selection.', {
    ...filterProps, limit: { type: 'integer', minimum: 1, maximum: 25 },
  }),
  fn('get_match_options', 'List every selection (the available markets and picks, with ids) for the match(es) of one team. This is also how to get the available markets for a match.', {
    team: { type: 'string' }, date: dateProp,
  }, ['team']),
  fn('get_fixtures', "List fixtures on a slate, with each one's number of expert sources and their agreement. Each slate holds one day; omit date for the current slate; tomorrow and the day after are available once published. Dates before the retained window or not yet published have no slate (the result says so). `total` and `counts` cover every matching fixture whatever the limit, so use them to count; limit only caps the list.", {
    date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'YYYY-MM-DD' },
    sport: { type: 'string', description: 'Sport key, e.g. football.' },
    status: { type: 'string', enum: ['all', 'open', 'settled'] },
    sort: { type: 'string', enum: ['kickoff', 'experts'], description: '"experts": most expert sources first (then kick-off), for questions about the best-covered or most agreed matches. Default kick-off.' },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
  }),
  fn('get_match_predictions', "Every prediction for one match, by provider, with the expert consensus counts. Consensus is how many sources agree, not a probability.", {
    match: { type: 'string', description: 'A team name, or a match id from get_fixtures.' },
  }, ['match']),
  fn('get_match_statistics', "What BetPredict holds about one match: the probability strip and its source, the goal model, each tipping provider's settled record on this sport, and, when the statistics provider covers the match, league table rows, last-5 form and this season's head-to-head (football-data.org). Injuries and team news are not collected.", {
    match: { type: 'string', description: 'A team name, or a match id from get_fixtures.' },
  }, ['match']),
  fn('calculate_accumulator', "Combined odds, estimated chance and potential return for the given selection ids (or the user's current accumulator when omitted). Does not change the accumulator.", {
    selection_ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_LEGS },
    stake: { type: 'number', minimum: 0.01, maximum: 1_000_000 },
  }),
  fn('save_accumulator', "Save the user's current accumulator to their account. Needs the user to be signed in.", {
    name: { type: 'string', maxLength: 60 },
  }),
  fn('list_saved_accumulators', "The signed-in user's saved accumulators, newest first."),
  fn('load_saved_accumulator', "Replace the user's current accumulator with one of their saved accumulators (id from list_saved_accumulators).", {
    id: { type: 'string' },
  }, ['id']),
  fn('build_accumulator', "Replace the user's accumulator with a new one built by fixed rules from the slate (one selection per match).", {
    legs: { type: 'integer', minimum: 1, maximum: MAX_LEGS, description: 'Number of selections.' },
    risk: { type: 'string', enum: Object.keys(RISK_TIERS), description: "Target band for the accumulator's combined estimated chance (not per selection): conservative ≥25%; balanced 10–25%; bold 2–10%. Omit for the likeliest selections with no band." },
    ...filterProps,
    min_total_odds: { type: 'number' },
    max_total_odds: { type: 'number' },
  }, ['legs']),
  fn('add_selection', "Add a selection to the user's accumulator by its id from find_selections or get_match_options.", {
    selection_id: { type: 'string' },
  }, ['selection_id']),
  fn('remove_selection', 'Remove a selection by its 1-based position, or the weakest selection (lowest estimated chance).', {
    position: { type: 'integer', minimum: 1 },
    weakest: { type: 'boolean' },
  }),
  fn('replace_selection', 'Replace the selection at a 1-based position with another selection id.', {
    position: { type: 'integer', minimum: 1 },
    selection_id: { type: 'string' },
  }, ['position', 'selection_id']),
  fn('set_stake', 'Set the stake the user gave, to calculate potential returns. Never choose a stake yourself.', {
    stake: { type: 'number' },
    currency: { type: 'string', enum: CURRENCIES.filter(Boolean), description: 'Currency symbol if the user stated one, e.g. "R" for rand.' },
  }, ['stake']),
  fn('get_accumulator', "Show the user's current accumulator with odds, returns and estimated chance."),
  fn('clear_accumulator', "Remove every selection from the user's accumulator."),
]

const pct = (/** @type {number | null | undefined} */ p) => (typeof p === 'number' && Number.isFinite(p) ? `${Math.round(p * 100)}%` : 'unknown')
/** @param {string | undefined} id @param {Sources | undefined} sources */
const nameOf = (id, sources) => (id != null ? sources?.[id]?.name : undefined) || (id === 'model' ? 'BetPredict Model' : id)
/** @type {Record<string, string>} */
const PRICE = { bookmaker: 'bookmaker average', quoted: 'quoted by source', 'model-fair': 'model fair price', estimate: 'estimate (1 ÷ chance)' }

/**
 * Compact selection for a tool result.
 * @param {SlipLeg} o @param {Sources} [sources]
 */
export function selectionView(o, sources) {
  return {
    id: o.key,
    match: `${o.home} v ${o.away}`,
    sport: o.sport,
    kickoff: kickoffText(o),
    market: o.market,
    pick: o.pick,
    estimated_chance: pct(o.prob),
    chance_from: o.probFrom ? probFromLabel(o.probFrom) : null,
    odds: o.odds,
    odds_kind: PRICE[o.oddsKind ?? ''] ?? 'none',
    backed_by: o.backers?.length ? o.backers.map((b) => nameOf(b, sources)) : ['derived from the probability strip'],
    ...(marketNote(o.market) ? { note: marketNote(o.market) } : {}),
  }
}

/**
 * What the user must be told about a market (B13).
 * @param {string | null | undefined} market
 */
function marketNote(market) {
  if (isHighUncertainty(market)) return 'high uncertainty: one exact score among many; never put in an accumulator unless the user asks for it'
  if (market === DRAW_NO_BET) return 'a draw refunds the stake (counts as odds 1.00 in an accumulator); the chance is given that the match is not drawn'
  if (isAsianHandicap(market)) return 'quarter lines split the stake: the bet can half win or half lose'
  return null
}

/**
 * The slip as the model sees it.
 * @param {ToolSlip} slip @param {Sources} [sources]
 */
export function slipView(slip, sources) {
  const s = slipSummary(slip)
  return {
    legs: slip.legs.map((l, i) => {
      const u = l.userOdds != null && l.userOdds === legOdds(l)
      return { position: i + 1, ...selectionView(l, sources), odds: legOdds(l), odds_kind: u ? "user's own bookmaker price" : PRICE[l.oddsKind ?? ''] ?? 'none' }
    }),
    combined_odds: s.combinedOdds,
    estimated_chance_all_win: s.chance != null ? `${(s.chance * 100).toPrecision(2)}%` : 'unknown',
    chance_band: s.riskBand ?? 'unknown',
    one_in: s.oneInN,
    chance_method: s.chanceMethod === 'joint' ? 'same-match selections combined on the match score matrix; other matches independent' : s.chanceMethod === 'independent' ? 'selections assumed independent' : null,
    chance_implied_by_prices: s.impliedChance != null ? `${(s.impliedChance * 100).toPrecision(2)}%` : null,
    compounded_bookmaker_margin: s.compoundedMargin != null ? `${(s.compoundedMargin * 100).toFixed(1)}% (assuming ${s.marginPerLeg * 100}% per selection)` : null,
    stake: s.stake != null ? `${slip.currency || ''}${s.stake}` : null,
    potential_return: s.returns != null ? `${slip.currency || ''}${s.returns.toFixed(2)}` : null,
    warnings: s.warnings.map((w) => w.text),
  }
}

/** @template {{ group?: unknown }} T @param {T} o @returns {Omit<T, 'group'>} */
const strip = (o) => {
  const { group: _g, ...rest } = o
  return rest
}

export const TOOL_NAMES = TOOL_DEFS.map((d) => d.function.name)
const DEF = new Map(TOOL_DEFS.map((d) => [d.function.name, d.function.parameters]))
/** @type {Record<string, (v: unknown) => boolean>} */
const TYPE = {
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === 'boolean',
  array: (v) => Array.isArray(v),
}

/**
 * Check one value against a schema property. Returns an error message or null.
 * @param {string} key @param {unknown} v @param {SchemaProp | undefined} p
 * @returns {string | null}
 */
function checkValue(key, v, p) {
  if (!p) return `${key} is not expected`
  const type = TYPE[p.type]
  if (!type || !type(v)) return `${key} must be ${p.type === 'integer' ? 'a whole number' : `a ${p.type}`}`
  if (p.enum && !p.enum.includes(v)) return `${key} must be one of ${p.enum.join(', ')}`
  if (typeof v === 'number') {
    if (p.minimum != null && v < p.minimum) return `${key} must be at least ${p.minimum}`
    if (p.maximum != null && v > p.maximum) return `${key} must be at most ${p.maximum}`
  }
  if (typeof v === 'string') {
    if (p.maxLength != null && v.length > p.maxLength) return `${key} must be at most ${p.maxLength} characters`
    if (p.pattern && !new RegExp(p.pattern).test(v)) return `${key} has the wrong format`
  }
  if (Array.isArray(v)) {
    if (p.minItems != null && v.length < p.minItems) return `${key} needs at least ${p.minItems} item(s)`
    if (p.maxItems != null && v.length > p.maxItems) return `${key} takes at most ${p.maxItems} items`
    for (const item of v) { const e = checkValue(`${key} item`, item, p.items); if (e) return e }
  }
  return null
}

/**
 * Validate tool arguments against the tool's schema. Returns an error message or null.
 * @param {string} name @param {unknown} args
 */
export function validateArgs(name, args) {
  const schema = DEF.get(name)
  if (!schema) return `Unknown tool ${name}.`
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'Tool arguments must be a JSON object.'
  /** @type {Record<string, unknown>} */
  const given = /** @type {Record<string, unknown>} */ (args)
  /** @type {Record<string, SchemaProp>} */
  const props = schema.properties
  for (const k of Object.keys(given)) if (!Object.hasOwn(props, k)) return `Unknown argument "${k}" for ${name}.`
  for (const k of schema.required) if (given[k] === undefined) return `${name} needs "${k}".`
  for (const [k, v] of Object.entries(given)) {
    if (v === undefined || v === null) continue
    const e = checkValue(k, v, props[k])
    if (e) return e
  }
  return null
}

/** @type {Record<string, string>} */
const PROBS_FROM = { market: 'bookmaker prices (margin removed)', model: 'BetPredict model', seeded: 'retired placeholder (not a forecast)' }
/** @type {Record<string, string>} */
const OUTCOME = { home: 'home win', draw: 'draw', away: 'away win' }

/** @typedef {{ m: ToolMatch, sport: string }} Located a match and its sport */
/** All matches on a slate with their sport. @param {ToolSlate | null | undefined} slate @returns {Located[]} */
const matchesOf = (slate) => (slate?.sports || []).flatMap((s) => s.matches.map((m) => ({ m, sport: s.key })))

/** @param {Located} located @param {string} date */
function fixtureView({ m, sport }, date) {
  return {
    match_id: `${date}|${sport}|${m.id}`,
    match: `${m.home} v ${m.away}`,
    sport,
    league: m.league || null,
    kickoff: kickoffText(m),
    status: m.result ? 'settled' : 'open',
    ...(m.result?.score ? { score: m.result.score } : {}),
    predictions: (m.tips || []).filter((t) => !t.retired).length,
    ...expertView(m),
  }
}

/**
 * Expert sources on a match and how they agree on the result (agreement, not probability).
 * @param {ToolMatch} m
 */
function expertView(m) {
  const c = buildConsensus(m)
  return { expert_sources: expertSources(m), agreement: c.n ? `${c.status}${c.outcome ? `, ${c.counts[c.outcome]} of ${c.n}` : ''}` : 'none' }
}
const expertSources = (/** @type {ToolMatch} */ m) => new Set((m.tips || []).filter((t) => !t.retired && sourceKind(t.source) === 'expert').map((t) => t.source)).size

/**
 * The slate for `date`: the current one, a retained day, or one of the next days saved ahead.
 * @param {ToolState} state @param {string | undefined} date @returns {ToolSlate | null}
 */
function slateFor(state, date) {
  if (date === state.slate?.slateDate) return state.slate
  return [...(state.retained?.slates || []), ...(state.retained?.ahead || [])].find((s) => s?.slateDate === date) ?? null
}

/**
 * Find one match on the slate by id ("date|sport|id"), by "Home v Away" (either order), or by
 * one team's name. Returns { m, sport } or { error } (unknown, or several matches fit).
 * Before 2026-12-14 only one team's listed name worked: "Espanyol v Celta Vigo", the fixture
 * as shown, and "Tottenham" for "Spurs" were "No match".
 * @param {ToolSlate} slate @param {string} text @param {ToolState | null} [state]
 * @returns {Located | { error: string, candidates?: Array<ReturnType<typeof fixtureView>> }}
 */
function resolveMatch(slate, text, state = null) {
  const all = matchesOf(slate)
  const parts = text.split('|')
  if (parts.length === 3) {
    // An id from get_fixtures names its day: another day's match is found on that day's slate.
    const day = parts[0] === slate.slateDate ? slate : state ? slateFor(state, parts[0]) : null
    const hit = day && matchesOf(day).find(({ m, sport }) => sport === parts[1] && m.id === parts[2])
    return hit || { error: `No match with id ${text} on the ${parts[0]} slate. Use get_fixtures.` }
  }
  if (!normName(text)) return { error: 'Give a team name or a match id.' }
  const found = all.filter(({ m }) => matchFitsName(m, text))
  if (!found.length) return { error: `No match on the ${slate.slateDate} slate involves "${text}".` }
  if (found.length > 1) return { error: `"${text}" fits ${found.length} matches; ask the user which one, or use a match id.`, candidates: found.slice(0, 5).map((f) => fixtureView(f, slate.slateDate)) }
  return found[0]
}

const signInRequired = { error: 'sign_in_required', message: 'Saved accumulators belong to an account. Ask the user to sign in (the Sign in button at the top), then try again.' }
const record = (/** @type {SourceRecord | null | undefined} */ r) => (r ? { won: r.won, lost: r.lost, void: r.void, settled: r.n, hit_rate: r.accuracy != null ? `${r.accuracy}%` : null, small_sample: r.n < 30 } : null)

/**
 * Run one tool. `state` = { slate, slip, sources, stats?, retained?: { dates, slates },
 * user?, getDb? }; tools that change the slip replace state.slip and set state.changed.
 * Resolves to a JSON-serialisable result; failures are { error } results, never throws
 * for bad input.
 */
/**
 * The statistics part of get_match_statistics (B12): the provider's data, or why there is none.
 * @param {ToolMatch} m @param {string} sport @param {string | null | undefined} status
 */
function statsView(m, sport, status) {
  const s = m.stats
  if (!s) {
    const why = sport !== 'football' ? 'statistics are collected for football only'
      : status == null || status === 'not_configured' || status === 'disabled' ? 'no statistics provider is configured'
        : 'the statistics provider does not cover this match'
    return { league_table: `unavailable: ${why}`, form: `unavailable: ${why}`, head_to_head: `unavailable: ${why}` }
  }
  const trend = (/** @type {TrendCounts} */ c) => ({ games: c.games, over_2_5_goals: c.over25, both_teams_scored: c.btts, clean_sheets: c.cleanSheets })
  const side = (/** @type {StatsSide} */ x) => ({
    team: x.team,
    table: x.table ? { position: x.table.position, of: x.table.tableSize, played: x.table.played, points: x.table.points, goals_for: x.table.goalsFor, goals_against: x.table.goalsAgainst } : 'unavailable (no league table, e.g. a cup)',
    last_5: x.form ? { results_newest_first: x.form.games.map((g) => `${g.result} ${g.venue === 'H' ? 'v' : '@'} ${g.opponent} ${g.goalsFor}-${g.goalsAgainst}`), goals_for: x.form.goalsFor, goals_against: x.form.goalsAgainst } : 'unavailable: no results this season',
    ...(x.trends ? { goal_counts_this_season: { all_games: trend(x.trends.all), same_venue: x.trends.venue && trend(x.trends.venue), days_since_last_game: x.trends.rest } } : {}),
  })
  return {
    statistics_source: `${s.provider}, ${s.competition.name}, retrieved ${s.retrievedAt}; form and head-to-head cover this season in this competition only`,
    league_table_and_form: { home: side(s.home), away: side(s.away) },
    head_to_head: s.h2h ? { meetings_this_season: s.h2h.matches, home_wins: s.h2h.homeWins, draws: s.h2h.draws, away_wins: s.h2h.awayWins } : 'unavailable',
  }
}

/**
 * A tool's result, sent to the model as JSON: one of the shapes the tools return, typed as every
 * field any of them can carry, each optional. Derived from the tools, so it cannot drift.
 * @template U
 * @typedef {{ [K in U extends unknown ? keyof U : never]?: U extends unknown ? (K extends keyof U ? U[K] : never) : never }} AnyOf
 */
/** @typedef {AnyOf<Awaited<ReturnType<typeof callTool>>>} ToolResult */

/**
 * Run one assistant tool against the slate and the slip in `state`.
 * @param {string} name @param {unknown} args @param {ToolState} state
 * @returns {Promise<ToolResult>}
 */
export async function runTool(name, args, state) {
  return callTool(name, args, state)
}

/** @param {string} name @param {unknown} args @param {ToolState} state */
async function callTool(name, args, state) {
  const invalid = validateArgs(name, args)
  if (invalid) return { error: invalid }
  const { slate } = state
  const a = /** @type {ToolArgs} */ (args)
  const filters = {
    sport: typeof a.sport === 'string' ? a.sport : undefined,
    market: a.market && MARKETS.includes(a.market) ? a.market : 'any',
    team: typeof a.team === 'string' ? a.team : undefined,
    minProb: Number.isFinite(a.min_prob) ? a.min_prob : undefined,
    agreement: a.agreement === 'expert' || a.agreement === 'agree' ? a.agreement : 'any',
    // Never a match that has kicked off: the picks are made before the game.
    now: state.now ?? new Date(),
  }
  const noSlate = () => ({ error: 'No prediction slate is available.' })
  const needSlate = () => (slate ? null : noSlate())
  // The day to take selections from (2026-12-14: asked for tomorrow's accumulator, the tools
  // could only offer today's matches and the model gave up after 11 calls).
  const day = a.date && a.date !== slate?.slateDate ? slateFor(state, a.date) : slate
  const needDay = () => (a.date && !day ? { error: `There is no slate for ${a.date}: selections come from the current slate, the retained days, or tomorrow and the day after once published.` } : needSlate())
  // A selection id starts with its day: found on that day's slate.
  const selectionOn = (/** @type {unknown} */ id) => findSelection((typeof id === 'string' && slateFor(state, id.split('|')[0])) || slate, id)
  /**
   * Apply a change to the slip. The result also names the remarks some tools add to it (a note,
   * what was removed or loaded), so the tool result type keeps them.
   * @param {SlipLeg[]} legs @param {Partial<ToolSlip>} [extra]
   * @returns {{ ok: boolean, accumulator: ReturnType<typeof slipView>, note?: string, removed?: string, loaded?: string }}
   */
  const change = (legs, extra = {}) => {
    // A price for the whole bet belongs to its exact selections (iteration 158).
    const keys = (/** @type {typeof legs} */ ls) => ls.map((l) => l.key).join()
    const totalOdds = keys(legs) === keys(state.slip.legs) ? state.slip.totalOdds ?? null : null
    state.slip = { ...state.slip, totalOdds, legs, ...extra }
    state.changed = true
    return { ok: true, accumulator: slipView(state.slip, state.sources) }
  }
  const position = (/** @type {number | undefined} */ p) => (p !== undefined && Number.isInteger(p) && p >= 1 && p <= state.slip.legs.length ? p - 1 : null)

  switch (name) {
    case 'find_selections': {
      const miss = needDay()
      if (miss || !day) return miss ?? noSlate()
      const limit = Math.min(25, Math.max(1, typeof a.limit === 'number' && Number.isInteger(a.limit) ? a.limit : 10))
      const all = findSelections(day, filters)
      return { total: all.length, selections: all.slice(0, limit).map((o) => selectionView(o, state.sources)) }
    }
    case 'get_match_options': {
      const miss = needDay()
      if (miss || !day) return miss ?? noSlate()
      if (!normName(a.team)) return { error: 'Give a team name.' }
      const found = day.sports.flatMap((s) => s.matches.filter((m) => matchFitsName(m, a.team)).map((m) => ({ m, sport: s.key })))
      if (!found.length) return { error: `No match on the ${day.slateDate} slate involves "${a.team}".` }
      return {
        matches: found.slice(0, 3).map(({ m, sport }) => ({
          match: `${m.home} v ${m.away}`, sport, kickoff: kickoffText(m), settled: Boolean(m.result),
          ...(!m.result && hasStarted(m, filters.now, day.slateDate) ? { started: true } : {}),
          options: m.result || hasStarted(m, filters.now, day.slateDate) ? [] : dedupeByOutcome(selectionOptions(m, sport, day.slateDate)).map((o) => selectionView(o, state.sources)),
        })),
      }
    }
    case 'build_accumulator': {
      const miss = needDay()
      if (miss || !day) return miss ?? noSlate()
      const out = autoBuild(day, {
        ...filters,
        legs: a.legs,
        risk: a.risk !== undefined && Object.hasOwn(RISK_TIERS, a.risk) ? a.risk : undefined,
        minTotalOdds: Number.isFinite(a.min_total_odds) ? a.min_total_odds : undefined,
        maxTotalOdds: Number.isFinite(a.max_total_odds) ? a.max_total_odds : undefined,
      })
      if (out.error) return { error: out.error, matches_available: out.available, accumulator_unchanged: true }
      const done = change(out.legs.map(strip))
      return out.unestimated
        ? { ...done, note: 'Built from the picks most expert sources back: no estimated chance or price is available for these selections, so the combined chance and odds are unknown. Say so; never give a chance or odds for this accumulator.' }
        : done
    }
    case 'add_selection': {
      const o = selectionOn(a.selection_id)
      if (!o) return { error: 'Unknown selection id. Use find_selections or get_match_options to get one.' }
      if (hasStarted(o, filters.now)) return { error: `${o.home} v ${o.away} has already kicked off, so it cannot be added. Use find_selections for matches still to play.` }
      if (state.slip.legs.length >= MAX_LEGS) return { error: `An accumulator can have at most ${MAX_LEGS} selections.` }
      if (state.slip.legs.some((l) => l.key === o.key)) return { error: 'That selection is already in the accumulator.' }
      const same = state.slip.legs.some((l) => matchKey(l) === matchKey(o))
      const res = change([...state.slip.legs, strip(o)])
      return same ? { ...res, note: 'This match already had a selection; same-match selections are linked.' } : res
    }
    case 'remove_selection': {
      if (!state.slip.legs.length) return { error: 'The accumulator is empty.' }
      let i = position(a.position)
      if (a.weakest) {
        i = state.slip.legs.reduce((w, l, j, arr) => ((l.prob ?? 1) < (arr[w].prob ?? 1) ? j : w), 0)
      }
      if (i == null) return { error: `Position must be between 1 and ${state.slip.legs.length}.` }
      const removed = state.slip.legs[i]
      return { removed: `${removed.home} v ${removed.away}: ${removed.market} ${removed.pick}`, ...change(state.slip.legs.filter((_, j) => j !== i)) }
    }
    case 'replace_selection': {
      const i = position(a.position)
      if (i == null) return { error: `Position must be between 1 and ${state.slip.legs.length}.` }
      const o = selectionOn(a.selection_id)
      if (!o) return { error: 'Unknown selection id. Use find_selections or get_match_options to get one.' }
      if (hasStarted(o, filters.now)) return { error: `${o.home} v ${o.away} has already kicked off, so it cannot be added. Use find_selections for matches still to play.` }
      if (state.slip.legs.some((l, j) => j !== i && l.key === o.key)) return { error: 'That selection is already in the accumulator.' }
      return change(state.slip.legs.map((l, j) => (j === i ? strip(o) : l)))
    }
    case 'set_stake': {
      if (!isValidStake(a.stake)) return { error: 'The stake must be a positive amount up to 1,000,000.' }
      return change(state.slip.legs, { stake: a.stake, ...(a.currency !== undefined && CURRENCIES.includes(a.currency) ? { currency: a.currency } : {}) })
    }
    case 'get_fixtures': {
      const dates = state.retained?.dates ?? (slate ? [slate.slateDate] : [])
      const date = a.date ?? slate?.slateDate
      if (!date) return { error: 'No prediction slate is available.' }
      const day = slateFor(state, date)
      if (!day) {
        const reason = !dates.length ? 'No slates are retained.'
          : date > dates[0] ? `There is no slate for ${date} yet: slates are published daily, the latest is ${dates[0]}.`
            : `There is no slate for ${date}: the retained window is ${dates.at(-1)} to ${dates[0]}.`
        return { date, total: 0, fixtures: [], reason }
      }
      const status = a.status ?? 'all'
      const inSport = matchesOf(day).filter(({ sport }) => !a.sport || sport === a.sport)
      const rows = inSport.filter(({ m }) => status === 'all' || (status === 'settled') === Boolean(m.result))
      if (a.sort === 'experts') rows.sort((x, y) => expertSources(y.m) - expertSources(x.m) || (x.m.kickoff || '').localeCompare(y.m.kickoff || ''))
      const limit = a.limit ?? 20
      const settled = inSport.filter(({ m }) => m.result).length
      return {
        date, total: rows.length, counts: { open: inSport.length - settled, settled },
        fixtures: rows.slice(0, limit).map((r) => fixtureView(r, date)),
        ...(rows.length ? {} : { reason: `No ${status === 'all' ? '' : `${status} `}fixtures${a.sport ? ` for ${a.sport}` : ''} on the ${date} slate.` }),
      }
    }
    case 'get_match_predictions': {
      if (!slate) return noSlate()
      const hit = resolveMatch(slate, String(a.match), state)
      if ('error' in hit) return hit
      const { m } = hit
      const rho = state.stats?.dependence?.rho ?? null
      const c = buildConsensus(m, { rho })
      const cp = consensusProbability(m, c, state.stats?.consensusModel, rho)
      const pct = (/** @type {number} */ p) => `${Math.round(p * 1000) / 10}%`
      return {
        match: `${m.home} v ${m.away}`,
        predictions: (m.tips || []).filter((t) => !t.retired).map((t) => ({
          provider: nameOf(t.source, state.sources), kind: sourceKind(t.source), market: t.market, pick: t.pick,
          odds: t.odds ?? null, odds_kind: PRICE[t.oddsKind ?? ''] ?? 'none', ...(t.confidence != null ? { confidence: `${t.confidence}/5 as stated by the provider` } : {}),
        })),
        expert_consensus: {
          experts: c.n,
          counts: { home_win: c.counts.home, draw: c.counts.draw, away_win: c.counts.away },
          leading: c.outcome ? OUTCOME[c.outcome] : null,
          agreement: c.agreement != null ? `${Math.round(c.agreement * 100)}%` : null,
          status: c.status,
          independent_sources: c.independentSources ?? (c.n >= 2 ? 'not measured: too few matches that two sources both picked' : null),
          note: 'agreement, not probability: the share of expert sources picking the same outcome, not the chance it happens',
        },
        consensus_probability: cp
          ? {
            ...Object.fromEntries(Object.entries(cp.prob).map(([k, p]) => [`${OUTCOME[k].replace(/ /g, '_')}`, pct(p)])),
            market_alone: Object.fromEntries(Object.entries(cp.prior).map(([k, p]) => [`${OUTCOME[k].replace(/ /g, '_')}`, pct(p)])),
            basis: `the de-margined market updated by ${cp.n} expert pick${cp.n === 1 ? '' : 's'}, each weighted by its settled record and pulled toward the bookmaker favourite's hit rate (${pct(cp.favouriteRate)} over ${cp.favouriteN} matches); ${cp.assumedDependent ? 'source dependence is not measured, so the picks count as one' : `the picks count as ${Math.round(cp.nEff * 10) / 10} independent ones`}. An estimate, not a guarantee.`,
          }
          : 'not available: it needs a bookmaker price for this match, an expert match-result pick, and enough settled priced matches to measure how often the favourite wins',
        bookmaker_market_favours: c.market ? OUTCOME[c.market] : null,
        model_favours: c.model ? OUTCOME[c.model] : null,
      }
    }
    case 'get_match_statistics': {
      if (!slate) return noSlate()
      const hit = resolveMatch(slate, String(a.match), state)
      if ('error' in hit) return hit
      const { m, sport } = hit
      const providers = [...new Set((m.tips || []).filter((t) => !t.retired).map((t) => t.source))]
      const bySourceSport = state.stats?.predictions?.bySourceSport ?? {}
      return {
        match: `${m.home} v ${m.away}`, sport, league: m.league || null, kickoff: kickoffText(m),
        result: m.result?.score ?? null,
        probabilities: m.probs ? { home_win: pct(m.probs.home), draw: m.probs.draw != null ? pct(m.probs.draw) : null, away_win: pct(m.probs.away), source: PROBS_FROM[probsSourceOf(m) ?? ''] ?? 'unknown' } : 'unavailable: no probability strip for this match',
        goal_model: m.goals && Number.isFinite(m.goals.lambda)
          ? { expected_home_goals: Math.round(m.goals.lambda * 100) / 100, expected_away_goals: Math.round(m.goals.mu * 100) / 100, totals_from_market: m.goals.totalsAssumed === false }
          : 'unavailable: no bookmaker prices to fit a goal model',
        provider_records_on_this_sport: providers.map((s) => ({ provider: nameOf(s, state.sources), record: record(s != null ? bySourceSport[s]?.[sport] : undefined) ?? 'no settled predictions in the window' })),
        record_window_days: state.stats?.windowDays ?? null,
        record_days_with_graded_picks: state.stats?.settledDays ?? null,
        ...statsView(m, sport, slate.statsMeta?.status),
        injuries: 'unavailable: BetPredict does not collect team news or injuries',
      }
    }
    case 'calculate_accumulator': {
      let legs = state.slip.legs
      if (a.selection_ids) {
        if (!slate) return noSlate()
        const found = a.selection_ids.map((id) => selectionOn(id))
        const bad = a.selection_ids.filter((_, i) => !found[i])
        if (bad.length) return { error: `Unknown selection id(s): ${bad.join(', ')}. Use find_selections or get_match_options.` }
        legs = found.map((o) => strip(/** @type {NonNullable<typeof o>} */ (o)))
      }
      if (!legs.length) return { error: 'No selections: give selection_ids or build an accumulator first.' }
      const slip = { legs, stake: a.stake ?? state.slip.stake, currency: state.slip.currency, totalOdds: legs === state.slip.legs ? state.slip.totalOdds ?? null : null }
      return { calculation: slipView(slip, state.sources), accumulator_unchanged: true }
    }
    case 'save_accumulator': {
      if (!state.user || !state.getDb) return signInRequired
      if (!state.slip.legs.length) return { error: 'The accumulator is empty; build one first.' }
      try {
        const saved = await (await state.getDb()).saveAccumulator(state.user.id, { ...state.slip, name: a.name ?? state.slip.name ?? '' })
        return { ok: true, id: saved.id, name: saved.name || '(no name)', categories: categories(saved) }
      } catch (e) {
        if (e instanceof DbError && e.code === 'limit') return { error: e.message }
        throw e
      }
    }
    case 'list_saved_accumulators': {
      if (!state.user || !state.getDb) return signInRequired
      const list = await (await state.getDb()).listAccumulators(state.user.id, 20)
      return {
        total: list.length,
        accumulators: list.map((x) => {
          const s = slipSummary(x)
          return { id: x.id, name: x.name || '(no name)', legs: s.legs, combined_odds: s.combinedOdds, placed: Boolean(x.placedAt), saved_at: x.updatedAt ?? x.createdAt }
        }),
      }
    }
    case 'load_saved_accumulator': {
      if (!state.user || !state.getDb) return signInRequired
      const x = await (await state.getDb()).getAccumulator(state.user.id, String(a.id))
      if (!x) return { error: `No saved accumulator with id ${a.id}. Use list_saved_accumulators.` }
      const clean = sanitizeSlip(x)
      return { loaded: x.name || '(no name)', ...change(clean.legs, { stake: clean.stake, currency: clean.currency, totalOdds: clean.totalOdds ?? null }) }
    }
    case 'get_accumulator':
      return { accumulator: slipView(state.slip, state.sources) }
    case 'clear_accumulator':
      return change([])
    default:
      return { error: `Unknown tool ${name}.` }
  }
}
