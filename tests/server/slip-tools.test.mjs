import { describe, it, expect, vi } from 'vitest'
import { TOOL_DEFS, runTool, selectionView, slipView } from '../../server/slip-tools.mjs'
import { createAssistant, MAX_TOOL_ROUNDS } from '../../server/assistant.mjs'
import { DOUBLE_CHANCE } from '../../shared/slip.mjs'
import { findSelection } from '../../shared/selections.mjs'
import { tip, match, slate, partial } from '../fixtures.mjs'

const D = '2026-12-04'
function testSlate() {
  const ms = Array.from({ length: 6 }, (_, i) => match({
    id: `m${i}`, home: `Team${'ABCDEF'[i]}`, away: `Rival${'ABCDEF'[i]}`, kickoff: `1${i}:00`,
    probs: { home: 0.6, draw: 0.2, away: 0.2 },
    tips: [
      tip('model', 'Match Result', `Team${'ABCDEF'[i]} to win`, { prob: 0.6, odds: 1.6, oddsKind: 'model-fair' }),
      tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 - i * 0.02, odds: 1.4, oddsKind: 'model-fair' }),
      ...(i === 0 ? [tip('sm', 'Match Result', 'TeamA to win')] : []),
    ],
  }))
  ms.push(match({ id: 'done', home: 'Oldtown', away: 'Newtown', result: { status: 'won', score: '1-0' } }))
  return slate(D, [{ key: 'football', name: 'Football', matches: ms }])
}
const fresh = (slip = { legs: [], stake: null, currency: '' }) => ({ slate: testSlate(), slip, sources: slate().sources, changed: false })
const key = (m, market, pick) => `${D}|football|${m}|${market}|${pick}`

describe('tool definitions', () => {
  it('declares every tool as a strict JSON-schema function', () => {
    expect(TOOL_DEFS.map((t) => t.function.name).sort()).toEqual([
      'find_selections', 'get_match_options', 'build_accumulator', 'add_selection', 'remove_selection',
      'replace_selection', 'set_stake', 'get_fixtures', 'get_match_predictions', 'get_match_statistics',
      'calculate_accumulator', 'save_accumulator', 'list_saved_accumulators', 'load_saved_accumulator',
      'get_accumulator', 'clear_accumulator',
    ].sort())
    for (const t of TOOL_DEFS) {
      expect(t.type).toBe('function')
      expect(t.function.parameters).toMatchObject({ type: 'object', additionalProperties: false })
    }
  })
})

describe('views', () => {
  it('describe selections and the slip with their sources and price kinds', () => {
    const s = testSlate()
    const o = findSelection(s, key('m0', 'Match Result', 'TeamA to win'))
    expect(selectionView(o, slate().sources)).toMatchObject({ id: o.key, match: 'TeamA v RivalA', estimated_chance: '60%', odds_kind: 'model fair price', backed_by: ['BetPredict Model', 'SportsMole'] })
    const dc = findSelection(s, key('m1', DOUBLE_CHANCE, 'TeamB or Draw'))
    expect(selectionView({ ...dc, kickoff: null, prob: null, oddsKind: 'nope' })).toMatchObject({ backed_by: ['derived from the probability strip'], kickoff: 'not listed', estimated_chance: 'unknown', odds_kind: 'none' })
    // A leg from storage or the browser without a backers list is shown, not thrown on.
    const { backers: _b, ...bare } = dc
    expect(selectionView(bare)).toMatchObject({ backed_by: ['derived from the probability strip'] })
    const v = slipView({ legs: [{ ...o, userOdds: 1.75 }, dc], stake: 100, currency: 'R' })
    expect(v.legs[0]).toMatchObject({ position: 1, odds: 1.75, odds_kind: "user's own bookmaker price" })
    expect(v.legs[1]).toMatchObject({ position: 2, odds_kind: 'estimate (1 ÷ chance)' })
    expect(v.combined_odds).toBe(Math.round(1.75 * dc.odds * 100) / 100)
    expect(v.stake).toBe('R100')
    expect(v.potential_return).toMatch(/^R\d+\.\d\d$/)
    expect(v.estimated_chance_all_win).toMatch(/%$/)
    expect(v).toMatchObject({ chance_method: 'selections assumed independent', compounded_bookmaker_margin: '5.0% (assuming 5% per selection)' }) // the user's price only: the estimate has no margin
    expect(v.chance_band).toMatch(/%/)
    expect(v.one_in).toBeGreaterThan(0)
    expect(slipView({ legs: [{ ...o, prob: null, oddsKind: null, userOdds: null }] })).toMatchObject({ stake: null, potential_return: null, estimated_chance_all_win: 'unknown' })
  })
})

describe('runTool', async () => {
  it('finds selections with filters and a limit', async () => {
    const st = fresh()
    const out = (await runTool('find_selections', { market: 'totals', limit: 2 }, st))
    expect(out.total).toBe(6)
    expect(out.selections).toHaveLength(2)
    expect(out.selections[0].pick).toBe('Over 2.5')
    expect((await runTool('find_selections', { agreement: 'agree', sport: 'football', team: 'teama', min_prob: 0.5, market: 'any' }, st)).selections.map((s) => s.match)).toEqual(['TeamA v RivalA'])
    expect((await runTool('find_selections', { limit: 25 }, st)).selections).toHaveLength(25)
    expect(st.changed).toBe(false)
  })
  it('lists a team’s options, or says why it cannot', async () => {
    const st = fresh()
    const out = (await runTool('get_match_options', { team: 'RivalC' }, st))
    expect(out.matches[0]).toMatchObject({ match: 'TeamC v RivalC', settled: false })
    expect(out.matches[0].options.map((o) => o.market)).toContain(DOUBLE_CHANCE)
    expect((await runTool('get_match_options', { team: 'oldtown' }, st)).matches[0]).toMatchObject({ settled: true, options: [] })
    expect((await runTool('get_match_options', { team: 'Nowhere' }, st)).error).toMatch(/No match on the 2026-12-04 slate/)
    expect((await runTool('get_match_options', { team: '  ' }, st)).error).toBe('Give a team name.')
  })
  it('builds an accumulator, replacing the slip', async () => {
    const st = fresh({ legs: [{ key: 'old' }], stake: 10, currency: 'R' })
    const out = (await runTool('build_accumulator', { legs: 3, risk: 'balanced', market: 'totals', min_total_odds: 1, max_total_odds: 10 }, st))
    expect(out.ok).toBe(true)
    expect(st.changed).toBe(true)
    expect(st.slip.legs).toHaveLength(3)
    expect(st.slip.stake).toBe(10)
    expect(st.slip.legs[0]).not.toHaveProperty('group')
    expect(out.accumulator.legs.map((l) => l.pick)).toEqual(['Over 2.5', 'Over 2.5', 'Over 2.5'])
    expect(out.accumulator.potential_return).toMatch(/^R/)
  })
  it('explains an accumulator it cannot build and leaves the slip alone', async () => {
    const st = fresh()
    const out = (await runTool('build_accumulator', { legs: 10, risk: 'conservative' }, st))
    expect(out).toMatchObject({ accumulator_unchanged: true, matches_available: expect.any(Number) })
    expect(out.error).toMatch(/^Only/)
    expect(st.changed).toBe(false)
  })
  it('adds, refuses duplicates, notes same-match legs and enforces the limit', async () => {
    const st = fresh()
    const k = key('m1', 'Total Goals', 'Over 2.5')
    expect((await runTool('add_selection', { selection_id: k }, st)).ok).toBe(true)
    expect((await runTool('add_selection', { selection_id: k }, st)).error).toMatch(/already/)
    expect((await runTool('add_selection', { selection_id: key('m1', 'Match Result', 'TeamB to win') }, st)).note).toMatch(/same-match/)
    expect((await runTool('add_selection', { selection_id: 'made-up' }, st)).error).toMatch(/Unknown selection id/)
    const full = fresh({ legs: Array.from({ length: 30 }, (_, i) => ({ key: `k${i}` })), stake: null, currency: '' })
    expect((await runTool('add_selection', { selection_id: k }, full)).error).toMatch(/at most 30/)
  })
  it('removes by position or the weakest leg, and replaces a leg', async () => {
    const st = fresh()
    await runTool('build_accumulator', { legs: 4, market: 'totals' }, st)
    const weakest = st.slip.legs.reduce((w, l) => (l.prob < w.prob ? l : w))
    const out = (await runTool('remove_selection', { weakest: true }, st))
    expect(out.removed).toBe(`${weakest.home} v ${weakest.away}: Total Goals Over 2.5`)
    expect(st.slip.legs).toHaveLength(3)
    expect((await runTool('remove_selection', { position: 1 }, st)).accumulator.legs).toHaveLength(2)
    expect((await runTool('remove_selection', { position: 9 }, st)).error).toBe('Position must be between 1 and 2.')
    const dc = key('m5', DOUBLE_CHANCE, 'TeamF or Draw')
    expect((await runTool('replace_selection', { position: 2, selection_id: dc }, st)).accumulator.legs[1].market).toBe(DOUBLE_CHANCE)
    expect((await runTool('replace_selection', { position: 7, selection_id: dc }, st)).error).toMatch(/Position/)
    expect((await runTool('replace_selection', { position: 1, selection_id: 'bad' }, st)).error).toMatch(/Unknown/)
    // The other leg's selection is refused, its own is not (iteration 177, code review G10).
    const before = structuredClone(st.slip.legs)
    expect((await runTool('replace_selection', { position: 1, selection_id: dc }, st)).error).toBe('That selection is already in the accumulator.')
    expect(st.slip.legs).toEqual(before)
    expect((await runTool('replace_selection', { position: 2, selection_id: dc }, st)).error).toBeUndefined()
    expect((await runTool('remove_selection', {}, fresh())).error).toBe('The accumulator is empty.')
  })
  it('sets a stake with an optional currency, and validates it', async () => {
    const st = fresh()
    await runTool('add_selection', { selection_id: key('m0', 'Match Result', 'TeamA to win') }, st)
    expect((await runTool('set_stake', { stake: 500, currency: 'R' }, st)).accumulator).toMatchObject({ stake: 'R500', potential_return: 'R800.00' })
    expect((await runTool('set_stake', { stake: -5 }, st)).error).toMatch(/positive/)
  })
  it('reads and clears the slip, rejects unknown tools, and needs a slate', async () => {
    const st = fresh()
    await runTool('add_selection', { selection_id: key('m0', 'Match Result', 'TeamA to win') }, st)
    expect((await runTool('get_accumulator', {}, st)).accumulator.legs).toHaveLength(1)
    expect((await runTool('clear_accumulator', {}, st)).accumulator.legs).toEqual([])
    expect((await runTool('place_bet', {}, st)).error).toBe('Unknown tool place_bet.')
    const none = { slate: null, slip: { legs: [] }, changed: false }
    for (const [t, args] of /** @type {Array<[string, Record<string, unknown>]>} */ ([['find_selections', {}], ['get_match_options', { team: 'x' }], ['build_accumulator', { legs: 2 }], ['get_match_predictions', { match: 'x' }], ['get_match_statistics', { match: 'x' }], ['get_fixtures', {}], ['calculate_accumulator', { selection_ids: ['x'] }]])) {
      expect([t, (await runTool(t, args, none)).error]).toEqual([t, 'No prediction slate is available.'])
    }
  })
})

// ---------- the assistant's tool loop ----------
/** @type {(message: object, finish?: string) => Response} */
const reply = (message, finish = 'stop') => partial({ ok: true, status: 200, json: async () => ({ model: 'm', usage: { total_tokens: 10 }, choices: [{ message, finish_reason: finish }] }) })
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })

describe('assistant tool loop', () => {
  it('runs tool calls, feeds results back, and returns the changed slip', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ content: null, tool_calls: [call('c1', 'build_accumulator', { legs: 2, market: 'totals' })] }, 'tool_calls'))
      .mockResolvedValueOnce(reply({ content: '', tool_calls: [call('c2', 'set_stake', { stake: 50, currency: 'R' }), call('c3', 'get_accumulator', 'not json')] }, 'tool_calls'))
      .mockResolvedValueOnce(reply({ content: 'Built a 2-leg totals accumulator.' }))
    const log = vi.fn()
    const a = createAssistant({ apiKey: 'k', fetchImpl, log })
    const onStep = vi.fn()
    const out = await a.reply({ messages: [{ role: 'user', content: 'Two-leg totals acca, R50' }], slate: testSlate(), slip: { legs: [], stake: null }, onStep })
    expect(onStep.mock.calls.map((c) => c[0])).toEqual([{ tool: 'build_accumulator', ok: true }, { tool: 'set_stake', ok: true }, { tool: 'get_accumulator', ok: false }])

    expect(out.reply).toBe('Built a 2-leg totals accumulator.')
    expect(out.actions).toEqual([{ tool: 'build_accumulator', ok: true }, { tool: 'set_stake', ok: true }, { tool: 'get_accumulator', ok: false }])
    expect(out.slip.legs).toHaveLength(2)
    expect(out.slip).toMatchObject({ stake: 50, currency: 'R' })

    const sent = fetchImpl.mock.calls.map((c) => JSON.parse(c[1].body))
    expect(sent[0].tools.map((t) => t.function.name)).toContain('build_accumulator')
    expect(sent[0].messages[0].content).toContain("The user's current accumulator:")
    const third = sent[2].messages
    expect(third.filter((m) => m.role === 'tool').map((m) => m.tool_call_id)).toEqual(['c1', 'c2', 'c3'])
    expect(JSON.parse(third.at(-1).content)).toEqual({ error: 'Tool arguments were not valid JSON.' })
    expect(third[2]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'c1', type: 'function' }] })
    expect(log).toHaveBeenCalledWith('info', 'assistant_reply', expect.objectContaining({ tokens: 30, tools: ['build_accumulator', 'set_stake', 'get_accumulator'] }))
  })
  it('omits the slip when nothing changed', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ tool_calls: [call('c1', 'find_selections', { market: 'totals' })] }))
      .mockResolvedValueOnce(reply({ content: 'Six totals selections are available.' }))
    const out = await createAssistant({ apiKey: 'k', fetchImpl }).reply({ messages: [{ role: 'user', content: 'q' }], slate: testSlate() })
    expect(out).not.toHaveProperty('slip')
    expect(out.actions).toEqual([{ tool: 'find_selections', ok: true }])
  })
  it('stops calling tools after the round limit and forces a text answer', async () => {
    const loop = reply({ content: '', tool_calls: [call('c', 'clear_accumulator', {})] })
    const fetchImpl = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit} */ init) => (JSON.parse(String(init.body)).tool_choice === 'none' ? reply({ content: '', tool_calls: [call('c', 'clear_accumulator', {})] }) : loop))
    const out = await createAssistant({ apiKey: 'k', fetchImpl }).reply({ messages: [{ role: 'user', content: 'q' }], slate: testSlate(), slip: { legs: [] } })
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1)
    expect(JSON.parse(String(fetchImpl.mock.calls.at(-1)?.[1].body)).tool_choice).toBe('none')
    // No text came back, but the slip changed (emptied): a plain confirmation is returned.
    expect(out.reply).toBe('I have emptied your accumulator.')
    expect(out.actions).toHaveLength(MAX_TOOL_ROUNDS)
  })
  it('keeps the tools\' changes when the last reply is empty, and says what the accumulator holds (live 2026-12-14)', async () => {
    const log = vi.fn()
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ tool_calls: [call('c1', 'add_selection', { selection_id: key('m1', 'Total Goals', 'Over 2.5') })] }))
      .mockResolvedValueOnce(reply({ content: '' }))
    const out = await createAssistant({ apiKey: 'k', fetchImpl, log }).reply({ messages: [{ role: 'user', content: 'q' }], slate: testSlate(), slip: { legs: [] } })
    expect(out.reply).toBe('I have updated your accumulator. It now holds 1 selection:\n1. TeamB v RivalB: Total Goals, Over 2.5')
    expect(out.slip.legs).toHaveLength(1)
    expect(out.actions).toEqual([{ tool: 'add_selection', ok: true }])
    expect(log).toHaveBeenCalledWith('warn', 'assistant_empty_after_changes', expect.objectContaining({ tools: 1 }))
  })
  it('fails cleanly when the model returns neither text nor a change', async () => {
    const fetchImpl = vi.fn(async (_u, init) => reply(JSON.parse(init.body).tool_choice === 'none' ? { content: '', tool_calls: [call('c', 'find_selections', {})] } : { tool_calls: [call('c', 'find_selections', {})] }))
    await expect(createAssistant({ apiKey: 'k', fetchImpl }).reply({ messages: [{ role: 'user', content: 'q' }], slate: testSlate() })).rejects.toMatchObject({ code: 'assistant_unavailable', status: 502 })
  })
  it('maps an upstream failure mid-loop and logs the tool count', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ tool_calls: [call('c1', 'find_selections', {})] }))
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
    const log = vi.fn()
    await expect(createAssistant({ apiKey: 'k', fetchImpl, log }).reply({ messages: [{ role: 'user', content: 'q' }], slate: testSlate() })).rejects.toMatchObject({ code: 'assistant_busy' })
    expect(log).toHaveBeenCalledWith('error', 'assistant_upstream_failed', expect.objectContaining({ tools: 1 }))
  })
})
