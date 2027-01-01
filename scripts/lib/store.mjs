// Redis-backed store for daily prediction slates and their settlement results.
// Retention: each slate is kept for ~31 days (TTL); a sorted index lets us list
// and prune the rolling one-month window. Redis is the source of truth.

import { promisify } from 'node:util'
import { brotliCompress, brotliDecompress, constants as zlib } from 'node:zlib'
import { createClient } from 'redis'
import { addDays } from '../../shared/dates.mjs'
import { logger } from '../../shared/logger.mjs'
import { checkStoredSlate } from './stored-slate.mjs'

const brotli = promisify(brotliCompress)
const unbrotli = promisify(brotliDecompress)

// Slates and summaries are stored Brotli-compressed (2026-12-17): a day's slate was ~1.5 MB of
// JSON in Redis, a month of them more than the 30 MB database holds, and every cold instance
// read all of it. Compressed it is ~35 KB. Kept as text (base64 after a tag) so the backup dump,
// restore and redis-cli stay plain-text; values written before are still read as JSON.
export const PACKED = 'br1:'

/**
 * A value as stored: PACKED + base64(Brotli(JSON)).
 * @param {unknown} value
 */
export async function pack(value) {
  const bytes = await brotli(Buffer.from(JSON.stringify(value)), { params: { [zlib.BROTLI_PARAM_QUALITY]: 9 } })
  return PACKED + bytes.toString('base64')
}

/**
 * A stored value back, packed or plain JSON; null stays null. Typed as JSON.parse's result:
 * each reader knows what it stored (a slate, a summary).
 * @param {string | null | undefined} raw
 */
export async function unpack(raw) {
  if (raw == null) return null
  if (!raw.startsWith(PACKED)) return JSON.parse(raw)
  return JSON.parse((await unbrotli(Buffer.from(raw.slice(PACKED.length), 'base64'))).toString())
}

export const RETAIN_DAYS = 31
export const TTL_SECONDS = RETAIN_DAYS * 24 * 60 * 60
const redisUrl = () => process.env.REDIS_URL || 'redis://127.0.0.1:6379'

export const KEY = (/** @type {string} */ date) => `slate:${date}`
export const INDEX = 'slate:index'
// Bumped on every slate write and prune: a summary computed from the slates (the stats, the
// dates index) is reused only while the revision it was computed at is still current.
export const REV = 'slate:rev'
const SUMMARY = (/** @type {string} */ name) => `summary:${name}`

export const epochDay = (/** @type {string} */ date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)

/** @typedef {ReturnType<typeof createClient>} RedisClient */
/** @type {RedisClient | undefined} */
let client
/** @type {Promise<RedisClient> | undefined} */
let connecting

// A client that never connected gives up after this many retries: a request (or a Vercel
// Function) then fails within about two connect timeouts instead of waiting through the whole
// reconnect schedule (measured before V-8: 39 s against an unreachable host). Once connected,
// short outages are retried longer; commands still fail fast meanwhile (no offline queue).
export const FIRST_CONNECT_RETRIES = 1
// 21 retries (node-redis counts from 0): the same reconnect schedule as before V-8.
export const RECONNECT_RETRIES = 21
export const CONNECT_TIMEOUT_MS = 5000
// How long a command may go unanswered (iteration 205). A Redis that froze but held its connections left every
// request waiting for good. Generous: the largest read, a month of slates, is about 1 MB.
export const COMMAND_TIMEOUT_MS = 10_000
const GRACE_MS = 250
/** After a limit passed, no new connection is tried for this long: a page's next steps fail at once instead of each waiting. */
export const AWAY_MS = 5000
let awayUntil = 0
/** @param {Record<string, unknown>} [more] */
function noAnswer(more) {
  awayUntil = Date.now() + AWAY_MS
  logger('error', 'redis_no_answer', { ms: COMMAND_TIMEOUT_MS, ...more })
}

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
 * Calls `late` after `ms`, unless the returned function is called first. In two steps: after a long computation,
 * or when a suspended Vercel Function wakes, an expired timer runs before an answer that has already arrived is
 * read. The second, short wait lets it be read.
 * @param {number} ms @param {() => void} late
 */
function deadline(ms, late) {
  let t = setTimeout(() => { t = setTimeout(late, GRACE_MS) }, ms)
  return () => clearTimeout(t)
}

/**
 * The client with a time limit on every command. When one passes, the connection is closed: Redis answers in
 * order, so nothing sent after it would be answered either, and the next `getClient` connects afresh. As with any
 * lost connection, a write that timed out may still have been made.
 * @param {RedisClient} c @param {number} [ms] @returns {RedisClient}
 */
export function withCommandLimit(c, ms = COMMAND_TIMEOUT_MS) {
  /** @param {Promise<unknown>} p */
  const limited = (p) => new Promise((resolve, reject) => {
    const stop = deadline(ms, () => {
      reject(new Error(`redis: no answer in ${ms} ms`))
      if (!c.isOpen) return // another command's limit closed it
      noAnswer({ ms })
      c.disconnect().catch(() => {}) // the other commands waiting on it fail now
    })
    p.then(resolve, reject).finally(stop)
  })
  /** @param {object} target @returns {object} */
  const wrap = (target) => new Proxy(target, {
    get(t, name, self) {
      const v = Reflect.get(t, name, t)
      if (typeof v !== 'function') return v
      return (/** @type {unknown[]} */ ...args) => {
        // An iterator sends its commands through `this`: the proxy, so that each has its own limit.
        const r = Reflect.apply(v, /Iterator$/.test(String(name)) ? self : t, args)
        if (r instanceof Promise) return name === 'disconnect' ? r : limited(r)
        if (r === t) return self // chained: multi().set().exec()
        return name === 'multi' ? wrap(r) : r
      }
    },
  })
  return /** @type {RedisClient} */ (wrap(c))
}

/**
 * Shared connection, one per process (one per Vercel Function instance). Concurrent callers
 * share one in-flight connect (no duplicate clients). Commands fail fast while disconnected
 * (no offline queue) so health checks and requests return errors instead of hanging.
 */
export async function getClient() {
  if (client?.isOpen) return client
  if (connecting) return connecting
  if (Date.now() < awayUntil) throw new Error('redis: no answer a moment ago')
  const state = { connected: false }
  const c = createClient(clientOptions(redisUrl(), state))
  c.on('error', (/** @type {Error} */ e) => logger('error', 'redis_error', { error: e.message }))
  // node-redis limits the connection itself, not the greeting after it (SELECT, AUTH), on a reconnect too.
  let stop = () => {}
  c.on('connect', () => {
    stop()
    stop = deadline(COMMAND_TIMEOUT_MS, () => {
      noAnswer({ connecting: true })
      c.disconnect().catch(() => {})
    })
  })
  for (const over of ['ready', 'error', 'end']) c.on(over, () => stop())
  connecting = c
    .connect()
    .then(() => {
      // Closed by the limit above: node-redis ends the attempt without an error.
      if (!c.isOpen) throw new Error(`redis: no answer in ${COMMAND_TIMEOUT_MS} ms`)
      state.connected = true
      client = withCommandLimit(c)
      return client
    })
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
 * A slate without the shape readers rely on (stored-slate.mjs) is refused: nothing is written.
 * @param {string} date @param {unknown} payload @param {{ index?: boolean }} [opts]
 */
export async function saveSlate(date, payload, { index = true } = {}) {
  const check = checkStoredSlate(payload, date)
  if ('problems' in check) throw new Error(`refusing to save the ${date} slate: ${check.problems.join('; ')}`)
  const c = await getClient()
  await c.set(KEY(date), await pack(payload), { EX: TTL_SECONDS })
  // The revision moves last, once the date is listed too (iteration 91): moved before, a summary
  // computed in between missed a new day and was kept under the current revision.
  if (index) await c.zAdd(INDEX, [{ score: epochDay(date), value: date }])
  await c.incr(REV)
  if (index) await pruneOld()
}

/**
 * One-off (2026-12-17): rewrite slates stored as plain JSON in packed form, keeping each one's
 * expiry. Returns how many were rewritten. Run it outside the :01 fetch and :31 settle runs: a
 * slate saved between its read and its rewrite here would be overwritten with the older copy.
 */
export async function repackSlates() {
  const c = await getClient()
  let n = 0
  for await (const batch of c.scanIterator({ MATCH: 'slate:2*', COUNT: 100 })) {
    // node-redis 4 yields single keys; 5 yields batches.
    for (const k of Array.isArray(batch) ? batch : [batch]) {
      const raw = await c.get(k)
      if (raw == null || raw.startsWith(PACKED)) continue
      await c.set(k, await pack(JSON.parse(raw)), { KEEPTTL: true })
      n++
    }
  }
  return n
}

/**
 * A stored value as the slate for `date`, or null: missing, unreadable (not JSON, a broken
 * Brotli stream) or without the shape readers rely on. The last two are logged, so a corrupt
 * day shows up in the logs instead of as an error in every reader. It is typed as the slate model
 * (slate.mjs SlSlate) that the pipeline writes; the check covers the part every reader relies
 * on, and the model's other fields are optional, so readers still test before they use them.
 * @param {string} date @param {string | null | undefined} raw
 * @returns {Promise<import('./slate.mjs').SlSlate | null>}
 */
async function readSlate(date, raw) {
  if (raw == null || raw === '') return null
  let value
  try {
    value = await unpack(raw)
  } catch (e) {
    logger('error', 'stored_slate_unreadable', { date, error: e instanceof Error ? e.message : String(e) })
    return null
  }
  const check = checkStoredSlate(value, date)
  if ('slate' in check) return /** @type {import('./slate.mjs').SlSlate} */ (value)
  logger('error', 'stored_slate_invalid', { date, problems: check.problems })
  return null
}

/** @param {string} date */
export async function getSlate(date) {
  const c = await getClient()
  return readSlate(date, await c.get(KEY(date)))
}

/**
 * Fetch several slates in one round-trip; missing (expired), unreadable and malformed ones are
 * skipped (the last two logged, as in getSlate).
 * @param {string[]} dates
 */
export async function getSlates(dates) {
  if (!dates.length) return []
  const c = await getClient()
  const raws = await c.mGet(dates.map(KEY))
  const slates = await Promise.all(raws.map((r, i) => readSlate(dates[i], r)))
  return slates.filter(/** @returns {s is import('./slate.mjs').SlSlate} */ (s) => s != null)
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

// The graded-prediction archive (Phase 3: a track record longer than the retained window).
// One key per slate date holds that day's ledger rows (scripts/lib/track-record.mjs), with no
// TTL; settlement rewrites a day while it is retained, so once it leaves the window its record
// stays as it was last graded. The index lists the archived dates by day number.
export const ARCHIVE_KEY = (/** @type {string} */ date) => `archive:ledger:${date}`
export const ARCHIVE_INDEX = 'archive:ledger:dates'

/**
 * Store `date`'s graded-prediction rows; no rows removes the day (an unsettled or emptied day).
 * @param {string} date @param {unknown[]} rows
 */
export async function saveLedgerDay(date, rows) {
  const c = await getClient()
  if (!rows.length) {
    await c.del(ARCHIVE_KEY(date))
    await c.zRem(ARCHIVE_INDEX, date)
    return
  }
  await c.set(ARCHIVE_KEY(date), await pack(rows))
  await c.zAdd(ARCHIVE_INDEX, [{ score: epochDay(date), value: date }])
}

/**
 * The archived days before `before` (exclusive; all when omitted), oldest first, each as the
 * stored rows. A day that cannot be read is skipped and logged, as a corrupt slate is.
 * @param {{ before?: string }} [opts]
 * @returns {Promise<Array<{ date: string, rows: unknown[] }>>}
 */
export async function getLedgerArchive({ before } = {}) {
  const c = await getClient()
  const dates = (await c.zRange(ARCHIVE_INDEX, 0, -1)).filter((d) => !before || d < before)
  if (!dates.length) return []
  const raws = await c.mGet(dates.map(ARCHIVE_KEY))
  /** @type {Array<{ date: string, rows: unknown[] }>} */
  const days = []
  for (const [i, raw] of raws.entries()) {
    if (raw == null) continue
    try {
      const rows = await unpack(raw)
      if (Array.isArray(rows)) days.push({ date: dates[i], rows })
      else logger('error', 'ledger_archive_invalid', { date: dates[i] })
    } catch (e) {
      logger('error', 'ledger_archive_unreadable', { date: dates[i], error: e instanceof Error ? e.message : String(e) })
    }
  }
  return days
}

// The record of posted accumulators (iteration 195, posted-record.mjs): the fingerprints for good, each file for
// as long as its day's slate.
export const POSTED_LOG = 'posted:log'
/** Fingerprint → its entry's number, so one is found without reading the list (iteration 209). */
export const POSTED_INDEX = 'posted:index'
/** Entries read at a time: about a month of them. */
export const POSTED_PAGE = 256
/** How long before its day a set may have been recorded, with room to spare: days ahead are fetched too. */
const POSTED_AHEAD_DAYS = 7
export const POSTED_FILE = (/** @type {string} */ hash) => `posted:file:${hash}`

/** Adds an entry, its file and its place in the index only while the newest entry is still number ARGV[1]: one atomic step. */
export const APPEND_POSTED_LUA = `
local top = redis.call('ZREVRANGE', KEYS[1], 0, 0, 'WITHSCORES')
if tonumber(top[2] or '0') ~= tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[4])
redis.call('ZADD', KEYS[1], tonumber(ARGV[1]) + 1, ARGV[2])
redis.call('HSET', KEYS[3], ARGV[5], tonumber(ARGV[1]) + 1)
return 1`

/**
 * The entries, oldest first: with `from`, every one for that day or later, some older ones, and always the newest.
 * The list is kept for good, so a caller reads only the end it needs (iteration 209).
 * @param {string} [from] YYYY-MM-DD
 * @returns {Promise<import('./posted-record.mjs').PostedEntry[]>}
 */
export async function listPosted(from) {
  const c = await getClient()
  const since = from ? addDays(from, -POSTED_AHEAD_DAYS) : ''
  /** @type {import('./posted-record.mjs').PostedEntry[]} newest first */
  const out = []
  for (let n = Number.POSITIVE_INFINITY; ;) {
    // By number, not by place: an entry added between two pages would move every place by one.
    const raw = await c.zRange(POSTED_LOG, Number.isFinite(n) ? `(${n}` : '+inf', '-inf', { BY: 'SCORE', REV: true, LIMIT: { offset: 0, count: POSTED_PAGE } })
    for (const r of raw) out.push(JSON.parse(r))
    const last = out.at(-1)
    if (raw.length < POSTED_PAGE || !last || (since && last.recordedAt < since)) return out.reverse()
    n = last.n
  }
}

/** The entry with that fingerprint, however old, or null. @param {string} hash @returns {Promise<import('./posted-record.mjs').PostedEntry | null>} */
export async function getPosted(hash) {
  const c = await getClient()
  let n = await c.hGet(POSTED_INDEX, hash)
  if (n == null) {
    // Unknown, unless the index lacks entries (recorded before there was one): then it is filled, once.
    if (await c.hLen(POSTED_INDEX) >= await c.zCard(POSTED_LOG)) return null
    const all = await listPosted()
    await c.hSet(POSTED_INDEX, Object.fromEntries(all.map((e) => [e.hash, String(e.n)])))
    return all.find((e) => e.hash === hash) ?? null
  }
  const [raw] = await c.zRange(POSTED_LOG, n, n, { BY: 'SCORE' })
  const entry = raw === undefined ? null : JSON.parse(raw)
  return entry?.hash === hash ? entry : null
}

/**
 * False when another entry took its place first: nothing is written then.
 * @param {import('./posted-record.mjs').PostedEntry} entry @param {string} text its file
 */
export async function appendPosted(entry, text) {
  const c = await getClient()
  const args = [String(entry.n - 1), JSON.stringify(entry), await pack(text), String(TTL_SECONDS), entry.hash]
  return Number(await c.eval(APPEND_POSTED_LUA, { keys: [POSTED_LOG, POSTED_FILE(entry.hash), POSTED_INDEX], arguments: args })) === 1
}

/** The file with that fingerprint, exactly as recorded; null once it has expired. @param {string} hash @returns {Promise<string | null>} */
export async function getPostedFile(hash) {
  const c = await getClient()
  return unpack(await c.get(POSTED_FILE(hash)))
}

/** The slates' revision (0 before the first write). */
export async function getRev() {
  const c = await getClient()
  return Number((await c.get(REV)) ?? 0)
}

/**
 * A precomputed summary: the slate revision it was computed at, when (ms since the epoch), and the
 * value. The value is whatever the reader stored under that name; the reader also checks `rev`
 * and `at` before using it.
 * @typedef {{ rev: number, at: number, value: unknown }} StoredSummary
 */

/** @param {unknown} v @returns {v is StoredSummary} */
const isStoredSummary = (v) => v != null && typeof v === 'object' && 'value' in v
  && 'rev' in v && Number.isFinite(v.rev) && 'at' in v && Number.isFinite(v.at)

/**
 * A stored summary, or null when there is none or it is not one (logged, so the reader
 * computes it afresh instead of serving a broken value).
 * @param {string} name
 * @returns {Promise<StoredSummary | null>}
 */
export async function getSummary(name) {
  const c = await getClient()
  const value = await unpack(await c.get(SUMMARY(name)))
  if (value == null) return null
  if (isStoredSummary(value)) return value
  logger('warn', 'stored_summary_invalid', { name })
  return null
}

/** Store a summary for an hour at most; readers also check its revision and age. */
/** @param {string} name @param {StoredSummary} summary */
export async function saveSummary(name, summary) {
  const c = await getClient()
  await c.set(SUMMARY(name), await pack(summary), { EX: 3600 })
}

/**
 * A short-lived lock shared by every process on this Redis (the API's automatic refresher):
 * true when `owner` got it. It expires after `ttlMs`, so a crashed holder cannot block forever.
 * @param {string} name @param {string} owner @param {number} ttlMs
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
 * @param {string} name @param {string} owner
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
