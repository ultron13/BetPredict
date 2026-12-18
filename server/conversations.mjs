// Assistant conversations of the signed-in user (backlog B7). Owner-scoped: another
// user's id is a 404, never a 403. Messages are added by POST /api/assistant, not here.
//
//   GET    /api/conversations        newest activity first: { id, title, messageCount, updatedAt }
//   GET    /api/conversations/:id    { id, title, messages: [{ role, content, at }], slip, ... }
//   PATCH  /api/conversations/:id    { title } → the conversation summary
//   DELETE /api/conversations/:id    204
import express from 'express'
import { noIdempotency } from './idempotency.mjs'

export const MAX_LISTED = 50

/** A list entry: no message bodies. */
export const summary = (c) => ({ id: c.id, title: c.title || 'Untitled conversation', messageCount: c.messages.length, createdAt: c.createdAt, updatedAt: c.updatedAt })

/** The full conversation for the owner (without the owner id). */
export function full(c) {
  const { ownerId: _o, ...rest } = c
  return { ...rest, title: c.title || 'Untitled conversation' }
}

/** A title from the first question: whitespace collapsed, cut at a word near 60 characters. */
export function titleFrom(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= 60) return t
  const cut = t.slice(0, 60)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > 30 ? cut.slice(0, sp) : cut).trim()}…`
}

export function conversationsRouter({ getDb, requireUser, idempotent = noIdempotency }) {
  const r = express.Router()
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  r.use(requireUser, express.json({ limit: '4kb' }), idempotent)
  r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  const notFound = (res) => res.status(404).json({ error: 'not_found' })

  r.get('/', route(async (req, res) => {
    res.json((await (await getDb()).listConversations(req.user.id, MAX_LISTED)).map(summary))
  }))
  r.get('/:id', route(async (req, res) => {
    const c = await (await getDb()).getConversation(req.user.id, req.params.id)
    if (!c) return notFound(res)
    res.json(full(c))
  }))
  r.patch('/:id', route(async (req, res) => {
    const title = req.body?.title
    if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'invalid_request', message: 'title must be a non-empty string' })
    const c = await (await getDb()).renameConversation(req.user.id, req.params.id, title)
    if (!c) return notFound(res)
    res.json(summary(c))
  }))
  r.delete('/:id', route(async (req, res) => {
    if (!(await (await getDb()).deleteConversation(req.user.id, req.params.id))) return notFound(res)
    res.status(204).end()
  }))
  return r
}
