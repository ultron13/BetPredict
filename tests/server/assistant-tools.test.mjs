// B6: the assistant's data and account tools (TEST.md AI-TOOL-01..10).
import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { TOOL_DEFS, TOOL_NAMES, runTool, validateArgs, slipView } from '../../server/slip-tools.mjs'
import { createAssistant } from '../../server/assistant.mjs'
import { createApp } from '../../server/app.mjs'
import { computeStats } from '../../scripts/lib/stats.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { slipSummary } from '../../shared/slip.mjs'
import { findSelection } from '../../shared/selections.mjs'
import { tip, match, slate } from '../fixtures.mjs'
import { STEP_TEXT } from '../../src/lib/assistant.js'

const D = '2026-12-04'
const PREV = '2026-12-03'
const key = (m, market, pick, d = D) => `${d}|football|${m}|${market}|${pick}`

function today() {
  return slate(D, [
    { key: 'football', name: 'Football', matches: [
      match({
        id: 'ars-che', home: 'Arsenal', away: 'Chelsea', league: 'Premier League', kickoff: '15:00',
        probs: { home: 0.5, draw: 0.25, away: 0.25 }, probsSource: 'market',
        goals: { lambda: 1.6, mu: 1.1, rho: -0.05, totalsAssumed: false },
        tips: [
          tip('sm', 'Match Result', 'Arsenal to win'),
          tip('sk', 'Match Result', 'Arsenal to win'),
          tip('fw', 'Match Result', 'Arsenal to win', { odds: 2.1, oddsKind: 'quoted', confidence: 4 }),
          tip('model', 'Match Result', 'Arsenal to win', { prob: 0.5, odds: 2, oddsKind: 'model-fair' }),
          tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 1.95, oddsKind: 'bookmaker' }),
          tip('model', 'Total Goals', 'Over 2.5', { prob: 0.55, odds: 1.82, oddsKind: 'model-fair' }),
        ],
      }),
      match({ id: 'lee-hul', home: 'Leeds', away: 'Hull', probs: null, probsSource: null, tips: [tip('sm', 'Match Result', 'Draw')] }),
      match({ id: 'ars-u21', home: 'Arsenal U21', away: 'Spurs U21', tips: [] }),
    ] },
    { key: 'basketball', name: 'Basketball', matches: [match({ id: 'bos-nyk', sport: 'basketball', home: 'Celtics', away: 'Knicks', probs: { home: 0.6, draw: null, away: 0.4 }, tips: [] })] },
  ])
}
function yesterday() {
  // Settled: SportsMole right, Sportskeeda wrong (gives each a football record).
  return slate(PREV, [{ key: 'football', name: 'Football', matches: [match({
    id: 'old', home: 'Oldtown', away: 'Newtown',
    tips: [tip('sm', 'Match Result', 'Oldtown to win'), tip('sk', 'Match Result', 'Newtown to win')],
    result: { status: 'won', score: '2-0', tip: { source: 'sm', market: 'Match Result' }, tipResults: ['won', 'lost'] },
  })] }])
}
function state(over = {}) {
  const s = today()
  const slates = [s, yesterday()]
  return {
    slate: s, slip: { legs: [], stake: null, currency: '' }, sources: s.sources, changed: false,
    stats: computeStats(slates, new Date(`${D}T20:00:00Z`)), retained: { dates: [D, PREV], slates }, ...over,
  }
}

describe('schemas (AI-TOOL-08, AI-TOOL-09)', () => {
  it('every tool is strict, listed once, and its schema is what is enforced', () => {
    expect(new Set(TOOL_NAMES).size).toBe(TOOL_DEFS.length)
    for (const t of TOOL_DEFS) {
      expect(t.function.parameters).toMatchObject({ type: 'object', additionalProperties: false })
      for (const r of t.function.parameters.required) expect(t.function.parameters.properties).toHaveProperty(r)
    }
    for (const n of ['get_fixtures', 'get_match_predictions', 'get_match_statistics', 'calculate_accumulator', 'save_accumulator', 'list_saved_accumulators', 'load_saved_accumulator']) expect(TOOL_NAMES).toContain(n)
  })
  it('every tool has a step label for the chat panel', () => {
    expect(TOOL_NAMES.filter((n) => !STEP_TEXT[n])).toEqual([])
  })
  it('unknown tools, unknown arguments, wrong types, enums and ranges are structured errors', async () => {
    const st = state()
    /** @type {Array<[string, unknown, string]>} */
    const cases = [
      ['place_bet', {}, 'Unknown tool place_bet.'],
      ['get_fixtures', [], 'Tool arguments must be a JSON object.'],
      ['get_fixtures', { day: 'today' }, 'Unknown argument "day" for get_fixtures.'],
      ['get_fixtures', { date: '4 Dec' }, 'date has the wrong format'],
      ['get_fixtures', { limit: 0 }, 'limit must be at least 1'],
      ['get_fixtures', { limit: 2.5 }, 'limit must be a whole number'],
      ['get_fixtures', { status: 'live' }, 'status must be one of all, open, settled'],
      ['find_selections', { min_prob: '0.6' }, 'min_prob must be a number'],
      ['build_accumulator', { legs: 31 }, 'legs must be at most 30'],
      ['build_accumulator', {}, 'build_accumulator needs "legs".'],
      ['calculate_accumulator', { selection_ids: [] }, 'selection_ids needs at least 1 item(s)'],
      ['calculate_accumulator', { selection_ids: [3] }, 'selection_ids item must be a string'],
      ['calculate_accumulator', { stake: 0 }, 'stake must be at least 0.01'],
      ['save_accumulator', { name: 'x'.repeat(61) }, 'name must be at most 60 characters'],
      ['remove_selection', { weakest: 'yes' }, 'weakest must be a boolean'],
    ]
    for (const [name, args, msg] of cases) expect([name, await runTool(name, args, st)]).toEqual([name, { error: msg }])
    expect(st.changed).toBe(false)
    expect(validateArgs('get_fixtures', { date: null })).toBeNull() // null means "not given"
  })
})

describe('get_fixtures (AI-TOOL-01)', () => {
  it('lists only the slate\'s fixtures for the date, sport and status', async () => {
    const st = state()
    const all = await runTool('get_fixtures', {}, st)
    expect(all).toMatchObject({ date: D, total: 4, counts: { open: 4, settled: 0 } })
    expect(all.fixtures[0]).toEqual({ match_id: `${D}|football|ars-che`, match: 'Arsenal v Chelsea', sport: 'football', league: 'Premier League', kickoff: '15:00 (as listed by the source; time zone not stated)', status: 'open', predictions: 6, expert_sources: 3, agreement: 'unanimous, 3 of 3' })
    expect((await runTool('get_fixtures', { sport: 'basketball' }, st)).fixtures.map((f) => f.match)).toEqual(['Celtics v Knicks'])
    expect(await runTool('get_fixtures', { limit: 2, sport: 'football' }, st)).toMatchObject({ total: 3, counts: { open: 3, settled: 0 }, fixtures: [{}, {}] })
    const prev = await runTool('get_fixtures', { date: PREV, status: 'settled' }, st)
    expect(prev.fixtures).toEqual([expect.objectContaining({ match: 'Oldtown v Newtown', status: 'settled', score: '2-0' })])
    expect((await runTool('get_fixtures', { date: PREV, status: 'open' }, st))).toEqual({ date: PREV, total: 0, counts: { open: 0, settled: 1 }, fixtures: [], reason: `No open fixtures on the ${PREV} slate.` })
    expect((await runTool('get_fixtures', { sport: 'cricket' }, st)).reason).toBe(`No fixtures for cricket on the ${D} slate.`)
  })
  it('an empty date is an explicit empty result with the reason', async () => {
    const st = state()
    expect(await runTool('get_fixtures', { date: '2026-12-09' }, st)).toEqual({ date: '2026-12-09', total: 0, fixtures: [], reason: `There is no slate for 2026-12-09 yet: slates are published daily, the latest is ${D}.` })
    expect((await runTool('get_fixtures', { date: '2026-10-01' }, st)).reason).toBe(`There is no slate for 2026-10-01: the retained window is ${PREV} to ${D}.`)
    expect((await runTool('get_fixtures', { date: D }, { ...st, retained: undefined })).total).toBe(4) // current slate without an index
    expect((await runTool('get_fixtures', { date: PREV }, { ...st, retained: { dates: [], slates: [] } })).reason).toBe('No slates are retained.')
  })
})

// 2026-12-14: asked about tomorrow, the live assistant said it had no data; an id from
// get_fixtures for another day was not found by the match tools.
describe('get_fixtures over the next days and by expert coverage', () => {
  const NEXT = '2026-12-05'
  const tomorrow = () => slate(NEXT, [{ key: 'football', name: 'Football', matches: [
    match({ id: 'one', home: 'Onetown', away: 'Twotown', kickoff: '12:00', tips: [tip('sm', 'Match Result', 'Onetown to win')] }),
    match({ id: 'many', home: 'Juventus', away: 'Monza', kickoff: '19:45', tips: ['sm', 'sk', 'sa'].map((src) => tip(src, 'Match Result', 'Juventus to win')) }),
  ] }])
  it('reaches tomorrow\'s slate saved ahead, sorts by expert sources, and its ids work in the match tools', async () => {
    const st = state()
    st.retained = { ...st.retained, ahead: [tomorrow()] }
    const out = await runTool('get_fixtures', { date: NEXT, sort: 'experts' }, st)
    expect(out).toMatchObject({ date: NEXT, total: 2 })
    expect(out.fixtures.map((f) => [f.match, f.expert_sources, f.agreement])).toEqual([['Juventus v Monza', 3, 'unanimous, 3 of 3'], ['Onetown v Twotown', 1, 'single, 1 of 1']])
    expect((await runTool('get_fixtures', { date: NEXT }, st)).fixtures[0].match).toBe('Onetown v Twotown') // kick-off order by default
    const preds = await runTool('get_match_predictions', { match: out.fixtures[0].match_id }, st)
    expect(preds).toMatchObject({ match: 'Juventus v Monza', expert_consensus: { experts: 3, status: 'unanimous' } })
    expect(await runTool('get_match_statistics', { match: out.fixtures[0].match_id }, st)).toMatchObject({ match: 'Juventus v Monza' })
    expect((await runTool('get_match_predictions', { match: `${NEXT}|football|nope` }, st)).error).toBe(`No match with id ${NEXT}|football|nope on the ${NEXT} slate. Use get_fixtures.`)
    // A retained past day's id works the same way.
    expect(await runTool('get_match_predictions', { match: `${PREV}|football|old` }, st)).toMatchObject({ match: 'Oldtown v Newtown' })
  })
})

// 2026-12-14: asked for "a 3-leg accumulator from tomorrow's matches", the live assistant
// called tools 11 times on today's slate, then gave an empty reply (502 to the user).
describe('building from another day', () => {
  const NEXT = '2026-12-05'
  const tomorrow = () => slate(NEXT, [{ key: 'football', name: 'Football', matches: ['a', 'b', 'c', 'd'].map((id, i) => match({
    id, home: `Next${id}`, away: `Other${id}`, probs: { home: 0.6 - i * 0.02, draw: 0.2, away: 0.2 + i * 0.02 },
    tips: [tip('model', 'Match Result', `Next${id} to win`, { prob: 0.6 - i * 0.02 })],
  })) }])
  const st = () => { const x = state(); x.retained = { ...x.retained, ahead: [tomorrow()] }; return x }
  it('build_accumulator, find_selections and get_match_options take a date', async () => {
    const s1 = st()
    const built = await runTool('build_accumulator', { legs: 3, date: NEXT }, s1)
    expect(built.ok).toBe(true)
    expect(s1.slip.legs).toHaveLength(3)
    expect(s1.slip.legs.every((l) => l.date === NEXT && l.home.startsWith('Next'))).toBe(true)
    const found = await runTool('find_selections', { date: NEXT, limit: 2 }, st())
    expect(found.total).toBeGreaterThan(0)
    expect(found.selections[0].id.startsWith(`${NEXT}|`)).toBe(true)
    const opts = await runTool('get_match_options', { team: 'Nexta', date: NEXT }, st())
    expect(opts.matches[0].match).toBe('Nexta v Othera')
  })
  it('a selection id from tomorrow is added and priced on tomorrow\'s slate', async () => {
    const s2 = st()
    const { selections } = await runTool('find_selections', { date: NEXT, limit: 1 }, s2)
    const added = await runTool('add_selection', { selection_id: selections[0].id }, s2)
    expect(added.ok).toBe(true)
    expect(s2.slip.legs[0].date).toBe(NEXT)
    const calc = await runTool('calculate_accumulator', { selection_ids: [selections[0].id] }, s2)
    expect(calc.error).toBeUndefined()
  })
  it('with no estimated chances, builds from expert picks and tells the model the chance is unknown', async () => {
    const day = slate(NEXT, [{ key: 'football', name: 'Football', matches: ['p', 'q'].map((id) => match({
      id, home: `Ex${id}`, away: `Opp${id}`, probs: null, tips: [tip('sm', 'Match Result', `Ex${id} to win`), tip('sk', 'Total Goals', 'Over 2.5')],
    })) }])
    const x = state(); x.retained = { ...x.retained, ahead: [day] }
    const out = await runTool('build_accumulator', { legs: 2, date: NEXT }, x)
    expect(out.ok).toBe(true)
    expect(out.note).toMatch(/combined chance and odds are unknown/)
    expect(x.slip.legs.map((l) => l.matchId).sort()).toEqual(['p', 'q'])
  })
  it('a day with no slate is an error, not today\'s matches', async () => {
    const s3 = st()
    const out = await runTool('build_accumulator', { legs: 2, date: '2026-12-09' }, s3)
    expect(out.error).toMatch(/^There is no slate for 2026-12-09/)
    expect(s3.slip.legs).toEqual([])
  })
})

// Live 2026-12-14, 14:39 UTC: find_selections offered Van v Alashkert, under way since 10:30.
describe('matches that have kicked off', () => {
  const started = () => {
    const x = state({ now: new Date(`${D}T15:30:00Z`) })
    Object.assign(x.slate.sports[0].matches[0], { kickoffUtc: `${D}T15:00:00Z` }) // Arsenal v Chelsea, under way
    Object.assign(x.slate.sports[0].matches[1], { kickoffUtc: `${D}T18:00:00Z` }) // Leeds v Hull, later
    return x
  }
  it('are not offered, added or listed with picks', async () => {
    const x = started()
    const found = await runTool('find_selections', { limit: 25 }, x)
    expect(found.selections.some((o) => o.match === 'Arsenal v Chelsea')).toBe(false)
    expect(found.selections.some((o) => o.match === 'Leeds v Hull')).toBe(true)
    const add = await runTool('add_selection', { selection_id: key('ars-che', 'Match Result', 'Arsenal to win') }, x)
    expect(add.error).toBe('Arsenal v Chelsea has already kicked off, so it cannot be added. Use find_selections for matches still to play.')
    expect(x.slip.legs).toEqual([])
    const opts = await runTool('get_match_options', { team: 'Chelsea' }, x)
    expect(opts.matches[0]).toMatchObject({ match: 'Arsenal v Chelsea', started: true, options: [] })
    const built = await runTool('build_accumulator', { legs: 1, market: 'result' }, x)
    expect(x.slip.legs.map((l) => l.matchId)).not.toContain('ars-che')
    expect(built.ok ?? built.error).toBeTruthy()
  })
})

describe('get_match_predictions (AI-TOOL-02)', () => {
  it('A10: the consensus probability and "≈ n independent" when the stats allow them', async () => {
    const stats = { dependence: null, consensusModel: { confusion: {}, favourite: { n: 40, hits: 20, rate: 0.5 } } }
    // Three home picks, ρ unmeasured → they count as one pick at accuracy 0.5:
    // market (0.5, 0.25, 0.25) → 0.25 : 0.0625 : 0.0625 → 66.7 %, 16.7 %, 16.7 %.
    const out = await runTool('get_match_predictions', { match: 'Chelsea' }, state({ stats }))
    expect(out.consensus_probability).toMatchObject({ home_win: '66.7%', draw: '16.7%', away_win: '16.7%', market_alone: { home_win: '50%', draw: '25%', away_win: '25%' } })
    expect(/** @type {{ basis: string }} */ (out.consensus_probability).basis).toContain('source dependence is not measured, so the picks count as one')
    const measured = await runTool('get_match_predictions', { match: 'Chelsea' }, state({ stats: { ...stats, dependence: { rho: 0.5 } } }))
    expect(measured.expert_consensus.independent_sources).toBe(1.5) // 3 / (1 + 2 · 0.5)
    expect(/** @type {{ basis: string }} */ (measured.consensus_probability).basis).toContain('the picks count as 1.5 independent ones')
  })
  it('every tip with its provider, the consensus counts, % and the agreement-not-probability note', async () => {
    const out = await runTool('get_match_predictions', { match: 'Chelsea' }, state())
    expect(out.match).toBe('Arsenal v Chelsea')
    expect(out.predictions).toHaveLength(6)
    expect(out.predictions[2]).toEqual({ provider: 'fw', kind: 'expert', market: 'Match Result', pick: 'Arsenal to win', odds: 2.1, odds_kind: 'quoted by source', confidence: '4/5 as stated by the provider' })
    expect(out.predictions.map((p) => p.kind)).toEqual(['expert', 'expert', 'expert', 'model', 'market', 'model'])
    // Three expert sources, all home: 3 / 3 = 100%. The model and the market are not votes.
    expect(out.expert_consensus).toEqual({
      experts: 3, counts: { home_win: 3, draw: 0, away_win: 0 }, leading: 'home win', agreement: '100%', status: 'unanimous',
      independent_sources: 'not measured: too few matches that two sources both picked',
      note: 'agreement, not probability: the share of expert sources picking the same outcome, not the chance it happens',
    })
    // One settled priced match is far below the 30 needed to measure the favourite's hit rate.
    expect(out.consensus_probability).toMatch(/^not available: it needs a bookmaker price/)
    expect(out).toMatchObject({ bookmaker_market_favours: 'home win', model_favours: 'home win' })
    const byId = await runTool('get_match_predictions', { match: `${D}|football|lee-hul` }, state())
    expect(byId.expert_consensus).toMatchObject({ experts: 1, leading: 'draw', status: 'single' })
  })
})

describe('get_match_statistics (AI-TOOL-03)', () => {
  it('returns only data that exists; form, head-to-head and injuries are unavailable', async () => {
    const out = await runTool('get_match_statistics', { match: 'chelsea' }, state())
    expect(out).toMatchObject({
      match: 'Arsenal v Chelsea', sport: 'football', league: 'Premier League', result: null,
      probabilities: { home_win: '50%', draw: '25%', away_win: '25%', source: 'bookmaker prices (margin removed)' },
      goal_model: { expected_home_goals: 1.6, expected_away_goals: 1.1, totals_from_market: true },
      record_window_days: expect.any(Number),
      league_table: 'unavailable: no statistics provider is configured',
      form: 'unavailable: no statistics provider is configured',
      head_to_head: 'unavailable: no statistics provider is configured',
      injuries: 'unavailable: BetPredict does not collect team news or injuries',
    })
    // The days that hold graded picks, beside the window (2026-12-15).
    expect(out).toHaveProperty('record_days_with_graded_picks')
    // From yesterday's settled match: SportsMole 1 won, Sportskeeda 1 lost; no record for the others.
    expect(out.provider_records_on_this_sport).toEqual([
      { provider: 'SportsMole', record: { won: 1, lost: 0, void: 0, settled: 1, hit_rate: '100%', small_sample: true } },
      { provider: 'Sportskeeda', record: { won: 0, lost: 1, void: 0, settled: 1, hit_rate: '0%', small_sample: true } },
      { provider: 'fw', record: 'no settled predictions in the window' },
      { provider: 'BetPredict Model', record: 'no settled predictions in the window' },
      { provider: 'The Odds API', record: 'no settled predictions in the window' },
    ])
    const bare = await runTool('get_match_statistics', { match: 'Leeds' }, state())
    expect(bare.probabilities).toBe('unavailable: no probability strip for this match')
    expect(bare.goal_model).toBe('unavailable: no bookmaker prices to fit a goal model')
  })
})

describe('finding a match by name (2026-12-14)', () => {
  const sl = slate('2026-12-14', [{ key: 'football', name: 'Football', matches: [
    match({ id: 'hull-spurs', home: 'Hull City', away: 'Spurs' }),
    match({ id: 'esp-cel', home: 'Espanyol', away: 'Celta Vigo' }),
    match({ id: 'atm-get', home: 'Atlético Madrid', away: 'Getafe' }),
  ] }])
  const st = () => ({ slate: sl, slip: { legs: [] }, sources: sl.sources, now: new Date('2026-12-14T08:00:00Z') })
  const find = async (q) => (await runTool('get_match_predictions', { match: q }, st())).match ?? 'none'
  it('takes the fixture as shown, either order, with v, vs or -', async () => {
    expect(await find('Espanyol v Celta Vigo')).toBe('Espanyol v Celta Vigo')
    expect(await find('celta vigo vs espanyol')).toBe('Espanyol v Celta Vigo')
    expect(await find('Getafe - Atletico Madrid')).toBe('Atlético Madrid v Getafe')
  })
  it('knows a team by its full name or short form, and ignores accents', async () => {
    expect(await find('Tottenham')).toBe('Hull City v Spurs')
    expect(await find('Hull v Tottenham Hotspur')).toBe('Hull City v Spurs')
    expect(await find('Atletico')).toBe('Atlético Madrid v Getafe')
  })
  it('the team filters of get_match_options and find_selections know teams the same way', async () => {
    expect((await runTool('get_match_options', { team: 'Tottenham' }, st())).matches.map((x) => x.match)).toEqual(['Hull City v Spurs'])
    const sel = await runTool('find_selections', { team: 'Hull v Tottenham' }, st())
    expect(sel.total).toBeGreaterThan(0)
    expect(new Set(sel.selections.map((x) => x.match))).toEqual(new Set(['Hull City v Spurs']))
    expect((await runTool('find_selections', { team: 'Atletico' }, st())).selections.every((x) => x.match === 'Atlético Madrid v Getafe')).toBe(true)
  })
  it('still finds nothing for a pair that is not a fixture', async () => {
    expect((await runTool('get_match_predictions', { match: 'Espanyol v Getafe' }, st())).error).toMatch(/^No match on the 2026-12-14 slate involves/)
  })
})

describe('anti-hallucination (AI-TOOL-07)', () => {
  it('teams, match ids and selection ids not on the slate are errors and nothing changes', async () => {
    const st = state()
    expect(await runTool('get_match_predictions', { match: 'Real Madrid' }, st)).toEqual({ error: `No match on the ${D} slate involves "Real Madrid".` })
    expect((await runTool('get_match_statistics', { match: `${D}|football|nope` }, st)).error).toMatch(/^No match with id/)
    // A retained day's id is found on that day's slate (2026-12-14); a day not held is not.
    expect(await runTool('get_match_statistics', { match: `${PREV}|football|old` }, st)).toMatchObject({ match: 'Oldtown v Newtown' })
    expect((await runTool('get_match_statistics', { match: '2026-11-01|football|old' }, st)).error).toMatch(/^No match with id/)
    const amb = await runTool('get_match_predictions', { match: 'Arsenal' }, st)
    expect(amb.error).toBe('"Arsenal" fits 2 matches; ask the user which one, or use a match id.')
    expect(amb.candidates.map((c) => c.match)).toEqual(['Arsenal v Chelsea', 'Arsenal U21 v Spurs U21'])
    expect((await runTool('get_match_predictions', { match: '  ' }, st)).error).toBe('Give a team name or a match id.')
    expect((await runTool('calculate_accumulator', { selection_ids: [key('ars-che', 'Match Result', 'Arsenal to win'), 'made-up'] }, st)).error).toBe('Unknown selection id(s): made-up. Use find_selections or get_match_options.')
    expect((await runTool('add_selection', { selection_id: key('ars-che', 'Match Result', 'Real Madrid to win') }, st)).error).toMatch(/Unknown selection id/)
    expect(st.slip.legs).toEqual([])
    expect(st.changed).toBe(false)
  })
})

describe('calculate_accumulator (AI-TOOL-04)', () => {
  it('equals slipSummary for the same legs and stake, and does not change the slip', async () => {
    const st = state()
    const ids = [key('ars-che', 'Match Result', 'Arsenal to win'), key('ars-che', 'Total Goals', 'Over 2.5')]
    const out = await runTool('calculate_accumulator', { selection_ids: ids, stake: 100 }, st)
    const legs = ids.map((id) => findSelection(st.slate, id))
    const want = slipSummary({ legs, stake: 100 })
    expect(out.accumulator_unchanged).toBe(true)
    expect(out.calculation.combined_odds).toBe(want.combinedOdds)
    expect(out.calculation.potential_return).toBe(want.returns.toFixed(2))
    expect(out.calculation).toEqual(slipView({ legs, stake: 100, currency: '' }, st.sources))
    expect(st.changed).toBe(false)
    // The bookmaker price (1.95) is preferred to the model's fair 2.00: 1.95 × 1.82 = 3.549 → 3.55;
    // R100 × 3.549 = 354.90 (returns use the unrounded product).
    expect(out.calculation).toMatchObject({ combined_odds: 3.55, potential_return: '354.90' })
    expect((await runTool('calculate_accumulator', {}, st)).error).toMatch(/^No selections/)
    await runTool('add_selection', { selection_id: ids[0] }, st)
    st.slip.stake = 10
    expect((await runTool('calculate_accumulator', {}, st)).calculation).toMatchObject({ combined_odds: 1.95, potential_return: '19.50' })
  })
})

describe('one price for the whole bet (iteration 158)', () => {
  it('stays with a new stake, goes when the selections change, and comes with a loaded bet', async () => {
    const st = state()
    await runTool('add_selection', { selection_id: key('ars-che', 'Match Result', 'Arsenal to win') }, st)
    st.slip.totalOdds = 6.5
    expect((await runTool('set_stake', { stake: 10 }, st)).accumulator).toMatchObject({ combined_odds: 6.5, potential_return: '65.00' })
    expect((await runTool('calculate_accumulator', { stake: 20 }, st)).calculation).toMatchObject({ potential_return: '130.00' })
    expect((await runTool('add_selection', { selection_id: key('ars-che', 'Total Goals', 'Over 2.5') }, st)).accumulator.combined_odds).not.toBe(6.5)
    expect(st.slip.totalOdds).toBeNull()
    const db = createDb(memoryKv())
    const ann = await db.createUser({ email: 'ann@example.com', passwordHash: 'x' })
    const saved = await db.saveAccumulator(ann.id, { ...st.slip, totalOdds: 7 })
    const other = state({ user: ann, getDb: async () => db })
    expect(await runTool('load_saved_accumulator', { id: saved.id }, other)).toMatchObject({ accumulator: { combined_odds: 7 } })
  })
})

describe('saved accumulators (AI-TOOL-05, AI-TOOL-06)', () => {
  async function signedIn() {
    const db = createDb(memoryKv())
    const ann = await db.createUser({ email: 'ann@example.com', passwordHash: 'x' })
    const bob = await db.createUser({ email: 'bob@example.com', passwordHash: 'x' })
    return { db, ann, bob, getDb: async () => db }
  }
  it('signed out: every account tool says sign-in is required', async () => {
    for (const [t, a] of /** @type {Array<[string, object]>} */ ([['save_accumulator', {}], ['list_saved_accumulators', {}], ['load_saved_accumulator', { id: 'x' }]])) {
      expect((await runTool(t, a, state())).error).toBe('sign_in_required')
    }
  })
  it('saves, lists and loads, owner-scoped; loading replaces the slip and reports the change', async () => {
    const { db, ann, bob, getDb } = await signedIn()
    const st = state({ user: ann, getDb })
    expect((await runTool('save_accumulator', {}, st)).error).toMatch(/empty/)
    await runTool('add_selection', { selection_id: key('ars-che', 'Match Result', 'Arsenal to win') }, st)
    await runTool('set_stake', { stake: 25, currency: 'R' }, st)
    const saved = await runTool('save_accumulator', { name: 'Saturday' }, st)
    expect(saved).toEqual({ ok: true, id: expect.any(String), name: 'Saturday', categories: ['low-leg', 'daily', 'custom'] })
    expect(await db.getAccumulator(ann.id, saved.id)).toMatchObject({ name: 'Saturday', stake: 25, currency: 'R' })

    const list = await runTool('list_saved_accumulators', {}, st)
    expect(list).toEqual({ total: 1, accumulators: [{ id: saved.id, name: 'Saturday', legs: 1, combined_odds: 1.95, placed: false, saved_at: expect.any(String) }] })
    const bobs = state({ user: bob, getDb })
    expect(await runTool('list_saved_accumulators', {}, bobs)).toEqual({ total: 0, accumulators: [] })
    expect(await runTool('load_saved_accumulator', { id: saved.id }, bobs)).toEqual({ error: `No saved accumulator with id ${saved.id}. Use list_saved_accumulators.` })
    expect(bobs.changed).toBe(false)

    const fresh = state({ user: ann, getDb })
    const loaded = await runTool('load_saved_accumulator', { id: saved.id }, fresh)
    expect(loaded).toMatchObject({ loaded: 'Saturday', ok: true, accumulator: { stake: 'R25', legs: [expect.objectContaining({ pick: 'Arsenal to win' })] } })
    expect(fresh.changed).toBe(true)
    expect(fresh.slip.legs).toHaveLength(1)
  })
  it('the per-user limit is a tool error, not a crash', async () => {
    const { db, ann, getDb } = await signedIn()
    db.saveAccumulator = vi.fn(async () => { const { DbError } = await import('../../scripts/lib/db.mjs'); throw new DbError('limit', 'at most 200 saved accumulators') })
    const st = state({ user: ann, getDb })
    await runTool('add_selection', { selection_id: key('ars-che', 'Match Result', 'Arsenal to win') }, st)
    expect(await runTool('save_accumulator', {}, st)).toEqual({ error: 'at most 200 saved accumulators' })
  })
})

const reply = (message, finish = 'stop') => ({ ok: true, status: 200, json: async () => ({ model: 'm', usage: { total_tokens: 10 }, choices: [{ message, finish_reason: finish }] }) })
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })

describe('in the assistant loop (AI-TOOL-08, AI-TOOL-10)', () => {
  it('counts every call per tool, errors included; bad calls and a failing tool do not stop the loop', async () => {
    const db = createDb(memoryKv())
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ content: null, tool_calls: [call('a', 'get_fixtures', {}), call('b', 'get_fixtures', { limit: 99 }), call('c', 'teleport', {}), call('d', 'list_saved_accumulators', {})] }, 'tool_calls'))
      .mockResolvedValueOnce(reply({ content: 'There are 4 fixtures today.' }))
    const log = vi.fn()
    const broken = { ...db, listAccumulators: async () => { throw new Error('redis down') } }
    const ann = await db.createUser({ email: 'ann@example.com', passwordHash: 'x' })
    const a = createAssistant({ apiKey: 'k', fetchImpl, log })
    const st = state()
    const out = await a.reply({ messages: [{ role: 'user', content: 'What is on today?' }], slate: st.slate, stats: st.stats, retained: st.retained, slip: null, user: ann, getDb: async () => broken })
    expect(out.reply).toBe('There are 4 fixtures today.')
    expect(out.actions).toEqual([{ tool: 'get_fixtures', ok: true }, { tool: 'get_fixtures', ok: false }, { tool: 'teleport', ok: false }, { tool: 'list_saved_accumulators', ok: false }])
    const results = JSON.parse(fetchImpl.mock.calls[1][1].body).messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content))
    expect(results[1]).toEqual({ error: 'limit must be at most 50' })
    expect(results[2]).toEqual({ error: 'Unknown tool teleport.' })
    expect(results[3]).toEqual({ error: 'That action failed on the server. Tell the user it could not be done right now.' })
    expect(log).toHaveBeenCalledWith('error', 'assistant_tool_failed', { tool: 'list_saved_accumulators', error: 'redis down' })
    await vi.waitFor(async () => expect(await db.toolUsage()).toEqual([
      { tool: 'get_fixtures', calls: 2, errors: 1 },
      { tool: 'list_saved_accumulators', calls: 1, errors: 1 },
      { tool: 'unknown_tool', calls: 1, errors: 1 }, // invented names share one bucket
    ]))
  })
  it('a usage counter failure is logged and never affects the reply', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ content: null, tool_calls: [call('a', 'get_accumulator', {})] }, 'tool_calls'))
      .mockResolvedValueOnce(reply({ content: 'Empty.' }))
    const log = vi.fn()
    const a = createAssistant({ apiKey: 'k', fetchImpl, log })
    const out = await a.reply({ messages: [{ role: 'user', content: 'Show my acca' }], slate: today(), slip: null, getDb: async () => { throw new Error('down') } })
    expect(out.reply).toBe('Empty.')
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('warn', 'tool_usage_not_recorded', { tool: 'get_accumulator', error: 'down' }))
  })
})

describe('through the API', () => {
  it('passes the signed-in user, so save_accumulator persists to their account', async () => {
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const s = today()
    const store = { listDates: async () => [D], getSlate: async () => s, getSlates: async () => [s], ping: async () => true }
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ content: null, tool_calls: [call('a', 'add_selection', { selection_id: key('ars-che', 'Match Result', 'Arsenal to win') }), call('b', 'save_accumulator', { name: 'From chat' })] }, 'tool_calls'))
      .mockResolvedValueOnce(reply({ content: 'Saved.' }))
    const app = createApp({ store, db, log: () => {}, assistant: createAssistant({ apiKey: 'k', fetchImpl }) })
    const H = { 'X-Requested-With': 'BetPredict' }
    const reg = await request(app).post('/api/auth/register').set(H).send({ email: 'ann@example.com', password: 'correct horse battery' })
    const cookie = reg.headers['set-cookie'][0].split(';')[0]
    const res = await request(app).post('/api/assistant').set(H).set('Cookie', cookie).send({ messages: [{ role: 'user', content: 'Add Arsenal and save it' }] })
    expect(res.status).toBe(200)
    expect(res.body.actions).toEqual([{ tool: 'add_selection', ok: true }, { tool: 'save_accumulator', ok: true }])
    const user = await db.getUserByEmail('ann@example.com')
    expect((await db.listAccumulators(user.id, 5)).map((x) => x.name)).toEqual(['From chat'])
  })

  it('gives the tools tomorrow\'s slate, saved ahead of the dated index', async () => {
    const s = today()
    const next = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 'juv-mon', home: 'Juventus', away: 'Monza', tips: [tip('sm', 'Match Result', 'Juventus to win')] })] }])
    const byDate = { [D]: s, '2026-12-05': next }
    const store = { listDates: async () => [D], getSlate: async (d) => byDate[d] ?? null, getSlates: async () => [s], ping: async () => true }
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ content: null, tool_calls: [call('a', 'get_fixtures', { date: '2026-12-05' })] }, 'tool_calls'))
      .mockResolvedValueOnce(reply({ content: 'Juventus v Monza.' }))
    const app = createApp({ store, log: () => {}, assistant: createAssistant({ apiKey: 'k', fetchImpl }) })
    const res = await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [{ role: 'user', content: 'What is on tomorrow?' }] })
    expect(res.status).toBe(200)
    const sent = JSON.parse(fetchImpl.mock.calls[1][1].body).messages.at(-1)
    expect(sent.role).toBe('tool')
    expect(JSON.parse(sent.content)).toMatchObject({ date: '2026-12-05', total: 1, fixtures: [{ match: 'Juventus v Monza' }] })
  })
})
