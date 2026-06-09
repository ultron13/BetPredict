// Redis-backed store for daily prediction slates and their settlement results.
// Retention: each slate is kept for ~31 days (TTL); a sorted index lets us list
// and prune the rolling one-month window.

import { createClient } from 'redis'

const RETAIN_DAYS = 31
const TTL_SECONDS = RETAIN_DAYS * 24 * 60 * 60
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379'

const KEY = (date) => `slate:${date}`
const INDEX = 'slate:index'

const epochDay = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)

let client
export async function getClient() {
  if (client?.isOpen) return client
  client = createClient({ url: REDIS_URL })
  client.on('error', (e) => console.error('[redis]', e.message))
  await client.connect()
  return client
}

export async function saveSlate(date, payload) {
  const c = await getClient()
  await c.set(KEY(date), JSON.stringify(payload), { EX: TTL_SECONDS })
  await c.zAdd(INDEX, [{ score: epochDay(date), value: date }])
  await pruneOld()
}

export async function getSlate(date) {
  const c = await getClient()
  const raw = await c.get(KEY(date))
  return raw ? JSON.parse(raw) : null
}

// Most-recent dates first, limited to the retention window.
export async function listDates(limit = RETAIN_DAYS) {
  const c = await getClient()
  const dates = await c.zRange(INDEX, 0, -1, { REV: true })
  return dates.slice(0, limit)
}

// Drop index entries older than the retention window (TTL already expires the data).
export async function pruneOld() {
  const c = await getClient()
  const cutoff = epochDay(new Date().toISOString().slice(0, 10)) - RETAIN_DAYS
  await c.zRemRangeByScore(INDEX, 0, cutoff)
}

export async function close() {
  if (client?.isOpen) await client.quit()
}

export { RETAIN_DAYS }
