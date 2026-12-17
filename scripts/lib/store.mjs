// Redis-backed store for daily prediction slates and their settlement results.
// Retention: each slate is kept for ~31 days (TTL); a sorted index lets us list
// and prune the rolling one-month window. Redis is the source of truth.

import { createClient } from 'redis'

export const RETAIN_DAYS = 31
export const TTL_SECONDS = RETAIN_DAYS * 24 * 60 * 60
const redisUrl = () => process.env.REDIS_URL || 'redis://127.0.0.1:6379'

export const KEY = (date) => `slate:${date}`
export const INDEX = 'slate:index'
// Bumped on every slate write and prune: a summary computed from the slates (the stats, the
// dates index) is reused only while the revision it was computed at is still current.
export const REV = 'slate:rev'
const SUMMARY = (name) => `summary:${name}`

export const epochDay = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)

let client
let connecting

// A client that never connected gives up after this many retries: a request (or a Vercel
// Function) then fails within about two connect timeouts instead of waiting through the whole
// reconnect schedule (measured before V-8: 39 s against an unreachable host). Once connected,
// short outages are retried longer; commands still fail fast meanwhile (no offline queue).
export const FIRST_CONNECT_RETRIES = 1
// 21 retries (node-redis counts from 0): the same reconnect schedule as before V-8.
export const RECONNECT_RETRIES = 21
export const CONNECT_TIMEOUT_MS = 5000

/**
 * Options for the shared client. `rediss://` URLs connect over TLS (node-redis reads the scheme).
 * @param {string} url
 * @param {{ connected: boolean }} state  set to true after the first successful connect
 */
export function clientOptions(url, state) {
  return {
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: CONNECT_TIMEOUT_MS,
      reconnectStrategy: (/** @type {number} */ retries) => {
        const limit = state.connected ? RECONNECT_RETRIES : FIRST_CONNECT_RETRIES
        // node-redis passes 0 after the first failure (socket.js: retries++), so >= allows `limit` retries.
        return retries >= limit ? new Error(state.connected ? 'redis: giving up reconnecting' : 'redis: unreachable') : Math.min(retries * 200, 3000)
      },
    },
  }
}

/**
 * Shared connection, one per process (one per Vercel Function instance). Concurrent callers
 * share one in-flight connect (no duplicate clients). Commands fail fast while disconnected
 * (no offline queue) so health checks and requests return errors instead of hanging.
 */
export async function getClient() {
  if (client?.isOpen) return client
  if (connecting) return connecting
  const state = { connected: false }
  const c = createClient(clientOptions(redisUrl(), state))
  c.on('error', (e) => console.error('[redis]', e.message))
  connecting = c
    .connect()
    .then(() => { state.connected = true; client = c; return c })
    .catch(async (e) => {
      // Stop the failed client's own retries; the caller sees the connection error, not this.
      try { await c.disconnect() } catch { /* already closed */ }
      throw e
    })
    .finally(() => { connecting = undefined })
  return connecting
}

/**
 * `index: false` (I-20): tomorrow's slate, saved a day ahead, is readable by date but not listed
 * (the newest listed date stays today for stats, settlement and the midnight build); the
 * day's own run saves it again, listed.
 */
export async function saveSlate(date, payload, { index = true } = {}) {
  const c = await getClient()
  await c.set(KEY(date), JSON.stringify(payload), { EX: TTL_SECONDS })
  await c.incr(REV)
  if (!index) return
  await c.zAdd(INDEX, [{ score: epochDay(date), value: date }])
  await pruneOld()
}

/**
 * Rewrite a stored slate keeping its expiry (B-14: a repair must not extend retention).
 * Writes only over an existing key; false when the slate has expired meanwhile.
 */
export async function replaceSlate(date, payload) {
  const c = await getClient()
  const ok = await c.set(KEY(date), JSON.stringify(payload), { KEEPTTL: true, XX: true })
  if (ok !== 'OK') return false
  await c.incr(REV)
  return true
}

export async function getSlate(date) {
  const c = await getClient()
  const raw = await c.get(KEY(date))
  return raw ? JSON.parse(raw) : null
}

/** Fetch several slates in one round-trip; missing (expired) ones are skipped. */
export async function getSlates(dates) {
  if (!dates.length) return []
  const c = await getClient()
  const raws = await c.mGet(dates.map(KEY))
  return raws.filter(Boolean).map((r) => JSON.parse(r))
}

// Most-recent dates first, limited to the retention window.
export async function listDates(limit = RETAIN_DAYS) {
  const c = await getClient()
  const dates = await c.zRange(INDEX, 0, -1, { REV: true })
  return dates.slice(0, limit)
}

// Drop index entries older than the retention window (TTL already expires the data).
export async function pruneOld(today = new Date().toISOString().slice(0, 10)) {
  const c = await getClient()
  const cutoff = epochDay(today) - RETAIN_DAYS
  if (await c.zRemRangeByScore(INDEX, 0, cutoff)) await c.incr(REV)
}

/** The slates' revision (0 before the first write). */
export async function getRev() {
  const c = await getClient()
  return Number((await c.get(REV)) ?? 0)
}

/** A stored summary ({ rev, at, value }) or null. */
export async function getSummary(name) {
  const c = await getClient()
  const raw = await c.get(SUMMARY(name))
  return raw ? JSON.parse(raw) : null
}

/** Store a summary for an hour at most; readers also check its revision and age. */
export async function saveSummary(name, summary) {
  const c = await getClient()
  await c.set(SUMMARY(name), JSON.stringify(summary), { EX: 3600 })
}

/**
 * A short-lived lock shared by every process on this Redis (the API's automatic refresher):
 * true when `owner` got it. It expires after `ttlMs`, so a crashed holder cannot block forever.
 */
export async function acquireLock(name, owner, ttlMs) {
  const c = await getClient()
  return (await c.set(`lock:${name}`, owner, { NX: true, PX: ttlMs })) === 'OK'
}

/** Deletes KEYS[1] only if it still holds ARGV[1]: one atomic step on the server (B-30). */
export const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`

/**
 * Releases the lock if `owner` still holds it. A lock that expired and was taken by another
 * is left alone: the check and the delete run as one script, so nothing can take the lock
 * between them (B-30).
 */
export async function releaseLock(name, owner) {
  const c = await getClient()
  return Number(await c.eval(RELEASE_LOCK_LUA, { keys: [`lock:${name}`], arguments: [owner] })) === 1
}

export async function ping() {
  const c = await getClient()
  return (await c.ping()) === 'PONG'
}

export async function close() {
  if (client?.isOpen) await client.quit()
  client = undefined
}
