// Turning notices to this device on and off (iteration 151). Signed in only: an account's break
// then stops them on every device, and signing out ends them (each device belongs to its session).
//
//   GET    /api/push/key      { key } the site's public key, which the browser subscribes with
//   PUT    /api/push/device   { subscription, matches, tickets, ticketsSeen, matchesSeen, follow, timeZone } → 204
//   DELETE /api/push/device   { endpoint } → 204
import express from 'express'
import { MAX_FOLLOWED } from '../shared/following.mjs'
import { isPushAddress } from './push-notices.mjs'

const text = (/** @type {unknown} */ v, /** @type {number} */ max) => (typeof v === 'string' && v && v.length <= max ? v : null)
/** A base64url value of exactly `bytes` bytes. @param {unknown} v @param {number} bytes */
const encoded = (v, bytes) => (typeof v === 'string' && /^[A-Za-z0-9_-]+=*$/.test(v) && Buffer.from(v, 'base64url').length === bytes ? v : null)
/** @param {unknown} v */
function zone(v) {
  const z = text(v, 64)
  try { return z && new Intl.DateTimeFormat('en', { timeZone: z }) ? z : null } catch { return null }
}

/**
 * What a browser sent, checked; null when it cannot be used.
 * @param {Record<string, unknown> | null | undefined} body
 */
export function readDevice(body) {
  const s = /** @type {{ endpoint?: unknown, keys?: { p256dh?: unknown, auth?: unknown } } | null | undefined} */ (body?.subscription)
  const p256dh = encoded(s?.keys?.p256dh, 65)
  const auth = encoded(s?.keys?.auth, 16)
  if (!s || !isPushAddress(s.endpoint) || !p256dh || !auth || !Array.isArray(body?.follow)) return null
  /** @type {import('../shared/following.mjs').Followed[]} */
  const follow = body.follow.slice(0, MAX_FOLLOWED).flatMap((/** @type {Record<string, unknown> | null} */ f) => {
    const sport = text(f?.sport, 40), name = text(f?.name, 120)
    return sport && name ? [{ sport, name, ...(f?.kind === 'competition' ? { kind: /** @type {const} */ ('competition') } : {}) }] : []
  })
  const seen = text(body.ticketsSeen, 10)
  const closed = body.matchesSeen && typeof body.matchesSeen === 'object' ? Object.entries(body.matchesSeen) : []
  const matchesSeen = Object.fromEntries(closed.flatMap(([key, v]) => {
    const at = text(v, 40)
    return key.length <= 300 && at && Number.isFinite(Date.parse(at)) ? [/** @type {[string, string]} */ ([key, at])] : []
  }).slice(-MAX_FOLLOWED))
  return {
    endpoint: s.endpoint, keys: { p256dh, auth }, matches: body.matches === true, tickets: body.tickets === true,
    // Only what a notice needs: the followed names are not kept for someone who wants no match notices.
    follow: body.matches === true ? follow : [],
    matchesSeen: body.matches === true ? matchesSeen : {},
    ticketsSeen: seen && /^\d{4}-\d{2}-\d{2}$/.test(seen) ? seen : null, timeZone: zone(body.timeZone),
  }
}

/**
 * @param {{ getDb: () => Promise<import('../scripts/lib/db.mjs').Db>, requireUser: import('express').RequestHandler, enabled: boolean }} deps
 */
export function pushRouter({ getDb, requireUser, enabled }) {
  const r = express.Router()
  /** @param {(req: import('express').Request, res: import('express').Response) => unknown} fn @returns {import('express').RequestHandler} */
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  r.use(requireUser, express.json({ limit: '32kb' }))
  r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  const off = (/** @type {import('express').Response} */ res) => res.status(503).json({ error: 'push_off', message: 'Notices to a device are switched off.' })

  r.get('/key', route(async (_req, res) => {
    if (!enabled) return off(res)
    res.json({ key: (await (await getDb()).pushKeys()).publicKey })
  }))
  r.put('/device', route(async (req, res) => {
    if (!enabled) return off(res)
    const device = readDevice(req.body)
    if (!device) return res.status(400).json({ error: 'invalid_request', message: 'This browser\'s subscription could not be used.' })
    await (await getDb()).savePushDevice(String(req.user?.id), req.sessionToken, device)
    res.status(204).end()
  }))
  r.delete('/device', route(async (req, res) => {
    const endpoint = text(req.body?.endpoint, 1000)
    if (!endpoint) return res.status(400).json({ error: 'invalid_request', message: 'endpoint is required.' })
    const db = await getDb()
    await db.deletePushDevice(String(req.user?.id), db.pushDeviceId(endpoint))
    res.status(204).end()
  }))
  return r
}
