// The signed-in reader's own calls, kept in their account (iteration 210; what a call is: shared/calls.mjs).
// Every answer holds the whole list, so the page shows what the account has, not what it hoped it has.
//
//   GET    /api/calls             { calls }, with the results the kept days hold
//   POST   /api/calls             { call }: add one, or change the one on the same game; 409 once the match has started
//   POST   /api/calls/import      { calls }: those made in a browser while signed out; a game already called stays as it is
//   DELETE /api/calls             all of them
//   DELETE /api/calls/:date/:sport/:matchId   one
import express from 'express'
import { MAX_CALLS, callKey, cleanCalls, mergeCalls, settleCalls, withCall } from '../shared/calls.mjs'

/** @typedef {import('../shared/calls.mjs').Call} Call */
/** @typedef {Pick<import('../scripts/lib/db.mjs').Db, 'getCalls' | 'updateCalls'>} CallsDb */

/**
 * @param {{ getDb: () => Promise<CallsDb>, requireUser: import('express').RequestHandler,
 *   loadSlates: () => Promise<unknown>, log?: (level: string, msg: string, extra?: Record<string, unknown>) => void }} deps
 */
export function callsRouter({ getDb, requireUser, loadSlates, log = () => {} }) {
  const r = express.Router()
  const uid = (/** @type {import('express').Request} */ req) => String(req.user?.id)
  /** @param {(req: import('express').Request, res: import('express').Response) => unknown} fn @returns {import('express').RequestHandler} */
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  // A full browser list is about 150 kB.
  r.use(requireUser, express.json({ limit: '512kb' }))
  r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  /** @param {Call[]} calls */
  const settled = async (calls) => settleCalls(calls, /** @type {Parameters<typeof settleCalls>[1]} */ (await loadSlates()))
  const bad = (/** @type {import('express').Response} */ res, /** @type {string} */ message) => res.status(400).json({ error: 'invalid_request', message })

  /** `calls`: null when the account was deleted at that moment, so nothing was saved. @param {import('express').Response} res @param {Call[] | null} calls */
  const answer = (res, calls) => (calls ? res.json({ calls }) : res.status(401).json({ error: 'unauthenticated', message: 'Sign in to continue.' }))

  r.get('/', route(async (req, res) => {
    const db = await getDb()
    const calls = await db.getCalls(uid(req))
    if (!calls.length) return res.json({ calls })
    let next = calls
    try {
      // Kept, so that a result outlives the 31 days of match lists.
      next = await settled(calls)
      if (next !== calls) next = await db.updateCalls(uid(req), settled) ?? next
    } catch (e) {
      // The calls are still worth showing without their latest results.
      log('warn', 'calls_not_settled', { error: e instanceof Error ? e.message : String(e) })
    }
    res.json({ calls: next })
  }))

  r.post('/', route(async (req, res) => {
    // The time is ours, and a result is never taken from the browser here.
    const raw = req.body?.call
    const [call] = cleanCalls([{ ...(raw && typeof raw === 'object' ? raw : {}), at: new Date().toISOString(), outcome: undefined, score: undefined }])
    if (!call) return bad(res, 'call must name a match and its kick-off, and give whole chances that add up to 100')
    if (!(Date.parse(call.kickoffUtc) > Date.now())) return res.status(409).json({ error: 'started', message: 'This match has started, so calls are closed.' })
    answer(res, await (await getDb()).updateCalls(uid(req), (list) => withCall(list, call)))
  }))

  r.post('/import', route(async (req, res) => {
    const raw = req.body?.calls
    if (!Array.isArray(raw) || raw.length > MAX_CALLS) return bad(res, `calls must be an array of at most ${MAX_CALLS}`)
    const calls = cleanCalls(raw)
    answer(res, await (await getDb()).updateCalls(uid(req), (list) => mergeCalls(list, calls)))
  }))

  r.delete('/', route(async (req, res) => {
    answer(res, await (await getDb()).updateCalls(uid(req), () => []))
  }))

  r.delete('/:date/:sport/:matchId', route(async (req, res) => {
    const { date, sport, matchId } = req.params
    const key = callKey({ date: String(date), sport: String(sport), matchId: String(matchId) })
    answer(res, await (await getDb()).updateCalls(uid(req), (list) => (list.some((c) => callKey(c) === key) ? list.filter((c) => callKey(c) !== key) : list)))
  }))
  return r
}
