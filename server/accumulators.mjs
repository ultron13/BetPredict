// Saved accumulators API (backlog B4). Owner-scoped: every route needs a signed-in user,
// and another user's id is a 404 (never a 403), so ids do not reveal what exists.
//
//   GET    /api/accumulators?category=   the user's saved accumulators, graded, newest first
//   POST   /api/accumulators             save { name, legs, stake, currency, placedAt?, source? } → 201
//   POST   /api/accumulators/import      { items: [...] } from this browser; each clientId once
//   GET    /api/accumulators/:id         one, graded
//   PUT    /api/accumulators/:id         edit name, legs, stake, currency, placedAt, cashOut
//   DELETE /api/accumulators/:id         204
//   POST   /api/accumulators/:id/duplicate   a copy with a new id (not placed, no results)
//
// The server never trusts client totals: combined odds, returns and chance come from
// slipSummary over the stored legs, and leg grades from the retained slates.
import express from 'express'
import { noIdempotency } from './idempotency.mjs'
import { slipSummary, gradeWithStored, slipStatus, settleTracked, accaCategories } from '../shared/slip.mjs'
import { DbError, MAX_SAVED_PER_USER } from '../scripts/lib/db.mjs'

export const CATEGORIES = ['low-leg', 'medium', 'high-variance', 'daily', 'weekend', 'custom', 'betpredict']
export const MAX_IMPORT = 50

// Categories now live in shared/slip.mjs (the Tracker uses them too); re-exported here.
export { sizeCategory, accaCategories as categories } from '../shared/slip.mjs'

/** The API view: stored fields plus server-computed summary, grades and status. */
export function view(acca, slatesByDate) {
  const { grades } = gradeWithStored(acca, slatesByDate)
  const settled = settleTracked(acca, grades)
  const { ownerId: _o, ver: _v, ...rest } = acca // ver: internal write counter (B-20)
  return { ...rest, summary: slipSummary(acca), grades, status: settled.status ?? slipStatus(grades), returns: settled.returns ?? null, profit: settled.profit ?? null, categories: accaCategories(acca) }
}

/** Express router. `getDb` resolves the database; `loadSlates` → Map date → slate. */
export function accumulatorsRouter({ getDb, requireUser, loadSlates, idempotent = noIdempotency }) {
  const r = express.Router()
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  // Idempotency-Key (server/idempotency.mjs) after the body parser: the body is fingerprinted.
  r.use(requireUser, express.json({ limit: '64kb' }), idempotent)
  r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  const notFound = (res) => res.status(404).json({ error: 'not_found' })
  const bodyObject = (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) { res.status(400).json({ error: 'invalid_request', message: 'body must be a JSON object' }); return null }
    return req.body
  }
  /** Grade, and store any newly final leg results so they outlive the 31-day slates. */
  async function present(db, userId, acca, slates) {
    const { results } = gradeWithStored(acca, slates)
    const stored = results ? await db.updateAccumulator(userId, acca.id, { results }) : acca
    return view(stored, slates)
  }
  const limitError = (e, res) => {
    if (e instanceof DbError && e.code === 'limit') { res.status(409).json({ error: 'limit', message: `You can keep at most ${MAX_SAVED_PER_USER} saved accumulators. Delete some first.` }); return true }
    return false
  }

  r.get('/', route(async (req, res) => {
    const cat = req.query.category
    if (cat !== undefined && !CATEGORIES.includes(cat)) return res.status(400).json({ error: 'invalid_category', message: `category must be one of ${CATEGORIES.join(', ')}` })
    const db = await getDb()
    const slates = await loadSlates()
    const items = []
    for (const a of await db.listAccumulators(req.user.id, MAX_SAVED_PER_USER)) items.push(await present(db, req.user.id, a, slates))
    res.json(cat ? items.filter((a) => a.categories.includes(cat)) : items)
  }))

  r.post('/', route(async (req, res) => {
    const body = bodyObject(req, res)
    if (!body) return
    const db = await getDb()
    try {
      const a = await db.saveAccumulator(req.user.id, { ...body, results: {} })
      res.status(201).json(view(a, await loadSlates()))
    } catch (e) {
      if (!limitError(e, res)) throw e
    }
  }))

  r.post('/import', route(async (req, res) => {
    const items = req.body?.items
    if (!Array.isArray(items) || items.length > MAX_IMPORT) return res.status(400).json({ error: 'invalid_request', message: `items must be an array of at most ${MAX_IMPORT}` })
    const db = await getDb()
    const existing = new Set((await db.listAccumulators(req.user.id, MAX_SAVED_PER_USER)).map((a) => a.clientId).filter(Boolean))
    let imported = 0
    let skipped = 0
    for (const it of items) {
      const clientId = typeof it?.id === 'string' ? it.id : it?.clientId
      // Each browser item comes over once: a repeat import (another tab, a retry) is skipped.
      if (!it || typeof it !== 'object' || !clientId || existing.has(clientId) || !Array.isArray(it.legs) || !it.legs.length) { skipped++; continue }
      try {
        await db.saveAccumulator(req.user.id, { ...it, clientId })
      } catch (e) {
        if (e instanceof DbError && e.code === 'limit') { skipped += items.length - imported - skipped; break }
        throw e
      }
      existing.add(clientId)
      imported++
    }
    res.json({ imported, skipped })
  }))

  r.get('/:id', route(async (req, res) => {
    const db = await getDb()
    const a = await db.getAccumulator(req.user.id, req.params.id)
    if (!a) return notFound(res)
    res.json(await present(db, req.user.id, a, await loadSlates()))
  }))

  r.put('/:id', route(async (req, res) => {
    const body = bodyObject(req, res)
    if (!body) return
    const db = await getDb()
    // Leg results come from grading, never from the client.
    const { results: _r, source: _s, clientId: _c, ifRev, ...patch } = body
    // Optional precondition (B-04): the revision the client last saw. Without it the edit
    // applies as before (last write wins).
    if (ifRev !== undefined && !(Number.isInteger(ifRev) && ifRev >= 0)) return res.status(400).json({ error: 'invalid_request', message: 'ifRev must be a whole number' })
    let a
    try {
      a = await db.updateAccumulator(req.user.id, req.params.id, patch, { ifRev })
    } catch (e) {
      if (!(e instanceof DbError && e.code === 'conflict')) throw e
      return res.status(409).json({ error: 'conflict', message: 'This accumulator was changed somewhere else. The latest version is shown.', current: view(/** @type {DbError & { current?: object }} */ (e).current, await loadSlates()) })
    }
    if (!a) return notFound(res)
    res.json(await present(db, req.user.id, a, await loadSlates()))
  }))

  r.delete('/:id', route(async (req, res) => {
    const ok = await (await getDb()).deleteAccumulator(req.user.id, req.params.id)
    if (!ok) return notFound(res)
    res.status(204).end()
  }))

  r.post('/:id/duplicate', route(async (req, res) => {
    const db = await getDb()
    const a = await db.getAccumulator(req.user.id, req.params.id)
    if (!a) return notFound(res)
    try {
      const copy = await db.saveAccumulator(req.user.id, { ...a, name: `${a.name || 'Accumulator'} (copy)`.slice(0, 60), placedAt: null, results: {}, cashOut: null, clientId: null })
      res.status(201).json(view(copy, await loadSlates()))
    } catch (e) {
      if (!limitError(e, res)) throw e
    }
  }))

  return r
}
