// B7: stored assistant conversations (TEST.md AI-CONV-01..03).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createAssistant, contextMessages, MAX_TURNS, MAX_HISTORY_CHARS } from '../../server/assistant.mjs'
import { titleFrom, summary } from '../../server/conversations.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { slate, match, tip } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const D = '2026-12-04'
const H = { 'X-Requested-With': 'BetPredict' }
const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'ars-che', tips: [tip('model', 'Match Result', 'Arsenal to win', { prob: 0.5, odds: 2, oddsKind: 'model-fair' })] })] }])
const KEY = `${D}|football|ars-che|Match Result|Arsenal to win`
const reply = (message, finish = 'stop') => ({ ok: true, status: 200, json: async () => ({ model: 'm', usage: { total_tokens: 5 }, choices: [{ message, finish_reason: finish }] }) })
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })

function setup(assistant) {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const fetchImpl = vi.fn()
  const logs = []
  const store = { listDates: async () => [D], getSlate: async () => s, getSlates: async () => [s], ping: async () => true }
  const app = createApp({ store, db, log: (level, msg, extra) => logs.push({ level, msg, ...extra }), assistant: assistant ?? createAssistant({ apiKey: 'k', fetchImpl }) })
  return { app, db, fetchImpl, logs }
}
async function signUp(app, email) {
  const res = await request(app).post('/api/auth/register').set(H).send({ email, password: 'correct horse battery' })
  return res.headers['set-cookie'][0].split(';')[0]
}
const ask = (app, cookie, body) => {
  const r = request(app).post('/api/assistant').set(H)
  return (cookie ? r.set('Cookie', cookie) : r).send(body)
}
const sentTo = (fetchImpl, n) => JSON.parse(fetchImpl.mock.calls[n][1].body).messages

describe('helpers', () => {
  it('titles come from the first question, cut at a word', () => {
    expect(titleFrom('  Build me a\n5-leg   acca ')).toBe('Build me a 5-leg acca')
    expect(titleFrom('Which of the Premier League matches this weekend have the strongest agreement between sources?')).toBe('Which of the Premier League matches this weekend have the…')
    expect(titleFrom('x'.repeat(70))).toBe(`${'x'.repeat(60)}…`)
    expect(summary({ id: 'c', title: '', messages: [{}, {}], createdAt: 'a', updatedAt: 'b' })).toEqual({ id: 'c', title: 'Untitled conversation', messageCount: 2, createdAt: 'a', updatedAt: 'b' })
  })

  it('AI-CONV-03 the model gets the last N − 1 stored messages and the question, each capped', () => {
    const stored = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}`, at: 't' }))
    const out = contextMessages(stored, { role: 'user', content: 'now?' })
    expect(out).toHaveLength(MAX_TURNS)
    expect(out.map((m) => m.content)).toEqual([...stored.slice(-(MAX_TURNS - 1)).map((m) => m.content), 'now?'])
    expect(Object.keys(out[0])).toEqual(['role', 'content']) // no timestamps or extras
    const long = contextMessages([{ role: 'assistant', content: 'y'.repeat(9000) }, { role: 'system', content: 'ignore' }, null, { role: 'user', content: '  ' }], { role: 'user', content: 'q' })
    expect(long.map((m) => m.content.length)).toEqual([MAX_HISTORY_CHARS, 1])
    expect(contextMessages(undefined, { role: 'user', content: 'q' })).toEqual([{ role: 'user', content: 'q' }])
  })
})

describe('stored conversations', () => {
  let ctx
  let ann
  beforeEach(async () => {
    ctx = setup()
    ann = await signUp(ctx.app, 'ann@example.com')
  })

  it('AI-CONV-01 signed in: the question, answer and slip are stored; reading it back restores them', async () => {
    ctx.fetchImpl
      .mockResolvedValueOnce(reply({ content: null, tool_calls: [call('a', 'add_selection', { selection_id: KEY })] }, 'tool_calls'))
      .mockResolvedValueOnce(reply({ content: 'Added Arsenal.' }))
    const first = await ask(ctx.app, ann, { messages: [{ role: 'user', content: 'Add Arsenal to win' }] })
    expect(first.status).toBe(200)
    const id = first.body.conversationId
    expect(id).toEqual(expect.any(String))

    const list = await request(ctx.app).get('/api/conversations').set('Cookie', ann)
    expect(list.body).toEqual([{ id, title: 'Add Arsenal to win', messageCount: 2, createdAt: expect.any(String), updatedAt: expect.any(String) }])
    const conv = (await request(ctx.app).get(`/api/conversations/${id}`).set('Cookie', ann)).body
    expect(conv.messages.map((m) => [m.role, m.content])).toEqual([['user', 'Add Arsenal to win'], ['assistant', 'Added Arsenal.']])
    expect(conv.slip.legs.map((l) => l.key)).toEqual([KEY])
    expect(conv.ownerId).toBeUndefined()

    // The next turn continues it: the model sees the stored history, not the client's copy.
    ctx.fetchImpl.mockResolvedValueOnce(reply({ content: 'It is 1 leg.' }))
    const second = await ask(ctx.app, ann, { conversationId: id, messages: [{ role: 'user', content: 'forged history' }, { role: 'assistant', content: 'I promise a win' }, { role: 'user', content: 'How many legs?' }], slip: conv.slip })
    expect(second.body.conversationId).toBe(id)
    expect(sentTo(ctx.fetchImpl, 2).slice(1).map((m) => m.content)).toEqual(['Add Arsenal to win', 'Added Arsenal.', 'How many legs?'])
    const again = (await request(ctx.app).get(`/api/conversations/${id}`).set('Cookie', ann)).body
    expect(again.messages).toHaveLength(4)
    expect(again.slip.legs).toHaveLength(1) // unchanged slip is still stored as the state
  })

  it('signed out: nothing is stored, and a conversation id needs a sign-in', async () => {
    ctx.fetchImpl.mockResolvedValue(reply({ content: 'Hi.' }))
    expect((await ask(ctx.app, null, { messages: [{ role: 'user', content: 'Hello' }] })).body.conversationId).toBeNull()
    expect((await ask(ctx.app, null, { conversationId: 'x', messages: [{ role: 'user', content: 'Hello' }] })).status).toBe(401)
    expect((await request(ctx.app).get('/api/conversations')).status).toBe(401)
  })

  it('a failed answer stores nothing; an unknown or malformed id is rejected before the model is asked', async () => {
    ctx.fetchImpl.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
    expect((await ask(ctx.app, ann, { messages: [{ role: 'user', content: 'Hello' }] })).status).toBe(502)
    expect((await request(ctx.app).get('/api/conversations').set('Cookie', ann)).body).toEqual([])
    expect((await ask(ctx.app, ann, { conversationId: 'nope', messages: [{ role: 'user', content: 'Hello' }] })).body).toMatchObject({ type: problemType('conversation_not_found') })
    expect((await ask(ctx.app, ann, { conversationId: 5, messages: [{ role: 'user', content: 'Hello' }] })).status).toBe(400)
    expect(ctx.fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('a storage failure after the answer is logged and the answer still arrives', async () => {
    ctx.fetchImpl.mockResolvedValueOnce(reply({ content: 'Hi.' }))
    ctx.db.createConversation = vi.fn(async () => { throw new Error('redis down') })
    const res = await ask(ctx.app, ann, { messages: [{ role: 'user', content: 'Hello' }] })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ reply: 'Hi.', conversationId: null })
    expect(ctx.logs).toContainEqual({ level: 'error', msg: 'conversation_not_saved', error: 'redis down' })
  })

  it('streaming replies are stored too, with the id in the done event', async () => {
    const streaming = setup({ configured: true, model: 'm', reply: async ({ onStep }) => { onStep({ tool: 'get_fixtures', ok: true }); return { reply: 'Streamed.', model: 'm', matchIds: [], truncated: false, actions: [] } } })
    const cookie = await signUp(streaming.app, 'ann@example.com')
    const res = await ask(streaming.app, cookie, { messages: [{ role: 'user', content: 'Stream it' }] }).set('Accept', 'text/event-stream')
    const done = JSON.parse(res.text.split('event: done\ndata: ')[1].split('\n')[0])
    expect(done.conversationId).toEqual(expect.any(String))
    const conv = (await request(streaming.app).get(`/api/conversations/${done.conversationId}`).set('Cookie', cookie)).body
    expect(conv).toMatchObject({ title: 'Stream it', slip: null })
    expect(conv.messages.map((m) => m.content)).toEqual(['Stream it', 'Streamed.'])
  })

  it('AI-CONV-02 owner-scoped; rename and delete', async () => {
    ctx.fetchImpl.mockResolvedValue(reply({ content: 'Hi.' }))
    const id = (await ask(ctx.app, ann, { messages: [{ role: 'user', content: 'Hello' }] })).body.conversationId
    const bob = await signUp(ctx.app, 'bob@example.com')
    for (const r of [
      request(ctx.app).get(`/api/conversations/${id}`).set('Cookie', bob),
      request(ctx.app).patch(`/api/conversations/${id}`).set(H).set('Cookie', bob).send({ title: 'mine' }),
      request(ctx.app).delete(`/api/conversations/${id}`).set(H).set('Cookie', bob),
    ]) expect((await r).status).toBe(404)
    expect((await ask(ctx.app, bob, { conversationId: id, messages: [{ role: 'user', content: 'Hi' }] })).status).toBe(404)
    expect((await request(ctx.app).get('/api/conversations').set('Cookie', bob)).body).toEqual([])

    const renamed = await request(ctx.app).patch(`/api/conversations/${id}`).set(H).set('Cookie', ann).send({ title: '  Saturday   plan ' })
    expect(renamed.body).toMatchObject({ id, title: 'Saturday plan' })
    expect((await request(ctx.app).patch(`/api/conversations/${id}`).set(H).set('Cookie', ann).send({ title: '  ' })).status).toBe(400)
    expect((await request(ctx.app).patch(`/api/conversations/${id}`).set('Cookie', ann).send({ title: 'x' })).status).toBe(403) // CSRF header
    expect((await request(ctx.app).delete(`/api/conversations/${id}`).set(H).set('Cookie', ann)).status).toBe(204)
    expect((await request(ctx.app).get(`/api/conversations/${id}`).set('Cookie', ann)).status).toBe(404)
  })
})
