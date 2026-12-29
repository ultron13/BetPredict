import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { chat, OpenRouterError, OPENROUTER_URL, DEFAULT_MODEL } from '../../scripts/lib/openrouter.mjs'
import {
  describeMatch, describeAccumulators, words, mentionedMatches, buildContext, validateConversation,
  createAssistant, assistantFromEnv, AssistantError, SYSTEM_PROMPT, MAX_TURNS, MAX_CHARS, MAX_CONTEXT_CHARS, ACCA_CONTEXT_CHARS,
} from '../../server/assistant.mjs'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { buildAccumulators } from '../../shared/accumulators.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const okBody = (over = {}) => ({ model: 'served-model', usage: { total_tokens: 42 }, choices: [{ message: { content: '  An answer.  ' }, finish_reason: 'stop' }], ...over })
/** @type {(body: unknown, opts?: { ok?: boolean, status?: number, json?: boolean }) => Response} */
const response = (body, { ok = true, status = 200, json = true } = {}) => partial({ ok, status, json: json ? async () => body : async () => { throw new SyntaxError('html') } })
const user = (/** @type {string} */ content) => /** @type {const} */ ({ role: 'user', content })

describe('OpenRouter client', () => {
  it('posts the conversation with the key and returns the trimmed answer', async () => {
    const fetchImpl = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit & { headers: Record<string, string> }} */ _o) => response(okBody()))
    const out = await chat({ apiKey: 'k', messages: [user('hi')], appUrl: 'https://bp.test', fetchImpl })
    expect(out).toEqual({ text: 'An answer.', model: 'served-model', tokens: 42, truncated: false, toolCalls: [] })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(OPENROUTER_URL)
    expect(init.headers).toMatchObject({ Authorization: 'Bearer k', 'HTTP-Referer': 'https://bp.test', 'X-Title': 'BetPredict' })
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({ model: DEFAULT_MODEL, max_tokens: 2500, messages: [user('hi')], reasoning: { exclude: true } })
  })
  it('omits the referer without an app URL and flags truncated answers', async () => {
    const fetchImpl = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit} */ _o) => response({ choices: [{ message: { content: 'cut' }, finish_reason: 'length' }] }))
    const out = await chat({ apiKey: 'k', model: 'm', messages: [], fetchImpl })
    expect(out).toEqual({ text: 'cut', model: 'm', tokens: null, truncated: true, toolCalls: [] })
    expect(fetchImpl.mock.calls[0][1].headers).not.toHaveProperty('HTTP-Referer')
  })
  const fails = async (fetchImpl, opts = {}) => {
    try { await chat({ apiKey: 'k', messages: [], fetchImpl, ...opts }) } catch (e) { return e }
    throw new Error('expected a failure')
  }
  it('maps transport failures to timeout or network', async () => {
    const abort = await fails(() => Promise.reject(Object.assign(new Error('a'), { name: 'AbortError' })))
    expect(abort).toBeInstanceOf(OpenRouterError)
    expect(abort.code).toBe('timeout')
    expect((await fails(() => Promise.reject(new Error('dns')))).code).toBe('network')
  })
  it('aborts a request that exceeds the timeout', async () => {
    const hang = (_u, { signal }) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('a'), { name: 'AbortError' }))))
    expect((await fails(hang, { timeoutMs: 5 })).code).toBe('timeout')
  })
  it('maps HTTP and in-body errors, and empty answers', async () => {
    expect(await fails(async () => response({}, { ok: false, status: 429 }))).toMatchObject({ code: 'rate_limited', status: 429 })
    expect(await fails(async () => response(null, { ok: false, status: 502, json: false }))).toMatchObject({ code: 'upstream', status: 502 })
    expect(await fails(async () => response({ error: { code: 429 } }))).toMatchObject({ code: 'rate_limited' })
    expect(await fails(async () => response({ error: { code: 500 } }))).toMatchObject({ code: 'upstream', status: 500 })
    expect(await fails(async () => response({ choices: [{ message: { content: '   ' }, finish_reason: 'length' }] }))).toMatchObject({ code: 'empty', finish: 'length' })
    expect(await fails(async () => response({}))).toMatchObject({ code: 'empty', finish: null })
  })
})

// ---------- grounding ----------
const sources = slate().sources
const expertMatch = match({
  id: 'ars-che',
  probsSource: 'market',
  tips: [
    tip('sm', 'Match Result', 'Chelsea to win', { odds: 2.4, oddsKind: 'quoted' }),
    tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'bookmaker' }),
    tip('model', 'Match Result', 'Arsenal to win', { odds: 1.8, oddsKind: 'model-fair', confidence: 4 }),
    tip('sk', 'Total Goals', 'Over 2.5'),
    tip('newsrc', 'Total Goals', 'Over 2.5', { odds: 1.7 }),
  ],
})

describe('describeMatch', () => {
  it('never passes retired placeholder picks to the model as predictions', () => {
    // A stored slate from before A3: model tips without modelVersion, normalised on read.
    const old = normalizeSlate(slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [match({
      id: 'pwd-sr', home: 'PWD Bamenda', away: 'Stade Renard', modelVersion: undefined,
      tips: [tip('model', 'Match Result', 'Stade Renard to win', { prob: 0.6, odds: 1.7, modelVersion: undefined }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.55, modelVersion: undefined })],
    })] }]))
    const m = { ...old.sports[0].matches[0], sportName: 'Football' }
    expect(m.tips.every((t) => /** @type {{ retired?: boolean }} */ (t).retired)).toBe(true)
    const text = describeMatch(m, old.sources)
    expect(text).not.toMatch(/Stade Renard to win|Over 2\.5/)
    expect(text).toContain('No BetPredict model forecast for this match')
    expect(text).not.toContain('Probabilities')
    // A fitted model tip next to a retired one: only the fitted one is described.
    const mixed = describeMatch({ ...m, tips: [...m.tips, tip('model', 'Both Teams To Score', 'Yes', { prob: 0.6, odds: 1.67, oddsKind: 'model-fair', modelVersion: 'dc-1' })] })
    expect(mixed).toContain('Both Teams To Score: Yes')
    expect(mixed).not.toContain('Stade Renard to win')
    expect(mixed).not.toContain('No BetPredict model forecast')
  })
  it('labels every source, price kind and probability origin', () => {
    const text = describeMatch({ ...expertMatch, sportName: 'Football' }, sources)
    expect(text).toContain('[ars-che] Football · Arsenal v Chelsea · kick-off 15:00')
    expect(text).toContain('market-implied (bookmaker prices, margin removed): home 50%, draw 25%, away 25%')
    expect(text).toContain('[SportsMole] (expert) Match Result: Chelsea to win @2.40 quoted by the source')
    expect(text).toContain('[The Odds API] (bookmaker market) Match Result: Arsenal to win @1.90 bookmaker average')
    expect(text).toContain('[BetPredict Model] (BetPredict Model algorithm) Match Result: Arsenal to win @1.80 model fair price, model confidence 4/5')
    expect(text).toContain('[Sportskeeda] (expert) Total Goals: Over 2.5 no price published')
    expect(text).toContain('[newsrc] (expert) Total Goals: Over 2.5 @1.70')
    expect(text).toMatch(/Expert agreement on the result: .*Chelsea win \(1 of 1 providers\).*market favours another outcome.*model disagrees/)
  })
  it('covers model-only, two-way, unlisted and settled matches', () => {
    const m = match({ kickoff: null, probs: { home: 0.6, draw: null, away: 0.4 }, result: { score: '2-1', status: 'won' } })
    const text = describeMatch({ ...m, sportName: 'Basketball' }, undefined)
    expect(text).toContain('kick-off not listed')
    expect(text).toContain('model estimate: home 60%, away 40%')
    expect(text).toContain('No external expert result prediction for this match.')
    expect(text).toContain('[BetPredict Model]')
    expect(text).toContain('Settled: final score 2-1; headline pick won')
    expect(describeMatch({ ...match({ probs: null, tips: undefined }), sportName: 'X' })).not.toContain('Probabilities')
  })
})

describe('describeAccumulators', () => {
  it('lists each built accumulator with its legs and grades', () => {
    const ms = Array.from({ length: 6 }, (_, i) => match({ id: `m${i}`, home: `H${i}`, away: `A${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 }, tips: [tip('model', 'Match Result', `H${i} to win`, { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })] }))
    const s = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: ms }])
    s.accumulators = buildAccumulators(s, { sizes: [6, 8] })
    const text = describeAccumulators(s)
    expect(text).toMatch(/6-selection accumulator 1: chance [\d.]+%, fair odds [\d.]+; football 6; pending 0-0-6$/m)
    expect(text).toContain('won-lost-pending')
    expect(text).toContain('backed by [BetPredict Model], selection pending')
    expect(text).not.toContain('8-selection')
    expect(describeAccumulators(slate())).toBe('BetPredict accumulators: none were built for this slate.')
  })
  it('ACCA-T-09 stays within its character budget with 66 tickets (11 sizes) and lists every ticket', () => {
    const sport = (key, n) => ({ key, name: key, matches: Array.from({ length: n }, (_, i) => match({
      id: `${key}${i}`, home: `${key}Home${i}`, away: `${key}Away${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('model', 'Match Result', `${key}Home${i} to win`, { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
    })) })
    const s = slate('2026-12-04', [sport('football', 40), sport('ice-hockey', 30), sport('handball', 30)])
    s.accumulators = buildAccumulators(s)
    expect(s.accumulators.filter((a) => a.status === 'built')).toHaveLength(66)
    const text = describeAccumulators(s)
    expect(text.length).toBeLessThanOrEqual(ACCA_CONTEXT_CHARS)
    expect(text.match(/-selection accumulator \d: /g)).toHaveLength(66)
    expect(text).toMatch(/2-selection accumulator 1: /)
    expect(text).toMatch(/30-selection accumulator 6: /)
    expect(text).toContain('Selections of the other accumulators are not listed')
    // Legs without an estimate are described as such, never as a percentage.
    const e = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: Array.from({ length: 6 }, (_, i) => match({
      id: `e${i}`, home: `H${i}`, away: `A${i}`, probs: null, tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `H${i} to win`)],
    })) }])
    e.accumulators = buildAccumulators(e, { sizes: [6] })
    const t = describeAccumulators(e)
    expect(t).toContain('6-selection accumulator 1: chance not available')
    expect(t).toContain('no probability estimate')
  })
})

describe('mentionedMatches', () => {
  const ms = [
    match({ id: 'a', home: 'Manchester United', away: 'Atlético Madrid' }),
    match({ id: 'b', home: 'Real Betis', away: 'Leeds' }),
    match({ id: 'c', home: 'AC', away: 'Roma' }),
  ]
  const ids = (q) => mentionedMatches(ms, q).map((m) => m.id)
  it('normalises accents and punctuation', () => {
    expect(words('Atlético, Madrid!')).toBe('atletico madrid')
    expect(words(null)).toBe('')
  })
  it('finds full names and distinctive first words only', () => {
    expect(ids('What about atletico madrid?')).toEqual(['a'])
    expect(ids('manchester tonight')).toEqual(['a'])
    expect(ids('real tonight')).toEqual([])
    expect(ids('Leeds odds')).toEqual(['b'])
    expect(ids('ac')).toEqual([])
    expect(ids('roma')).toEqual(['c'])
    expect(ids('')).toEqual([])
  })
})

describe('buildContext', () => {
  const modelOnly = match({ id: 'quiet', home: 'Bolton', away: 'Wigan', kickoff: '18:00' })
  const s = slate('2026-12-04', [
    { key: 'football', name: 'Football', count: 2, matches: [expertMatch, modelOnly] },
    { key: 'basketball', name: 'Basketball', matches: [match({ id: 'late', home: 'Celtics', away: 'Knicks', kickoff: '01:00', tips: [tip('sk', 'Moneyline', 'Celtics to win')] })] },
  ], { totals: { matches: 3 } })
  const stats = { predictions: { bySource: { sm: { settled: 10, accuracy: 60, won: 6, lost: 4, void: 1 }, sk: { settled: 0 } } } }

  it('says when there is no slate', () => {
    expect(buildContext({ slate: null })).toEqual({ text: 'No prediction slate is available right now.', matchIds: [] })
  })
  it('defaults to expert-covered matches sorted by kick-off, with totals and track record', () => {
    const { text, matchIds } = buildContext({ slate: s, stats, question: 'what is good today' })
    expect(matchIds).toEqual(['late', 'ars-che'])
    expect(text).toContain('Slate date: 2026-12-04')
    expect(text).toContain('Totals: 3 matches across Football 2, Basketball 1.')
    expect(text).toContain('[SportsMole] 60% hit rate over 10 settled predictions (6 won, 4 lost, 1 void)')
    expect(text).not.toContain('Sportskeeda] 0')
    expect(text).not.toContain('looking at match')
    expect(text).toContain('Provider track record (last 31 days):')
  })
  it('says how many days hold graded picks while history is shorter than the window (2026-12-15)', () => {
    const { text } = buildContext({ slate: s, stats: { ...stats, windowDays: 31, settledDays: 5 }, question: '' })
    expect(text).toContain('Provider track record (last 31 days; graded picks on 5 of them so far):')
  })
  it('puts the focused match first, then matches named in the question', () => {
    const { text, matchIds } = buildContext({ slate: s, stats: { bySource: { sm: { settled: 2, accuracy: 50, won: 1, lost: 1 } } }, focusId: 'quiet', question: 'compare with Celtics' })
    expect(matchIds).toEqual(['quiet', 'late'])
    expect(text).toContain('The user is looking at match [quiet].')
    expect(text).toContain('(1 won, 1 lost)')
  })
  it('handles a slate with no expert coverage, no stats, and accumulator questions', () => {
    const bare = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [modelOnly] }])
    delete bare.totals
    const { text, matchIds } = buildContext({ slate: bare, focusId: 'missing', question: 'build me an acca' })
    expect(matchIds).toEqual([])
    expect(text).toContain('Totals: 1 matches across Football 1.')
    expect(text).toContain('No settled predictions in the 31-day window yet')
    expect(text).toContain('No matches with external expert predictions on this slate.')
    expect(text).toContain('BetPredict accumulators: none were built')
  })
  it('stops adding matches at the context limit', () => {
    const many = Array.from({ length: 40 }, (_, i) => match({ id: `x${i}`, home: `Home${i}`, away: `Away${i}`, tips: Array.from({ length: 12 }, () => tip('sm', 'Match Result', `Home${i} to win — ${'a long note '.repeat(5)}`)) }))
    const { text, matchIds } = buildContext({ slate: slate('2026-12-04', [{ key: 'football', name: 'Football', matches: many }]), question: '' })
    expect(text).toContain('(more matches omitted for length)')
    expect(text.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS + 50)
    expect(matchIds.length).toBeLessThan(40)
  })
})

describe('validateConversation', () => {
  it('accepts a trimmed conversation ending with the user, keeping the last turns', () => {
    const long = Array.from({ length: MAX_TURNS + 3 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: ` q${i} ` }))
    long.push(user('last'))
    const { messages } = validateConversation(long)
    expect(messages).toHaveLength(MAX_TURNS)
    expect(messages.at(-1)).toEqual(user('last'))
    expect(messages[0].content).not.toMatch(/^\s/)
  })
  it('rejects malformed conversations', () => {
    expect(validateConversation(undefined).error).toMatch(/non-empty array/)
    expect(validateConversation([]).error).toMatch(/non-empty array/)
    expect(validateConversation([null]).error).toMatch(/role/)
    expect(validateConversation([{ role: 'system', content: 'x' }]).error).toMatch(/role/)
    expect(validateConversation([{ role: 'user', content: '  ' }]).error).toMatch(/text content/)
    expect(validateConversation([{ role: 'user', content: 5 }]).error).toMatch(/text content/)
    expect(validateConversation([user('x'.repeat(MAX_CHARS + 1))]).error).toMatch(/2000 characters/)
    expect(validateConversation([user('a'), { role: 'assistant', content: 'b' }]).error).toMatch(/last message/)
  })
})

describe('createAssistant', () => {
  const s = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [expertMatch] }])

  it('is unconfigured without a key', async () => {
    const a = createAssistant()
    expect(a.configured).toBe(false)
    await expect(a.reply(partial({ messages: [user('hi')] }))).rejects.toMatchObject({ code: 'assistant_not_configured', status: 503 })
  })
  it('grounds the system prompt in the slate and logs metadata only', async () => {
    const fetchImpl = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit & { headers: Record<string, string> }} */ _o) => response(okBody()))
    const log = vi.fn()
    const a = createAssistant({ apiKey: 'secret-key', model: 'm', fetchImpl, log })
    const out = await a.reply({ messages: [user('What about Arsenal?')], slate: s, stats: {}, focusId: undefined })
    expect(out).toEqual({ reply: 'An answer.', model: 'served-model', matchIds: ['ars-che'], truncated: false, actions: [] })
    const sent = JSON.parse(String(fetchImpl.mock.calls[0][1].body)).messages
    expect(sent[0].role).toBe('system')
    expect(sent[0].content.startsWith(SYSTEM_PROMPT)).toBe(true)
    expect(sent[0].content).toContain('DATA:\nSlate date: 2026-12-04')
    expect(sent[1]).toEqual(user('What about Arsenal?'))
    expect(log).toHaveBeenCalledWith('info', 'assistant_reply', expect.objectContaining({ model: 'served-model', tokens: 42, matches: 1 }))
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret-key|Arsenal/)
  })
  it('maps upstream failures to API errors', async () => {
    const failWith = (code) => createAssistant({ apiKey: 'k', fetchImpl: async () => { throw Object.assign(new Error(code), { name: code === 'timeout' ? 'AbortError' : 'Error' }) } })
    await expect(failWith('timeout').reply({ messages: [user('q')], slate: s })).rejects.toMatchObject({ code: 'assistant_timeout', status: 504 })
    await expect(failWith('network').reply({ messages: [user('q')], slate: s })).rejects.toMatchObject({ code: 'assistant_unavailable', status: 502 })
    const busy = createAssistant({ apiKey: 'k', fetchImpl: async () => response({}, { ok: false, status: 429 }) })
    const err = await busy.reply({ messages: [user('q')], slate: s }).catch((e) => e)
    expect(err).toBeInstanceOf(AssistantError)
    expect(err).toMatchObject({ code: 'assistant_busy', status: 429, message: 'assistant_busy' })
  })
  it('lets programming errors through', async () => {
    const a = createAssistant({ apiKey: 'k', fetchImpl: async () => response(okBody()) })
    await expect(a.reply({ messages: [user('q')], slate: partial({ sports: null }) })).rejects.toBeInstanceOf(TypeError)
  })
  it('reads its configuration from the environment', () => {
    expect(assistantFromEnv({})).toMatchObject({ configured: false, model: DEFAULT_MODEL })
    expect(assistantFromEnv({ OPENROUTER_API_KEY: 'k', OPENROUTER_MODEL: 'x/y', APP_URL: 'https://a' })).toMatchObject({ configured: true, model: 'x/y' })
  })
})

describe('assistant API routes', () => {
  const day = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [expertMatch] }])
  const store = (slates = { '2026-12-04': day }) => ({
    listDates: async () => Object.keys(slates).sort().reverse(),
    getSlate: async (d) => slates[d] ?? null,
    getSlates: async (ds) => ds.map((d) => slates[d]).filter(Boolean),
    ping: async () => true,
  })
  /** @type {(over?: object) => ReturnType<typeof createAssistant>} */
  const fake = (over = {}) => partial({ configured: true, model: 'm', reply: vi.fn(async () => ({ reply: 'ok', model: 'm', matchIds: [], truncated: false })), ...over })
  // An in-memory database: without one the app opens the real Redis, which CI does not have
  // (every test here then hung), and locally these tests wrote to the developer's Redis.
  const memDb = () => createDb(memoryKv(), { log: { warn: () => {} } })
  const appWith = (assistant, opts = {}) => createApp({ store: store(opts.slates), assistant, db: memDb(), log: () => {}, ...opts })

  // 2026-12-14: the free allowance ran out; the panel said so only after a question was
  // typed, and each later question still went to the model.
  it('once the free allowance is used up, says so in the status until midnight UTC and stops asking the model', async () => {
    const a = fake({ reply: vi.fn(async () => { throw new AssistantError('assistant_quota', 429) }) })
    const app = appWith(a)
    const H = { 'X-Requested-With': 'BetPredict' }
    expect((await request(app).get('/api/assistant')).body).toEqual({ configured: true, model: 'm' })
    const first = await request(app).post('/api/assistant').set(H).send({ messages: [user('hi')] })
    expect(first.status).toBe(429)
    expect(first.body.type).toBe(problemType('assistant_quota'))
    const status = (await request(app).get('/api/assistant')).body
    const midnight = new Date(); midnight.setUTCHours(24, 0, 0, 0)
    expect(status).toEqual({ configured: true, model: 'm', quotaUntil: midnight.toISOString() })
    const again = await request(app).post('/api/assistant').set(H).send({ messages: [user('and now?')] })
    expect(again.status).toBe(429)
    expect(again.body.type).toBe(problemType('assistant_quota'))
    expect(a.reply).toHaveBeenCalledTimes(1) // the second question never reached the model
  })
  it('records the used-up allowance from a streamed question too', async () => {
    const a = fake({ reply: vi.fn(async () => { throw new AssistantError('assistant_quota', 429) }) })
    const app = appWith(a)
    const res = await request(app).post('/api/assistant?stream=1').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')] })
    expect(res.text).toContain('event: error')
    expect((await request(app).get('/api/assistant')).body.quotaUntil).toMatch(/T00:00:00.000Z$/)
  })

  it('never calls the model for cross-origin "simple" requests that skip the CORS preflight', async () => {
    // Browsers send text/plain, form and multipart POSTs from any site without a preflight;
    // only JSON is parsed, so such a request must stop at validation and spend nothing.
    const a = fake()
    const app = appWith(a)
    const body = JSON.stringify({ messages: [user('hi')] })
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      const res = await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Origin', 'https://elsewhere.example').set('Content-Type', type).send(body)
      expect(res.status).toBe(400)
      expect(res.body.type).toBe(problemType('invalid_request'))
    }
    expect(a.reply).not.toHaveBeenCalled()
    // And the preflight a JSON POST needs does not allow POST.
    const pre = await request(app).options('/api/assistant').set('Origin', 'https://elsewhere.example').set('Access-Control-Request-Method', 'POST')
    expect(pre.headers['access-control-allow-methods']).not.toMatch(/POST/)
  })

  it('GET reports whether the assistant is configured', async () => {
    const on = await request(appWith(fake())).get('/api/assistant')
    expect(on.body).toEqual({ configured: true, model: 'm' })
    expect(on.headers['cache-control']).toBe('no-store')
    const off = await request(appWith(fake({ configured: false }))).get('/api/assistant')
    expect(off.body).toEqual({ configured: false, model: null })
  })
  it('POST answers from the requested or latest slate', async () => {
    const a = fake()
    const app = appWith(a)
    const res = await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')], focusId: 'ars-che' })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ reply: 'ok', model: 'm', matchIds: [], truncated: false, slateDate: '2026-12-04', conversationId: null }) // signed out: nothing stored
    expect(a.reply).toHaveBeenCalledWith(expect.objectContaining({ slate: normalizeSlate(day), focusId: 'ars-che', messages: [user('hi')] }))
    const missing = await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')], date: '2026-01-01', focusId: 'x'.repeat(201) })
    expect(missing.body.slateDate).toBeNull()
    expect(a.reply).toHaveBeenLastCalledWith(expect.objectContaining({ slate: null, focusId: undefined }))
    const empty = await request(appWith(fake(), { slates: {} })).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')] })
    expect(empty.body.slateDate).toBeNull()
  })
  it('POST validates input before calling the model', async () => {
    const a = fake()
    const app = appWith(a)
    expect((await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [] })).body).toMatchObject({ type: problemType('invalid_request') })
    expect((await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')], date: 'nope' })).body).toMatchObject({ type: problemType('invalid_request'), detail: 'date must be YYYY-MM-DD' })
    const bad = await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Content-Type', 'application/json').send('{oops')
    expect(bad.status).toBe(400)
    expect(bad.body.detail).toBe('body must be valid JSON')
    const big = await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')], pad: 'x'.repeat(70_000) })
    expect(big.status).toBe(413)
    expect(a.reply).not.toHaveBeenCalled()
    expect((await request(appWith(fake({ configured: false }))).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')] })).status).toBe(503)
  })
  it('POST maps assistant errors and hides unexpected ones', async () => {
    const busy = appWith(fake({ reply: async () => { throw new AssistantError('assistant_busy', 429) } }))
    const r = await request(busy).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')] })
    expect(r.status).toBe(429)
    expect(r.body).toMatchObject({ type: problemType('assistant_busy') })
    const broken = appWith(fake({ reply: async () => { throw new Error('bug') } }))
    const b = await request(broken).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')] })
    expect(b.status).toBe(500)
    expect(b.body).toMatchObject({ type: problemType('internal_error'), requestId: b.headers['x-request-id'] })
  })
  it('POST streams tool steps then the reply as Server-Sent Events, uncompressed', async () => {
    const a = fake({ reply: vi.fn(async ({ onStep }) => {
      onStep({ tool: 'find_selections', ok: true })
      onStep({ tool: 'build_accumulator', ok: false })
      return { reply: 'Done.', model: 'm', matchIds: [], truncated: false, actions: [] }
    }) })
    const res = await request(appWith(a)).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Accept', 'text/event-stream').set('Accept-Encoding', 'gzip').send({ messages: [user('hi')] })
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/)
    expect(res.headers['content-encoding']).toBeUndefined()
    expect(res.text).toBe([
      'event: step\ndata: {"tool":"find_selections","ok":true}\n\n',
      'event: step\ndata: {"tool":"build_accumulator","ok":false}\n\n',
      'event: done\ndata: {"reply":"Done.","model":"m","matchIds":[],"truncated":false,"actions":[],"slateDate":"2026-12-04","conversationId":null}\n\n',
    ].join(''))
  })
  it('AI-STREAM-01 ?stream=1 sends a step per tool, then the text, then done with the slip and actions', async () => {
    const slip = { legs: [], stake: 50, currency: 'R' }
    const a = fake({ reply: vi.fn(async ({ onStep, onText }) => {
      onStep({ tool: 'set_stake', ok: true })
      onText({ round: 1, text: 'Stake ' })
      onText({ round: 1, text: 'set.' })
      return { reply: 'Stake set.', model: 'm', matchIds: [], truncated: false, actions: [{ tool: 'set_stake', ok: true }], slip }
    }) })
    const res = await request(appWith(a)).post('/api/assistant?stream=1').set('X-Requested-With', 'BetPredict').send({ messages: [user('R50 stake')] })
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/)
    const events = res.text.trim().split('\n\n').map((b) => [b.match(/^event: (.+)$/m)[1], JSON.parse(b.match(/^data: (.*)$/m)[1])])
    expect(events.map(([e]) => e)).toEqual(['step', 'delta', 'delta', 'done'])
    expect(events.slice(1, 3).map(([, d]) => d.text).join('')).toBe('Stake set.')
    expect(events[3][1]).toMatchObject({ reply: 'Stake set.', slip, actions: [{ tool: 'set_stake', ok: true }] })
  })
  it('AI-STREAM-02 an upstream failure after a step sends an error event and no slip', async () => {
    const a = fake({ reply: async ({ onStep }) => { onStep({ tool: 'build_accumulator', ok: true }); throw new AssistantError('assistant_unavailable', 502) } })
    const res = await request(appWith(a)).post('/api/assistant?stream=1').set('X-Requested-With', 'BetPredict').send({ messages: [user('Build one')] })
    expect(res.text).toBe('event: step\ndata: {"tool":"build_accumulator","ok":true}\n\nevent: error\ndata: {"error":"assistant_unavailable"}\n\n')
    expect(res.text).not.toMatch(/event: done/)
  })
  it('POST streams errors as an event, but rejects bad requests with JSON before streaming', async () => {
    const log = vi.fn()
    const busy = createApp({ store: store(), db: memDb(), assistant: fake({ reply: async () => { throw new AssistantError('assistant_busy', 429) } }), log })
    const r = await request(busy).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Accept', 'text/event-stream').send({ messages: [user('hi')] })
    expect(r.text).toBe('event: error\ndata: {"error":"assistant_busy"}\n\n')
    const broken = createApp({ store: store(), db: memDb(), assistant: fake({ reply: async () => { throw new Error('bug') } }), log })
    const b = await request(broken).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Accept', 'text/event-stream').send({ messages: [user('hi')] })
    expect(b.text).toBe('event: error\ndata: {"error":"assistant_unavailable"}\n\n')
    expect(log).toHaveBeenCalledWith('error', 'request_failed', expect.objectContaining({ error: 'bug' }))
    const bad = await request(appWith(fake())).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Accept', 'text/event-stream').send({ messages: [] })
    expect(bad.status).toBe(400)
    expect(bad.headers['content-type']).toMatch(/json/)
    const off = await request(appWith(fake({ configured: false }))).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Accept', 'text/event-stream').send({ messages: [user('hi')] })
    expect(off.status).toBe(503)
  })
  it('POST has its own tighter rate limit', async () => {
    const app = appWith(fake(), { assistantRatePerMin: 1 })
    expect((await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')] })).status).toBe(200)
    const limited = await request(app).post('/api/assistant').set('X-Requested-With', 'BetPredict').send({ messages: [user('hi')] })
    expect(limited.status).toBe(429)
    expect(limited.body.type).toBe(problemType('rate_limited'))
  })
})

// 2026-12-14: asked for the strongest expert agreement, the live assistant was shown the 40
// earliest matches and missed two 4-of-4 evening games.
describe('the matches shown when the question names none', () => {
  it('takes the best-covered matches first, whatever their kick-off, and lists them by kick-off', () => {
    const early = Array.from({ length: 45 }, (_, i) => match({ id: `e${i}`, home: `Early${i}`, away: `Side${i}`, kickoff: `0${Math.floor(i / 10)}:${String(i % 10)}0`, tips: [tip('sa', 'Match Result', `Early${i} to win`)] }))
    const late = match({ id: 'late', home: 'Juventus', away: 'Monza', kickoff: '19:45', tips: ['sm', 'sk', 'sa', 'sv'].map((src) => tip(src, 'Match Result', 'Juventus to win')) })
    const day = slate('2026-12-14', [{ key: 'football', name: 'Football', matches: [...early, late] }])
    const { text, matchIds } = buildContext({ slate: day, stats: null, question: 'Which match today has the strongest expert agreement?' })
    expect(matchIds).toHaveLength(40)
    expect(matchIds).toContain('late')
    expect(text).toContain('unanimous, Juventus win (4 of 4 providers)')
    // Listed by kick-off: the evening game comes last.
    expect(matchIds.at(-1)).toBe('late')
    expect(matchIds.slice(0, 3)).toEqual(['e0', 'e1', 'e2'])
  })
})

// 2026-12-13: asked how 12 Dec's headline picks did, the live assistant counted the 27 matches
// it was shown ("9 won, 15 lost") instead of the day's 101 won and 115 lost.
describe('the day\'s record in the context', () => {
  const settled = (id, status) => match({ id, home: `H${id}`, away: `A${id}`, tips: [tip('sm', 'Match Result', `H${id} to win`)], result: { status, score: '1-0', tipResults: [status] } })
  const day = slate('2026-12-12', [{ key: 'football', name: 'Football', matches: [settled('a', 'won'), settled('b', 'lost'), settled('c', 'lost'), match({ id: 'd', home: 'Hd', away: 'Ad', tips: [tip('sm', 'Match Result', 'Hd to win')] })] }])
  it('quotes the statistics\' daily row for the slate date, and says the list is a selection', async () => {
    const { dayRecordLine } = await import('../../server/assistant.mjs')
    const stats = { daily: [{ date: '2026-12-12', won: 101, lost: 115, void: 2, pending: 35 }] }
    expect(dayRecordLine(day, stats)).toBe('Results for 2026-12-12 (each match\'s headline pick, as the Results page counts them): 101 won, 115 lost, 2 void, 35 waiting for a result.')
    const { text } = buildContext({ slate: day, stats, focusId: 'a', question: 'how did it go' })
    expect(text).toContain('101 won, 115 lost')
    expect(text).toMatch(/Matches \(1 of 4, a selection: use the Results line above/)
    expect(SYSTEM_PROMPT).toContain('never count the listed matches as if they were all of them')
  })
  it('falls back to counting the slate when the statistics have no row for it', async () => {
    const { dayRecordLine } = await import('../../server/assistant.mjs')
    expect(dayRecordLine(day, { daily: [] }, new Date('2026-12-13T00:00:00Z'))).toContain(': 1 won, 2 lost, 0 void, 1 waiting for a result.')
    expect(dayRecordLine(day, null, new Date('2026-12-13T00:00:00Z'))).toContain('1 won, 2 lost')
  })
})

describe('track record like for like', () => {
  it('adds match-result-only rates and says the overall ones do not rank the sources', () => {
    const s = slate('2026-12-12', [{ key: 'football', name: 'Football', matches: [match()] }], { sources: { sa: { name: 'Statarea' }, sm: { name: 'SportsMole' } } })
    const stats = { predictions: {
      bySource: { sa: { settled: 252, accuracy: 51.6, won: 130, lost: 122 }, sm: { settled: 322, accuracy: 38.8, won: 125, lost: 197 } },
      bySourceMarket: { sa: { 'Match Result': { settled: 252, accuracy: 51.6, won: 130, lost: 122 } }, sm: { 'Match Result': { settled: 100, accuracy: 55, won: 55, lost: 45 }, 'Correct Score': { settled: 100, accuracy: 9, won: 9, lost: 91 } } },
    } }
    const { text } = buildContext({ slate: s, stats, question: 'which source is best' })
    expect(text).toContain('do not rank the sources')
    expect(text.indexOf('[SportsMole] 55%')).toBeLessThan(text.indexOf('[Statarea] 51.6% over 252 settled match-result')) // best first
    expect(text.indexOf('Like for like')).toBeLessThan(text.indexOf('All markets together'))
    expect(SYSTEM_PROMPT).toContain('use the like-for-like match-result rates')
    // Iteration 169: the app's own help page, not one charity's site (BeGambleAware is reported closed).
    expect(SYSTEM_PROMPT).toContain('/responsible-gambling')
    expect(SYSTEM_PROMPT).not.toMatch(/gambleaware/i)
    expect(text).toContain('[SportsMole] 55% over 100 settled match-result picks (55 won, 45 lost)')
    expect(text).toContain('[Statarea] 51.6% over 252 settled match-result picks')
  })
})
