// Self-exclusion breaks across a restore (iteration 202): a backup knows nothing of a break started after it was
// made, so restoring one opened those accounts again. These find the running breaks in a database's records or in the
// server's log, and set them again in the restored database. A break is only ever made longer, never shorter.
import { createDb, exclusionKey, redisKv } from './db.mjs'
import { activeExclusion, EXCLUSION_PERIODS } from '../../shared/self-exclusion.mjs'
/** @typedef {import('../redis-dump.mjs').DumpRecord} DumpRecord */
/**
 * `addresses` holds breaks kept for an address without its account; `emailKey` is set when the account is known.
 * @typedef {{ accounts: Map<string, { until: string, emailKey?: string }>, addresses: Map<string, string> }} Breaks
 */

/** No break is longer than the longest period; a date beyond it (plus a day) is damage, not a break. */
const MAX_MS = Math.max(...EXCLUSION_PERIODS.map((p) => p.ms)) + 86_400_000
const USER_KEY = /^user:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/
const ADDRESS_PREFIX = exclusionKey('').slice(0, exclusionKey('').lastIndexOf(':') + 1)

/** The key patterns that hold breaks, for a scan that need not read the whole database. */
export const BREAK_KEYS = ['user:*-*-*-*-*', `${ADDRESS_PREFIX}*`]

/** @returns {Breaks} */
export const noBreaks = () => ({ accounts: new Map(), addresses: new Map() })

/** The end as an ISO instant when it is a running break, else null. @param {unknown} v @param {number} now */
function running(v, now) {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  if (!Number.isFinite(t) || t > now + MAX_MS) return null
  return activeExclusion({ excludedUntil: new Date(t).toISOString() }, now)
}

/** @param {Breaks} out @param {string} id @param {string} until @param {string} [emailKey] */
function addAccount(out, id, until, emailKey) {
  const had = out.accounts.get(id)
  out.accounts.set(id, { until: had && had.until > until ? had.until : until, ...(emailKey ?? had?.emailKey ? { emailKey: emailKey ?? had?.emailKey } : {}) })
}

/** @param {string} text @returns {Record<string, unknown> | null} */
function parse(text) {
  try {
    const v = JSON.parse(text)
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch { return null }
}

/**
 * The breaks still running in a dump, or in records read from a database.
 * @param {DumpRecord[]} records @param {number} [now] @returns {Breaks}
 */
export function breaksInRecords(records, now = Date.now()) {
  const out = noBreaks()
  for (const { k, t, v } of records) {
    if (t !== 'string' || typeof v !== 'string') continue
    const id = USER_KEY.exec(k)?.[1]
    if (id) {
      const user = parse(v)
      const until = running(user?.excludedUntil, now)
      if (until) addAccount(out, id, until, typeof user?.email === 'string' ? exclusionKey(user.email) : undefined)
    } else if (k.startsWith(ADDRESS_PREFIX)) {
      const until = running(v, now)
      if (until) out.addresses.set(k, until)
    }
  }
  return out
}

/**
 * The breaks still running in a server log: one JSON object per line, alone or inside the `message` of a hosting
 * provider's own record (`vercel logs --json`). Only a line that is a break's own event counts, so text a visitor
 * sent, quoted in another line, cannot start one.
 * @param {string} text @param {number} [now] @returns {Breaks}
 */
export function breaksInLog(text, now = Date.now()) {
  const out = noBreaks()
  /** @param {string} lines @param {boolean} wrapped */
  const read = (lines, wrapped) => {
    for (const line of lines.split('\n')) {
      if (!line.includes('self_exclusion_set')) continue
      const r = parse(line.slice(Math.max(0, line.indexOf('{'))))
      if (!r) continue
      if (r.msg === 'self_exclusion_set') {
        const until = running(r.until, now)
        if (until && typeof r.userId === 'string' && USER_KEY.test(`user:${r.userId}`)) addAccount(out, r.userId, until)
      // Only a record that is not the server's own, which always has `msg`: a browser's error report has a `message` too,
      // and a visitor writes it (iteration 204).
      } else if (!wrapped && r.msg === undefined && typeof r.message === 'string') read(r.message, true)
    }
  }
  read(text, false)
  return out
}

/**
 * Set `breaks` in a restored database. An account missing there (opened after the backup) has its address kept
 * closed instead, as when an account is deleted during a break; from a log alone its address is not known.
 * @param {import('./store.mjs').RedisClient} client
 * @param {Breaks} breaks
 * @param {number} [now]
 * @returns {Promise<{ accounts: number, addresses: number, missing: number }>} breaks now in force, and accounts that
 *   are not in the database and whose address is not known
 */
export async function applyBreaks(client, breaks, now = Date.now()) {
  const kv = redisKv(client)
  const db = createDb(kv)
  const addresses = new Map(breaks.addresses)
  const out = { accounts: 0, addresses: 0, missing: 0 }
  for (const [id, { until, emailKey }] of breaks.accounts) {
    if (await db.updateUser(id, { excludedUntil: until })) out.accounts++
    else if (!emailKey) out.missing++
    else if ((addresses.get(emailKey) ?? '') < until) addresses.set(emailKey, until)
  }
  if (!addresses.size) return out
  // An account deleted during its break is back with the backup: its own break is set again too.
  for (const id of await kv.zRangeRev('users:index', 0, -1)) {
    const user = await db.getUser(id)
    const until = user && addresses.get(exclusionKey(user.email))
    if (until && await db.updateUser(id, { excludedUntil: until })) out.accounts++
  }
  for (const [key, until] of addresses) {
    const had = running(await kv.get(key), now)
    if (!had || had < until) await kv.set(key, until, { ttlSec: Math.ceil((Date.parse(until) - now) / 1000) })
    out.addresses++
  }
  return out
}
