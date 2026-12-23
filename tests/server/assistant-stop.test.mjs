// Iteration 93 (code review F15): the assistant went on calling the model, and running its tools,
// after the user had closed the panel, against a shared allowance of 50 requests a day.
import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createAssistant } from '../../server/assistant.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { chat, chatStream } from '../../scripts/lib/openrouter.mjs'
import { problemType } from '../../shared/problem.mjs'
import { slate, match } from '../fixtures.mjs'

const D = '2026-12-04'
const day = slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'ars-che' })] }])
const H = { 'X-Requested-With': 'BetPredict' }
const ASK = '3f2b8c1e-0a4d-4b6e-9c1f-2d7e5a9b0c3d'
const OTHER = '3f2b8c1e-0a4d-4b6e-9c1f-2d7e5a9b0c3e'
const toolCall = () => new Response(JSON.stringify({ model: 'm', choices: [{ message: { content: '', tool_calls: [{ id: '1', type: 'function', function: { name: 'set_stake', arguments: '{"stake":5}' } }] } }] }))
const answer = () => new Response(JSON.stringify({ model: 'm', choices: [{ message: { content: 'Done.' } }] }))

/** @param {(init: RequestInit, n: number) => Promise<Response>} model answers the n-th model call */
function setup(model) {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  let n = 0
  const fetchImpl = vi.fn((/** @type {string} */ _url, /** @type {RequestInit} */ init) => model(init, ++n))
  const log = vi.fn()
  const app = createApp({
    store: { listDates: async () => [D], getSlate: async () => day, ping: async () => true },
    db, log, assistant: createAssistant({ apiKey: 'k', fetchImpl, log }),
  })
  return { app, db, fetchImpl, log, used: vi.spyOn(db, 'recordToolUse') }
}
const ask = (/** @type {import('express').Express} */ app, extra = {}) => request(app).post('/api/assistant').set(H).send({ messages: [{ role: 'user', content: 'hi' }], ...extra })
const stop = (/** @type {import('express').Express} */ app, /** @type {unknown} */ askId) => request(app).post('/api/assistant/stop').set(H).send({ askId })

describe('ending an answer nobody waits for', () => {
  it('a stop during a model call: no tool runs and the model is not called again', async () => {
    const t = setup(async () => { expect((await stop(t.app, ASK)).status).toBe(204); return toolCall() })
    const res = await ask(t.app, { askId: ASK })
    expect(res.body.type).toBe(problemType('assistant_stopped'))
    expect(t.fetchImpl).toHaveBeenCalledTimes(1)
    expect(t.used).not.toHaveBeenCalled()
    expect(t.log).toHaveBeenCalledWith('info', 'assistant_stopped', expect.anything())
    expect(t.log.mock.calls.filter(([level]) => level === 'error')).toEqual([])
  })

  it("another question's stop changes nothing, and a question without an id is answered", async () => {
    const t = setup(async (_i, n) => { if (n === 1) await stop(t.app, OTHER); return n === 1 ? toolCall() : answer() })
    expect((await ask(t.app, { askId: ASK })).body.reply).toBe('Done.')
    expect(t.fetchImpl).toHaveBeenCalledTimes(2)
    expect((await ask(t.app)).body.reply).toBe('Done.')
  })

  it('a closed connection ends the model call in progress', async () => {
    /** @type {(s: AbortSignal) => void} */
    let started = () => {}
    const inCall = new Promise((/** @type {(s: AbortSignal) => void} */ r) => { started = r })
    const t = setup((init) => new Promise((_r, reject) => {
      const s = /** @type {AbortSignal} */ (init.signal)
      s.addEventListener('abort', () => reject(s.reason))
      started(s)
    }))
    const server = t.app.listen(0, '127.0.0.1')
    try {
      await new Promise((r) => server.once('listening', r))
      const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
      const ctrl = new AbortController()
      const sent = fetch(`http://127.0.0.1:${port}/api/assistant?stream=1`, { method: 'POST', signal: ctrl.signal, headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) }).then((r) => r.text()).catch(() => null)
      const signal = await inCall
      expect(signal.aborted).toBe(false)
      ctrl.abort()
      await sent
      await vi.waitFor(() => expect(t.log).toHaveBeenCalledWith('info', 'assistant_stopped', expect.anything()))
      expect(signal.aborted).toBe(true)
      expect(t.fetchImpl).toHaveBeenCalledTimes(1)
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })

  it('takes only a UUID, on both routes', async () => {
    const t = setup(async () => answer())
    for (const bad of [undefined, 'x', 7, `${ASK}x`]) expect((await stop(t.app, bad)).status).toBe(400)
    expect((await ask(t.app, { askId: 'x' })).status).toBe(400)
    expect(t.fetchImpl).not.toHaveBeenCalled()
  })

  it('a database failure while checking does not lose the answer', async () => {
    const t = setup(async () => { vi.spyOn(t.db, 'cacheGet').mockRejectedValue(new Error('down')); return answer() })
    expect((await ask(t.app, { askId: ASK })).body.reply).toBe('Done.')
  })
})

describe('time limits on a model call', () => {
  const hang = (/** @type {string} */ _u, /** @type {RequestInit} */ init) => new Promise((/** @type {(r: Response) => void} */ _r, reject) => { const s = /** @type {AbortSignal} */ (init.signal); s.addEventListener('abort', () => reject(s.reason)) })
  const base = { apiKey: 'k', messages: [] }
  it("the reply's own limit reads as a timeout, a stop as aborted, streamed or not", async () => {
    for (const call of [chat, chatStream]) {
      await expect(call({ ...base, fetchImpl: hang, signal: AbortSignal.timeout(10) })).rejects.toMatchObject({ code: 'timeout' })
      await expect(call({ ...base, fetchImpl: hang, timeoutMs: 10 })).rejects.toMatchObject({ code: 'timeout' })
      const ctrl = new AbortController()
      const p = call({ ...base, fetchImpl: hang, signal: ctrl.signal })
      ctrl.abort()
      await expect(p).rejects.toMatchObject({ code: 'aborted' })
    }
  })
  it('a body that never ends is cut off too', async () => {
    const slow = async (/** @type {string} */ _u, /** @type {RequestInit} */ init) => new Response(new ReadableStream({ start(c) { const s = /** @type {AbortSignal} */ (init.signal); s.addEventListener('abort', () => c.error(s.reason)) } }))
    await expect(chat({ ...base, fetchImpl: slow, timeoutMs: 10 })).rejects.toMatchObject({ code: 'timeout' })
  })
})
