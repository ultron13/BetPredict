// Redis-backed store for daily prediction slates and their settlement results.
// Retention: each slate is kept for ~31 days (TTL); a sorted index lets us list
// and prune the rolling one-month window. Redis is the source of truth.

import { createClient } from 'redis'

export const RETAIN_DAYS = 31
export const TTL_SECONDS = RETAIN_DAYS * 24 * 60 * 60
const redisUrl = () => process.env.REDIS_URL || 'redis://127.0.0.1:6379'

export const KEY = (date) => `slate:${date}`
export const INDEX = 'slate:index'

export const epochDay = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)

let client
let connecting

/**
 * Shared connection. Concurrent callers share one in-flight connect (no duplicate
 * clients). Commands fail fast while disconnected (no offline queue) so health
 * checks and requests return errors instead of hanging.
 */
export async function getClient() {
  if (client?.isOpen) return client
  if (connecting) return connecting
  const c = createClient({
    url: redisUrl(),
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: (retries) => (retries > 20 ? new Error('redis: giving up reconnecting') : Math.min(retries * 200, 3000)),
    },
  })
  c.on('error', (e) => console.error('[redis]', e.message))
  connecting = c
    .connect()
    .then(() => { client = c; return c })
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
  if (!index) return
  await c.zAdd(INDEX, [{ score: epochDay(date), value: date }])
  await pruneOld()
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
  await c.zRemRangeByScore(INDEX, 0, cutoff)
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
