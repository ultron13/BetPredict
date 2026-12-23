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

/**
 * A stored conversation (scripts/lib/db.mjs).
 * @typedef {{ id: string, ownerId?: string, title?: string, messages: unknown[], createdAt?: string, updatedAt?: string, [k: string]: unknown }} Conversation
 */
/**
 * The conversation methods of the database (scripts/lib/db.mjs).
 * @typedef {{
 *   listConversations: (ownerId: string, limit: number) => Promise<Conversation[]>,
 *   getConversation: (ownerId: string, id: string) => Promise<Conversation | null>,
 *   renameConversation: (ownerId: string, id: string, title: string) => Promise<Conversation | null>,
 *   deleteConversation: (ownerId: string, id: string) => Promise<boolean>,
 * }} ConversationDb
 */
/** @typedef {import('express').Request} Req */
/** @typedef {import('express').Response} Res */
/** @typedef {import('express').RequestHandler} Handler */

/** A list entry: no message bodies. */
export const summary = (/** @type {Conversation} */ c) => ({ id: c.id, title: c.title || 'Untitled conversation', messageCount: c.messages.length, createdAt: c.createdAt, updatedAt: c.updatedAt })

/**
 * The full conversation for the owner (without the owner id and the internal write counter).
 * @param {Conversation} c
 */
export function full(c) {
  const { ownerId: _o, ver: _v, ...rest } = c
  return { ...rest, title: c.title || 'Untitled conversation' }
}

/** A title from the first question: whitespace collapsed, cut at a word near 60 characters. */
export function titleFrom(/** @type {unknown} */ text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= 60) return t
  const cut = t.slice(0, 60)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > 30 ? cut.slice(0, sp) : cut).trim()}…`
}

/**
 * @param {{ getDb: () => Promise<ConversationDb>, requireUser: Handler, idempotent?: Handler }} deps
 */
export function conversationsRouter({ getDb, requireUser, idempotent = noIdempotency }) {
  const r = express.Router()
  /** @param {(req: Req, res: Res) => unknown} fn @returns {Handler} */
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  // requireUser runs first, so every handler below has a signed-in user.
  const uid = (/** @type {Req} */ req) => String(req.user?.id)
  const param = (/** @type {Req} */ req) => String(req.params.id)
  r.use(requireUser, express.json({ limit: '4kb' }), idempotent)
  r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  const notFound = (/** @type {Res} */ res) => res.status(404).json({ error: 'not_found' })

  r.get('/', route(async (req, res) => {
    res.json((await (await getDb()).listConversations(uid(req), MAX_LISTED)).map(summary))
  }))
  r.get('/:id', route(async (req, res) => {
    const c = await (await getDb()).getConversation(uid(req), param(req))
    if (!c) return notFound(res)
    res.json(full(c))
  }))
  r.patch('/:id', route(async (req, res) => {
    const title = req.body?.title
    if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'invalid_request', message: 'title must be a non-empty string' })
    const c = await (await getDb()).renameConversation(uid(req), param(req), title)
    if (!c) return notFound(res)
    res.json(summary(c))
  }))
  r.delete('/:id', route(async (req, res) => {
    if (!(await (await getDb()).deleteConversation(uid(req), param(req)))) return notFound(res)
    res.status(204).end()
  }))
  return r
}
