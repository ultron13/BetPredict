/**
 * Tools the assistant calls to read the slate and change the user's accumulator.
 *
 * The server owns every number: the model picks tools and arguments, and each tool
 * reads the real slate (shared/slip.mjs) and returns structured JSON. The slip lives
 * in the browser and arrives with each request; tools return the new version.
 */
import {
  findSelections, findSelection, selectionOptions, autoBuild, slipSummary, legOdds, isValidStake,
  CURRENCIES, MARKET_FILTERS, MAX_LEGS, RISK_MIN_PROB, matchKey,
} from '../shared/slip.mjs'
import { normName } from '../shared/predictions.mjs'
import { probFromLabel } from '../shared/accumulators.mjs'

const MARKETS = Object.keys(MARKET_FILTERS)
const fn = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
})
const filterProps = {
  sport: { type: 'string', description: 'Sport key, e.g. football, basketball, ice-hockey. Omit for all sports.' },
  market: { type: 'string', enum: MARKETS, description: 'Market type. "any" mixes markets.' },
  team: { type: 'string', description: 'Only matches involving this team (partial name).' },
  min_prob: { type: 'number', description: 'Lowest estimated chance per leg, 0-1.' },
  agreement: { type: 'string', enum: ['any', 'expert', 'agree'], description: '"expert": backed by at least one expert source; "agree": expert sources and the model agree.' },
}

export const TOOL_DEFS = [
  fn('find_selections', 'Search open selections on the current slate, best first. Use before adding a specific selection.', {
    ...filterProps, limit: { type: 'integer', minimum: 1, maximum: 25 },
  }),
  fn('get_match_options', 'List every selection available for the match(es) of one team.', {
    team: { type: 'string' },
  }, ['team']),
  fn('build_accumulator', "Replace the user's accumulator with a new one built by fixed rules from the slate (one leg per match).", {
    legs: { type: 'integer', minimum: 1, maximum: MAX_LEGS },
    risk: { type: 'string', enum: Object.keys(RISK_MIN_PROB), description: 'conservative: legs ≥65% estimated chance; balanced ≥55%; bold ≥45%.' },
    ...filterProps,
    min_total_odds: { type: 'number' },
    max_total_odds: { type: 'number' },
  }, ['legs']),
  fn('add_selection', "Add a selection to the user's accumulator by its id from find_selections or get_match_options.", {
    selection_id: { type: 'string' },
  }, ['selection_id']),
  fn('remove_selection', 'Remove a leg by its 1-based position, or the weakest leg (lowest estimated chance).', {
    position: { type: 'integer', minimum: 1 },
    weakest: { type: 'boolean' },
  }),
  fn('replace_selection', 'Replace the leg at a 1-based position with another selection id.', {
    position: { type: 'integer', minimum: 1 },
    selection_id: { type: 'string' },
  }, ['position', 'selection_id']),
  fn('set_stake', 'Set the stake the user gave, to calculate potential returns. Never choose a stake yourself.', {
    stake: { type: 'number' },
    currency: { type: 'string', enum: CURRENCIES.filter(Boolean), description: 'Currency symbol if the user stated one, e.g. "R" for rand.' },
  }, ['stake']),
  fn('get_accumulator', "Show the user's current accumulator with odds, returns and estimated chance."),
  fn('clear_accumulator', "Remove every leg from the user's accumulator."),
]

const pct = (p) => (Number.isFinite(p) ? `${Math.round(p * 100)}%` : 'unknown')
const nameOf = (id, sources) => sources?.[id]?.name || (id === 'model' ? 'BetPredict Model' : id)
const PRICE = { bookmaker: 'bookmaker average', quoted: 'quoted by source', 'model-fair': 'model fair price', estimate: 'estimate (1 ÷ chance)' }

/** Compact selection for a tool result. */
export function selectionView(o, sources) {
  return {
    id: o.key,
    match: `${o.home} v ${o.away}`,
    sport: o.sport,
    kickoff: o.kickoff || 'not listed',
    market: o.market,
    pick: o.pick,
    estimated_chance: pct(o.prob),
    chance_from: o.probFrom ? probFromLabel(o.probFrom) : null,
    odds: o.odds,
    odds_kind: PRICE[o.oddsKind] ?? 'none',
    backed_by: o.backers.length ? o.backers.map((b) => nameOf(b, sources)) : ['derived from the probability strip'],
  }
}

/** The slip as the model sees it. */
export function slipView(slip, sources) {
  const s = slipSummary(slip)
  return {
    legs: slip.legs.map((l, i) => {
      const u = l.userOdds != null && l.userOdds === legOdds(l)
      return { position: i + 1, ...selectionView(l, sources), odds: legOdds(l), odds_kind: u ? "user's own bookmaker price" : PRICE[l.oddsKind] ?? 'none' }
    }),
    combined_odds: s.combinedOdds,
    estimated_chance_all_win: s.chance != null ? `${(s.chance * 100).toPrecision(2)}%` : 'unknown',
    chance_band: s.riskBand ?? 'unknown',
    one_in: s.oneInN,
    chance_method: s.chanceMethod === 'joint' ? 'same-match legs combined on the match score matrix; other matches independent' : s.chanceMethod === 'independent' ? 'legs assumed independent' : null,
    chance_implied_by_prices: s.impliedChance != null ? `${(s.impliedChance * 100).toPrecision(2)}%` : null,
    compounded_bookmaker_margin: s.compoundedMargin != null ? `${(s.compoundedMargin * 100).toFixed(1)}% (assuming ${s.marginPerLeg * 100}% per leg)` : null,
    stake: s.stake != null ? `${slip.currency || ''}${s.stake}` : null,
    potential_return: s.returns != null ? `${slip.currency || ''}${s.returns.toFixed(2)}` : null,
    warnings: s.warnings.map((w) => w.text),
  }
}

const strip = (o) => {
  const { group: _g, ...rest } = o
  return rest
}

/**
 * Run one tool. `state` = { slate, slip, sources }; tools that change the slip
 * replace state.slip and set state.changed. Returns a JSON-serialisable result.
 */
export function runTool(name, args, state) {
  const { slate } = state
  const a = args && typeof args === 'object' ? args : {}
  const filters = {
    sport: typeof a.sport === 'string' ? a.sport : undefined,
    market: MARKETS.includes(a.market) ? a.market : 'any',
    team: typeof a.team === 'string' ? a.team : undefined,
    minProb: Number.isFinite(a.min_prob) ? a.min_prob : undefined,
    agreement: ['expert', 'agree'].includes(a.agreement) ? a.agreement : 'any',
  }
  const needSlate = () => (slate ? null : { error: 'No prediction slate is available.' })
  const change = (legs, extra = {}) => {
    state.slip = { ...state.slip, legs, ...extra }
    state.changed = true
    return { ok: true, accumulator: slipView(state.slip, state.sources) }
  }
  const position = (p) => (Number.isInteger(p) && p >= 1 && p <= state.slip.legs.length ? p - 1 : null)

  switch (name) {
    case 'find_selections': {
      if (needSlate()) return needSlate()
      const limit = Math.min(25, Math.max(1, Number.isInteger(a.limit) ? a.limit : 10))
      const all = findSelections(slate, filters)
      return { total: all.length, selections: all.slice(0, limit).map((o) => selectionView(o, state.sources)) }
    }
    case 'get_match_options': {
      if (needSlate()) return needSlate()
      const t = normName(a.team)
      if (!t) return { error: 'Give a team name.' }
      const found = slate.sports.flatMap((s) => s.matches.filter((m) => normName(m.home).includes(t) || normName(m.away).includes(t)).map((m) => ({ m, sport: s.key })))
      if (!found.length) return { error: `No match on the ${slate.slateDate} slate involves "${a.team}".` }
      return {
        matches: found.slice(0, 3).map(({ m, sport }) => ({
          match: `${m.home} v ${m.away}`, sport, kickoff: m.kickoff || 'not listed', settled: Boolean(m.result),
          options: m.result ? [] : selectionOptions(m, sport, slate.slateDate).map((o) => selectionView(o, state.sources)),
        })),
      }
    }
    case 'build_accumulator': {
      if (needSlate()) return needSlate()
      const out = autoBuild(slate, {
        ...filters,
        legs: a.legs,
        risk: Object.hasOwn(RISK_MIN_PROB, a.risk) ? a.risk : undefined,
        minTotalOdds: Number.isFinite(a.min_total_odds) ? a.min_total_odds : undefined,
        maxTotalOdds: Number.isFinite(a.max_total_odds) ? a.max_total_odds : undefined,
      })
      if (out.error) return { error: out.error, matches_available: out.available, accumulator_unchanged: true }
      return change(out.legs.map(strip))
    }
    case 'add_selection': {
      const o = findSelection(slate, a.selection_id)
      if (!o) return { error: 'Unknown selection id. Use find_selections or get_match_options to get one.' }
      if (state.slip.legs.length >= MAX_LEGS) return { error: `An accumulator can have at most ${MAX_LEGS} legs.` }
      if (state.slip.legs.some((l) => l.key === o.key)) return { error: 'That selection is already in the accumulator.' }
      const same = state.slip.legs.some((l) => matchKey(l) === matchKey(o))
      const res = change([...state.slip.legs, strip(o)])
      return same ? { ...res, note: 'This match already had a leg; same-match legs are linked.' } : res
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
      const o = findSelection(slate, a.selection_id)
      if (!o) return { error: 'Unknown selection id. Use find_selections or get_match_options to get one.' }
      return change(state.slip.legs.map((l, j) => (j === i ? strip(o) : l)))
    }
    case 'set_stake': {
      if (!isValidStake(a.stake)) return { error: 'The stake must be a positive amount up to 1,000,000.' }
      return change(state.slip.legs, { stake: a.stake, ...(CURRENCIES.includes(a.currency) ? { currency: a.currency } : {}) })
    }
    case 'get_accumulator':
      return { accumulator: slipView(state.slip, state.sources) }
    case 'clear_accumulator':
      return change([])
    default:
      return { error: `Unknown tool ${name}.` }
  }
}
