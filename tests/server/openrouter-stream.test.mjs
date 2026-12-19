import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { chatStream, OPENROUTER_URL } from '../../scripts/lib/openrouter.mjs'
import { createAssistant } from '../../server/assistant.mjs'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { slate, partial } from '../fixtures.mjs'

const enc = new TextEncoder()
/**
 * A fetch Response-like object streaming the given raw chunks.
 * @param {string[]} chunks @param {{ ok?: boolean, status?: number }} [opts] @returns {Response}
 */
function streamed(chunks, { ok = true, status = 200 } = {}) {
  const body = new ReadableStream({
    start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close() },
  })
  return partial({ ok, status, body })
}
const data = (obj) => `data: ${JSON.stringify(obj)}\n\n`
const delta = (d, extra = {}) => data({ model: 'served', choices: [{ delta: d, ...extra }] })

describe('chatStream', () => {
  it('streams text, reports usage and model, and ignores comments, CRLF and [DONE]', async () => {
    const fetchImpl = vi.fn(async (/** @type {string} */ _url, /** @type {RequestInit} */ _init) => streamed([
      ': OPENROUTER PROCESSING\n\n',
      delta({ content: 'Hel' }),
      'data: {"choices":[{"delta":{"content":"lo"}}]}\r\n\r\n',
      'data: not json\n\n',
      data({ choices: [] }),
      data({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 12 } }),
      'data: [DONE]',
    ]))
    const onText = vi.fn()
    const out = await chatStream({ apiKey: 'k', model: 'm', messages: [], onText, fetchImpl })
    expect(out).toEqual({ text: 'Hello', model: 'served', tokens: 12, truncated: false, toolCalls: [] })
    expect(onText.mock.calls.map((c) => c[0])).toEqual(['Hel', 'lo'])
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(OPENROUTER_URL)
    expect(JSON.parse(String(init.body))).toMatchObject({ stream: true, model: 'm' })
  })

  it('assembles tool calls from fragments split across chunks', async () => {
    const out = await chatStream({ apiKey: 'k', messages: [], tools: [{ type: 'function' }], toolChoice: 'none', fetchImpl: async () => streamed([
      delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'set_', arguments: '{"sta' } }] }),
      // The same event split across two chunks (line ending arrives later).
      `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'stake', arguments: 'ke": 5}' } }] } }] })}\n`,
      '\n',
      delta({ tool_calls: [{ index: 1, id: 'c2', function: { name: 'get_accumulator' } }] }, { finish_reason: 'tool_calls' }),
      delta({ tool_calls: [{ function: { arguments: '' } }] }), // no index, no name: dropped
    ]) })
    expect(out.toolCalls).toEqual([
      { id: 'c1', name: 'set_stake', arguments: '{"stake": 5}' },
      { id: 'c2', name: 'get_accumulator', arguments: '{}' },
    ])
    expect(out.text).toBe('')
  })

  it('maps failures to the same error codes as chat()', async () => {
    const run = (fetchImpl) => chatStream({ apiKey: 'k', messages: [], fetchImpl })
    await expect(run(async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }) })).rejects.toMatchObject({ code: 'timeout' })
    await expect(run(async () => { throw new Error('dns') })).rejects.toMatchObject({ code: 'network' })
    await expect(run(async () => ({ ok: false, status: 429 }))).rejects.toMatchObject({ code: 'rate_limited' })
    await expect(run(async () => ({ ok: false, status: 500 }))).rejects.toMatchObject({ code: 'upstream', status: 500 })
    await expect(run(async () => streamed([data({ error: { code: 429 } })]))).rejects.toMatchObject({ code: 'rate_limited' })
    await expect(run(async () => streamed([data({ error: { code: 502 } })]))).rejects.toMatchObject({ code: 'upstream', status: 502 })
    await expect(run(async () => streamed([data({ choices: [{ delta: {}, finish_reason: 'length' }] })]))).rejects.toMatchObject({ code: 'empty', finish: 'length' })
    const broken = { ok: true, status: 200, body: new ReadableStream({ start(c) { c.error(new Error('reset')) } }) }
    await expect(run(async () => broken)).rejects.toMatchObject({ code: 'network' })
    const aborted = { ok: true, status: 200, body: new ReadableStream({ start(c) { c.error(Object.assign(new Error('a'), { name: 'AbortError' })) } }) }
    await expect(run(async () => aborted)).rejects.toMatchObject({ code: 'timeout' })
  })

  it('flags a truncated answer and keeps a final line without a newline', async () => {
    const out = await chatStream({ apiKey: 'k', messages: [], appUrl: 'https://x', fetchImpl: async () => streamed([delta({ content: 'Cut' }), 'data: {"choices":[{"delta":{"content":" off"},"finish_reason":"length"}]}']) })
    expect(out).toMatchObject({ text: 'Cut off', truncated: true })
  })
})

describe('assistant streaming', () => {
  const day = slate('2026-12-04')
  it('streams each round tagged with its round number, and still runs tools', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(streamed([delta({ content: 'Let me look. ' }), delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'get_accumulator', arguments: '{}' } }] })]))
      .mockResolvedValueOnce(streamed([delta({ content: 'Your slip ' }), delta({ content: 'is empty.' })]))
    const onText = vi.fn(); const onStep = vi.fn()
    const out = await createAssistant({ apiKey: 'k', fetchImpl }).reply({ messages: [{ role: 'user', content: 'q' }], slate: day, onText, onStep })
    expect(out.reply).toBe('Your slip is empty.')
    expect(onText.mock.calls.map((c) => c[0])).toEqual([{ round: 0, text: 'Let me look. ' }, { round: 1, text: 'Your slip ' }, { round: 1, text: 'is empty.' }])
    expect(onStep).toHaveBeenCalledWith({ tool: 'get_accumulator', ok: true })
  })

  it('the API forwards text as "delta" events before "done"', async () => {
    const store = { listDates: async () => ['2026-12-04'], getSlate: async () => day, getSlates: async () => [day], ping: async () => true }
    const assistant = createAssistant({ apiKey: 'k', fetchImpl: async () => streamed([delta({ content: 'Hi ' }), delta({ content: 'there.' })]) })
    const res = await request(createApp({ store, assistant, db: createDb(memoryKv(), { log: { warn: () => {} } }), log: () => {} })).post('/api/assistant').set('X-Requested-With', 'BetPredict').set('Accept', 'text/event-stream').send({ messages: [{ role: 'user', content: 'q' }] })
    const events = res.text.trim().split('\n\n').map((b) => b.split('\n')[0])
    expect(events).toEqual(['event: delta', 'event: delta', 'event: done'])
    expect(res.text).toContain('data: {"round":0,"text":"Hi "}')
    expect(res.text).toContain('"reply":"Hi there."')
  })
})
