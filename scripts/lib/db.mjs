// Persistence layer for user-facing entities (backlog B1). Redis stays the system of
// record (PROMPT.md §3); this module adds typed helpers for users, sessions, saved
// accumulators, assistant conversations, jobs and settings over a small key-value
// interface, so the same code runs on Redis (`redisKv`) and on the in-memory double
// (`memoryKv`) that tests use.
//
// Key schema (version in `schema:version`, raised by scripts/migrate.mjs):
//   user:{id}                 JSON user { id, email (lower-case), passwordHash, role, mfa?, mfaPending?, createdAt, updatedAt }
//   user:email:{email}        user id (unique index, claimed with SET NX at sign-up, in one step with the account later)
//   users:index               zset createdAt → user id
//   users:lastused            zset time of the last sign-in → user id (iteration 138; the first daily check, where none is recorded)
//   session:{sha256(token)}   JSON { userId, createdAt, expiresAt }, Redis TTL = session life
//   user:{id}:sessions        zset expiresAt → session hash
//   acca:{id}                 JSON saved accumulator { id, ownerId, name, legs, stake, currency, placedAt, cashOut, results, audit, rev, createdAt, updatedAt }
//   user:{id}:accas           zset updatedAt → accumulator id
//   calls:{id}                JSON, the reader's own calls
//   conv:{id}                 JSON conversation { id, ownerId, messages[], slip, createdAt, updatedAt }
//   user:{id}:convs           zset updatedAt → conversation id
//   user:{id}:mfafail         zset failedAt → attempt id: wrong second-factor codes (iteration 80)
//   mfa:used:{id}:{t|r}:{step|hash}  claimed with SET NX when a code is spent, short TTL (iteration 81)
//   job:{id}                  JSON job { id, type, status, meta, error, startedAt, finishedAt, durationMs }
//   jobs:index / jobs:failures zsets startedAt → job id (successes trimmed, failures kept longer)
//   jobs:lastok:<type>        the last job of that type that finished ok (S-10), never trimmed
//   push:keys                 JSON { publicKey, privateKey }: the site's key pair for notices to devices, made on first use (iteration 151)
//   push:device:{sha256(address)}  JSON device that gets notices { id, userId, session, endpoint, keys, matches, tickets, follow, ... }, Redis TTL = its session's life
//   user:{id}:push            zset expiresAt → device id
//   push:index                zset expiresAt → device id, over all accounts
//   push:sent:{device}:{sha256(notice)}  claimed with SET NX when a notice is sent, 2 days
//   settings                  JSON object of validated settings (defaults fill the gaps)
//   admin_audit:{id}          JSON admin action { id, at, by, action, target, before, after } (B-31-a)
//   admin_audit:index         zset at → audit id (newest AUDIT_KEEP kept)
//
// Session tokens are 32 random bytes; only their SHA-256 is stored, so a copy of the
// database does not hold usable sessions. Corrupt JSON is logged and skipped.
import { normalizeMoney } from '../../shared/money.mjs'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { sanitizeSlip, cleanResults, isValidCashOut } from '../../shared/slip.mjs'
import { activeExclusion } from '../../shared/self-exclusion.mjs'
import { cleanCalls } from '../../shared/calls.mjs'
import { makeLimit } from '../../shared/spend-limit.mjs'

/**
 * A write that batch() can hold: one MULTI/EXEC transaction on Redis (B-02).
 * @typedef {['set', string, string, { ttlSec?: number }?] | ['del', string] | ['zAdd', string, number, string] | ['zRem', string, string]} BatchOp
 */
/** @typedef {{ ttlSec?: number }} TtlOpts */
/**
 * The key-value commands the database uses, on Redis (`redisKv`) or in memory (`memoryKv`).
 * `batch` and `setJsonIfVer` are optional: without them writes run one by one. `commitIfVer` makes all of
 * `ops` in one step, or none: only if the record `k` is still at write `expectVer` and the `claim`ed key is free or its own.
 * @typedef {{
 *   get(k: string): Promise<string | null>,
 *   mGet(keys: string[]): Promise<(string | null)[]>,
 *   set(k: string, v: string, opts?: TtlOpts): Promise<unknown>,
 *   setNX(k: string, v: string, opts?: TtlOpts): Promise<boolean>,
 *   del(k: string): Promise<number>,
 *   zAdd(k: string, score: number, member: string): Promise<unknown>,
 *   zRem(k: string, member: string): Promise<number>,
 *   zRemByScore(k: string, min: number, max: number): Promise<number>,
 *   zRangeRev(k: string, start: number, stop: number): Promise<string[]>,
 *   zCard(k: string): Promise<number>,
 *   zIncrBy(k: string, by: number, member: string): Promise<number>,
 *   zEntries(k: string): Promise<{ member: string, score: number }[]>,
 *   batch?(ops: BatchOp[]): Promise<void>,
 *   commitIfVer(k: string, expectVer: number, ops: BatchOp[], claim?: { key: string, value: string }): Promise<'ok' | 'missing' | 'stale' | 'taken'>,
 *   setJsonIfVer?(k: string, expectVer: number, json: string, index: string, score: number, member: string): Promise<'ok' | 'missing' | 'stale'>,
 * }} Kv
 */
/**
 * A stored account (`user:<id>`).
 * @typedef {{ secret: string, enabledAt: string, lastStep: number, recovery: string[] }} UserMfa
 * @typedef {{ id: string, email: string, passwordHash: string, role: string, disabled?: boolean, mfa?: UserMfa, mfaPending?: { secret: string, createdAt: string }, excludedUntil?: string, excludedAt?: string, terms?: { version: string, at: string }[], spendLimit?: import('../../shared/spend-limit.mjs').SpendLimit, ver?: number, createdAt: string, updatedAt: string }} DbUser
 * @typedef {{ userId: string, createdAt: string, expiresAt: string }} DbSession
 * @typedef {{ endpoint: string, keys: { p256dh: string, auth: string }, matches: boolean, tickets: boolean, ticketsSeen: string | null,
 *   matchesSeen?: Record<string, string>, follow: import('../../shared/following.mjs').Followed[], timeZone: string | null }} PushChoice what a browser asks for: where to send, and what
 * @typedef {PushChoice & { id: string, userId: string, session: string, createdAt: string, updatedAt: string }} PushDevice (`push:device:<id>`)
 * @typedef {{ id: string, ownerId: string, title: string, messages: { role: string, content: string, at: string }[], slip: unknown, ver?: number, createdAt: string, updatedAt: string }} DbConversation a stored assistant conversation (`conv:<id>`)
 * @typedef {{ id: string, type: string, status: string, meta: Record<string, unknown>, error: string | null, startedAt: string, finishedAt: string | null, durationMs: number | null }} DbJob
 * @typedef {{ type: 'boolean' | 'string' | 'string[]' | 'number', default: unknown, min?: number, max?: number, int?: boolean, nullable?: boolean }} SettingDef
 * @typedef {{ 'assistant.enabled': boolean, 'assistant.model': string, 'assistant.ratePerMin': number | null, 'assistant.maxToolRounds': number | null, 'sources.disabled': string[], 'accumulators.minLegProb': number }} Settings the values getSettings() returns, each validated against SETTINGS
 */

/** @typedef {import('../../shared/calls.mjs').Call} Call */
/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRec = (v) => v != null && typeof v === 'object'

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60
/** The shortest period after which an unused account may be deleted, so a typing error cannot set days. */
export const UNUSED_MONTHS_MIN = 12
export const MAX_MESSAGES = 100
export const JOB_KEEP = 200
export const FAILURE_KEEP = 500
export const AUDIT_KEEP = 1000
/** @type {string[]} */
export const ROLES = ['user', 'admin']
export const MAX_SAVED_PER_USER = 200
/** How long a sign-up may hold an address before its account is saved. */
const EMAIL_CLAIM_SEC = 60
/** Devices of one account that get notices; one more replaces the one whose sign-in ends first. */
export const MAX_PUSH_DEVICES = 10
// B-08: a tracked bet's money and placement edits are kept (newest last, at most this many).
/** @type {string[]} */
export const AUDITED_FIELDS = ['stake', 'totalOdds', 'cashOut', 'currency', 'placedAt']
export const MAX_AUDIT = 50
// B-04: what a user edits. A change to any of these moves the revision; grading does not.
const EDITED_FIELDS = ['name', 'legs', 'stake', 'totalOdds', 'currency', 'placedAt', 'cashOut']
/** @type {unknown[]} */
export const ACCA_SOURCES = ['custom', 'betpredict']
/** @type {unknown[]} */
export const JOB_STATUSES = ['ok', 'error', 'partial', 'skipped']

/**
 * Validated application settings and their defaults.
 * @type {Record<string, SettingDef>}
 */
export const SETTINGS = {
  'assistant.enabled': { type: 'boolean', default: true },
  'assistant.model': { type: 'string', default: '', max: 100 }, // '' = the server's OPENROUTER_MODEL
  // null = the server's default (ASSISTANT_RATE_PER_MIN, MAX_TOOL_ROUNDS).
  'assistant.ratePerMin': { type: 'number', default: null, min: 1, max: 120, int: true, nullable: true },
  'assistant.maxToolRounds': { type: 'number', default: null, min: 1, max: 8, int: true, nullable: true },
  'sources.disabled': { type: 'string[]', default: [] },
  'accumulators.minLegProb': { type: 'number', default: 0.5, min: 0, max: 1 },
}

export class DbError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message)
    this.code = code
    /** The record as it stands now, on a 'conflict'. @type {unknown} */
    this.current = undefined
  }
}
const invalid = (/** @type {string} */ m) => new DbError('invalid', m)
const notFound = (/** @type {string} */ m) => new DbError('not_found', m)

export const hashToken = (/** @type {unknown} */ token) => createHash('sha256').update(String(token)).digest('hex')

/**
 * A self-exclusion break that outlives its account (owner decision, 2026-12-20): deleting an
 * account, or moving it to another email, during a break keeps the SHA-256 of the old address
 * with the break's end, expiring with it, so no new account can be made with that address
 * until then. Only the hash is kept, never the address.
 * @param {unknown} email
 */
export const exclusionKey = (email) => `exclusion:email:${hashToken(`bp-exclusion:${String(email ?? '').trim().toLowerCase()}`)}`
const normEmail = (/** @type {unknown} */ e) => String(e ?? '').trim().toLowerCase()
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// ---------------------------------------------------------------------------
// Key-value adapters

/**
 * In-memory double with Redis semantics for the commands used: strings with TTL
 * (expiry read from the clock, so fake timers work) and sorted sets.
 * @returns {Kv & { batch(ops: BatchOp[]): Promise<void> }}
 */
export function memoryKv() {
  /** @type {Map<string, { v: string, exp: number | null }>} */
  const strings = new Map()
  /** @type {Map<string, Map<string, number>>} */
  const zsets = new Map()
  const zset = (/** @type {string} */ k) => {
    let z = zsets.get(k)
    if (!z) { z = new Map(); zsets.set(k, z) }
    return z
  }
  const live = (/** @type {string} */ k) => {
    const e = strings.get(k)
    if (e && e.exp != null && Date.now() >= e.exp) { strings.delete(k); return null }
    return e ?? null
  }
  const desc = (/** @type {Map<string, number>} */ z) => [...z.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
  /** @template T @param {T[]} arr @param {number} start @param {number} stop */
  const range = (arr, start, stop) => arr.slice(start, stop < 0 ? arr.length + stop + 1 : stop + 1)
  // The write commands batch() can hold (B-02), applied synchronously: no other call can run
  // between them, as with MULTI/EXEC.
  const WRITE = {
    /** @param {string} k @param {unknown} v @param {TtlOpts} [opts] */
    set: (k, v, { ttlSec = undefined } = {}) => { strings.set(k, { v: String(v), exp: ttlSec ? Date.now() + ttlSec * 1000 : null }) },
    del: (/** @type {string} */ k) => { strings.delete(k); zsets.delete(k) },
    /** @param {string} k @param {number} score @param {string} member */
    zAdd: (k, score, member) => { zset(k).set(member, score) },
    /** @param {string} k @param {string} member */
    zRem: (k, member) => { zsets.get(k)?.delete(member) },
  }
  /** @param {BatchOp} o */
  const apply = (o) => {
    if (o[0] === 'set') WRITE.set(o[1], o[2], o[3])
    else if (o[0] === 'del') WRITE.del(o[1])
    else if (o[0] === 'zAdd') WRITE.zAdd(o[1], o[2], o[3])
    else if (o[0] === 'zRem') WRITE.zRem(o[1], o[2])
  }
  return {
    /** @param {BatchOp[]} ops */
    async batch(ops) {
      for (const [op] of ops) if (!Object.hasOwn(WRITE, op)) throw new Error(`unknown batch op: ${op}`)
      for (const o of ops) apply(o)
    },
    // B-20: compare-and-set on a JSON record's write counter `ver`, plus its index entry.
    /** @param {string} k @param {number} expectVer @param {string} json @param {string} index @param {number} score @param {string} member */
    async setJsonIfVer(k, expectVer, json, index, score, member) {
      const cur = live(k)
      if (!cur) return 'missing'
      if ((JSON.parse(cur.v).ver ?? 0) !== expectVer) return 'stale'
      WRITE.set(k, json)
      WRITE.zAdd(index, score, member)
      return 'ok'
    },
    async commitIfVer(k, expectVer, ops, claim) {
      const cur = live(k)
      if (!cur) return 'missing'
      if ((JSON.parse(cur.v).ver ?? 0) !== expectVer) return 'stale'
      if (claim && (live(claim.key)?.v ?? claim.value) !== claim.value) return 'taken'
      for (const o of ops) apply(o)
      return 'ok'
    },
    /** @param {string} k */
    async get(k) { return live(k)?.v ?? null },
    /** @param {string[]} keys */
    async mGet(keys) { return keys.map((k) => live(k)?.v ?? null) },
    /** @param {string} k @param {unknown} v @param {TtlOpts} [opts] */
    async set(k, v, { ttlSec = undefined } = {}) { strings.set(k, { v: String(v), exp: ttlSec ? Date.now() + ttlSec * 1000 : null }) },
    /** @param {string} k @param {unknown} v @param {TtlOpts} [opts] */
    async setNX(k, v, { ttlSec = undefined } = {}) {
      if (live(k)) return false
      strings.set(k, { v: String(v), exp: ttlSec ? Date.now() + ttlSec * 1000 : null })
      return true
    },
    /** @param {string} k */
    async del(k) { const had = live(k) != null || zsets.has(k); strings.delete(k); zsets.delete(k); return had ? 1 : 0 },
    /** @param {string} k @param {number} score @param {string} member */
    async zAdd(k, score, member) { zset(k).set(member, score) },
    /** @param {string} k @param {string} member */
    async zRem(k, member) { return zsets.get(k)?.delete(member) ? 1 : 0 },
    /** @param {string} k @param {number} min @param {number} max */
    async zRemByScore(k, min, max) {
      const z = zsets.get(k)
      let n = 0
      for (const [m, s] of z ?? []) if (s >= min && s <= max) { z?.delete(m); n++ }
      return n
    },
    /** @param {string} k @param {number} start @param {number} stop */
    async zRangeRev(k, start, stop) { const z = zsets.get(k); return z ? range(desc(z), start, stop).map(([m]) => m) : [] },
    /** @param {string} k */
    async zCard(k) { return zsets.get(k)?.size ?? 0 },
    /** @param {string} k @param {number} by @param {string} member */
    async zIncrBy(k, by, member) {
      const z = zset(k)
      const n = (z.get(member) ?? 0) + by
      z.set(member, n)
      return n
    },
    /** @param {string} k */
    async zEntries(k) { const z = zsets.get(k); return z ? desc(z).map(([m, s]) => ({ member: m, score: s })) : [] },
  }
}

// B-20: the check and the write in one server-side step, so two API processes cannot both
// write from the same read. `ver` counts every write. 1 written, 0 no such record, -1 stale.
export const SET_IF_VER_LUA = `
local cur = redis.call('GET', KEYS[1])
if not cur then return 0 end
local ver = cjson.decode(cur)['ver']
if type(ver) ~= 'number' then ver = 0 end
if ver ~= tonumber(ARGV[1]) then return -1 end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('ZADD', KEYS[2], ARGV[3], ARGV[4])
return 1`

// Iteration 187: several writes in one server-side step, only if the record (KEYS[1]) is still at write
// ARGV[1] and, with ARGV[2] set, KEYS[2] is free or holds it. Then one key from KEYS[3] for each write, with
// three arguments: its name and two values. 1 written, 0 no such record, -1 stale, -2 held by another.
export const COMMIT_IF_VER_LUA = `
local cur = redis.call('GET', KEYS[1])
if not cur then return 0 end
local ver = cjson.decode(cur)['ver']
if type(ver) ~= 'number' then ver = 0 end
if ver ~= tonumber(ARGV[1]) then return -1 end
if ARGV[2] ~= '' then
  local held = redis.call('GET', KEYS[2])
  if held and held ~= ARGV[2] then return -2 end
end
for i = 3, #KEYS do
  local n = (i - 3) * 3 + 3
  local op, a, b = ARGV[n], ARGV[n + 1], ARGV[n + 2]
  if op == 'set' and b ~= '' then redis.call('SET', KEYS[i], a, 'EX', b)
  elseif op == 'set' then redis.call('SET', KEYS[i], a)
  elseif op == 'del' then redis.call('DEL', KEYS[i])
  elseif op == 'zAdd' then redis.call('ZADD', KEYS[i], a, b)
  elseif op == 'zRem' then redis.call('ZREM', KEYS[i], a) end
end
return 1`
/** COMMIT_IF_VER_LUA's three arguments for a write. @param {BatchOp} o @returns {string[]} */
const commitArgs = (o) => {
  if (o[0] === 'set') return ['set', o[2], o[3]?.ttlSec ? String(o[3].ttlSec) : '']
  if (o[0] === 'zAdd') return ['zAdd', String(o[2]), o[3]]
  return [o[0], o[0] === 'zRem' ? o[2] : '', '']
}

/**
 * Adapter over a node-redis v4 client.
 * @param {import('./store.mjs').RedisClient} c
 * @returns {Kv}
 */
export function redisKv(c) {
  return {
    async setJsonIfVer(k, expectVer, json, index, score, member) {
      const r = Number(await c.eval(SET_IF_VER_LUA, { keys: [k, index], arguments: [String(expectVer), json, String(score), member] }))
      return r === 1 ? 'ok' : r === 0 ? 'missing' : 'stale'
    },
    async commitIfVer(k, expectVer, ops, claim) {
      const r = Number(await c.eval(COMMIT_IF_VER_LUA, {
        keys: [k, claim?.key ?? k, ...ops.map((o) => o[1])],
        arguments: [String(expectVer), claim?.value ?? '', ...ops.flatMap(commitArgs)],
      }))
      return r === 1 ? 'ok' : r === 0 ? 'missing' : r === -2 ? 'taken' : 'stale'
    },
    get: (k) => c.get(k),
    mGet: (keys) => (keys.length ? c.mGet(keys) : Promise.resolve([])),
    set: (k, v, { ttlSec = undefined } = {}) => c.set(k, v, ttlSec ? { EX: ttlSec } : {}),
    setNX: async (k, v, { ttlSec = undefined } = {}) => (await c.set(k, v, { NX: true, ...(ttlSec ? { EX: ttlSec } : {}) })) === 'OK',
    del: (k) => c.del(k),
    zAdd: (k, score, member) => c.zAdd(k, [{ score, value: member }]),
    zRem: (k, member) => c.zRem(k, member),
    zRemByScore: (k, min, max) => c.zRemRangeByScore(k, min, max),
    zRangeRev: (k, start, stop) => c.zRange(k, start, stop, { REV: true }),
    zCard: (k) => c.zCard(k),
    zIncrBy: (k, by, member) => c.zIncrBy(k, by, member),
    zEntries: (k) => c.zRangeWithScores(k, 0, -1, { REV: true }).then((rows) => rows.map((r) => ({ member: r.value, score: r.score }))),
    // B-02: several writes as one MULTI/EXEC transaction.
    async batch(ops) {
      const m = c.multi()
      for (const o of ops) {
        if (o[0] === 'set') m.set(o[1], o[2], o[3]?.ttlSec ? { EX: o[3].ttlSec } : {})
        else if (o[0] === 'del') m.del(o[1])
        else if (o[0] === 'zAdd') m.zAdd(o[1], [{ score: o[2], value: o[3] }])
        else if (o[0] === 'zRem') m.zRem(o[1], o[2])
        else throw new Error(`unknown batch op: ${String(/** @type {unknown[]} */ (o)[0])}`)
      }
      await m.exec()
    },
  }
}

// ---------------------------------------------------------------------------
// Settings validation

/** @param {SettingDef} def @param {unknown} v */
function validSetting(def, v) {
  if (v === null && def.nullable) return true
  switch (def.type) {
    case 'boolean': return typeof v === 'boolean'
    case 'string': return typeof v === 'string' && v.length <= (def.max ?? Infinity)
    case 'string[]': return Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length <= 60)
    case 'number': return typeof v === 'number' && Number.isFinite(v) && v >= (def.min ?? -Infinity) && v <= (def.max ?? Infinity) && (!def.int || Number.isInteger(v))
    /* c8 ignore next */
    default: return false
  }
}
/** @returns {Record<string, unknown>} */
export const defaultSettings = () => Object.fromEntries(Object.entries(SETTINGS).map(([k, d]) => [k, structuredClone(d.default)]))

// ---------------------------------------------------------------------------

/**
 * Typed helpers over a kv adapter. Options: `log` ({ warn }), `jobKeep` (jobs kept in
 * the recent index), `failureKeep` (failed jobs kept in the failure index).
 * @param {Kv} kv
 * @param {{ log?: { warn: (msg: string) => void }, jobKeep?: number, failureKeep?: number, auditKeep?: number }} [opts]
 */
export function createDb(kv, { log = console, jobKeep = JOB_KEEP, failureKeep = FAILURE_KEEP, auditKeep = AUDIT_KEEP } = {}) {
  const now = () => new Date().toISOString()

  /** @param {string} key */
  async function readJson(key) {
    return parseJson(key, await kv.get(key))
  }
  /** @param {string} key @param {string | null} raw */
  function parseJson(key, raw) {
    if (raw == null) return null
    try {
      return JSON.parse(raw)
    } catch {
      log.warn(`[db] corrupt JSON in ${key}; skipped`)
      return null
    }
  }
  /** @param {string} key @param {unknown} value @param {TtlOpts} [opts] */
  const writeJson = (key, value, opts) => kv.set(key, JSON.stringify(value), opts)
  // Several writes at once (B-02): one transaction where the kv has batch(); in order otherwise.
  /** @param {BatchOp[]} ops */
  const batch = async (ops) => {
    if (kv.batch) return kv.batch(ops)
    for (const o of ops) {
      if (o[0] === 'set') await kv.set(o[1], o[2], o[3])
      else if (o[0] === 'del') await kv.del(o[1])
      else if (o[0] === 'zAdd') await kv.zAdd(o[1], o[2], o[3])
      else if (o[0] === 'zRem') await kv.zRem(o[1], o[2])
    }
  }
  /** @param {string} key @param {unknown} value @returns {BatchOp} */
  const setJson = (key, value) => ['set', key, JSON.stringify(value)]

  /** Records listed by an index, newest first; vanished or corrupt ones are skipped. */
  /** @param {string} index @param {string} prefix */
  async function listBy(index, prefix, limit = 100) {
    const ids = await kv.zRangeRev(index, 0, limit - 1)
    // One MGET for the whole list (2026-12-17): one round trip and one command, where a GET per
    // record cost up to 200 commands (the health check lists 200 jobs). Order follows the index.
    const keys = ids.map((id) => `${prefix}${id}`)
    const rows = (await kv.mGet(keys)).map((raw, i) => parseJson(keys[i], raw))
    return rows.filter(Boolean)
  }

  // ---- schema
  async function schemaVersion() {
    const v = Number(await kv.get('schema:version'))
    return Number.isInteger(v) && v > 0 ? v : 0
  }

  // ---- users
  /** @param {string | null | undefined} id @returns {Promise<DbUser | null>} */
  async function getUser(id) {
    return id ? readJson(`user:${id}`) : null
  }
  /** @param {unknown} email */
  async function getUserByEmail(email) {
    const id = await kv.get(`user:email:${normEmail(email)}`)
    const user = await getUser(id)
    // An address the account has left (a change cut off half-way) signs nobody in.
    return user?.email === normEmail(email) ? user : null
  }
  /**
   * The end of a break kept for this address after its account went (ISO), or null.
   * @param {unknown} email @returns {Promise<string | null>}
   */
  async function emailExclusion(email) {
    return activeExclusion({ excludedUntil: await kv.get(exclusionKey(email)) })
  }
  /**
   * The write that keeps a running break for an address its account is leaving, or none.
   * @param {{ email: string, excludedUntil?: string | null }} user @returns {BatchOp[]}
   */
  const keepExclusion = (user) => {
    const until = activeExclusion(user)
    return until ? [['set', exclusionKey(user.email), until, { ttlSec: Math.ceil((Date.parse(until) - Date.now()) / 1000) }]] : []
  }
  /** `terms`: the version of the terms accepted at sign-up, if any. */
  /** @param {{ email?: unknown, passwordHash?: unknown, role?: string, terms?: string | null }} [input] @returns {Promise<DbUser>} */
  async function createUser({ email = undefined, passwordHash = undefined, role = 'user', terms = null } = {}) {
    const e = normEmail(email)
    if (!EMAIL.test(e) || e.length > 254) throw invalid('a valid email address is required')
    if (typeof passwordHash !== 'string' || !passwordHash) throw invalid('a password hash is required')
    if (!ROLES.includes(role)) throw invalid(`role must be one of ${ROLES.join(', ')}`)
    if (await emailExclusion(e)) throw new DbError('email_excluded', 'that email is on a self-exclusion break')
    const id = randomUUID()
    // Claimed for a minute only, and kept for good with the account itself: a sign-up cut off in
    // between must not hold an address that has no account (iteration 174, code review G9).
    const key = `user:email:${e}`
    if (!(await kv.setNX(key, id, { ttlSec: EMAIL_CLAIM_SEC }))) throw new DbError('email_taken', 'that email is already registered')
    const t = now()
    const user = { id, email: e, passwordHash, role, ...(terms ? { terms: [{ version: terms, at: t }] } : {}), createdAt: t, updatedAt: t }
    try {
      await batch([setJson(`user:${id}`, user), ['zAdd', 'users:index', Date.parse(t), id], ['set', key, id]])
    } catch (err) {
      // Free at once for another try, unless the account was saved and only the answer was lost.
      // Redis may still be away: then the claim runs out by itself.
      try { if (!(await getUser(id))) await kv.del(key) } catch { /* the first error is the one to report */ }
      throw err
    }
    return user
  }
  /** @typedef {{ id?: unknown, role?: unknown, disabled?: unknown, mfa?: unknown, mfaUse?: { secret: string, step?: number, recovery?: string, renew?: string[] }, mfaPending?: unknown, excludedUntil?: unknown, passwordHash?: unknown, email?: unknown, acceptTerms?: unknown, spendLimit?: unknown }} UserPatch */
  /**
   * Apply `patch` to an account; null when there is none. Read, check and write as one step, on
   * one server process or several (iteration 135): two updates at once (say a break and a new
   * address) both stay, and one landing after a deletion does not bring the account back.
   * @param {string} id @param {UserPatch} [patch] @returns {Promise<DbUser | null>}
   */
  const updateUser = (id, patch = {}) => withLock(`user:${id}`, async () => {
    if ('id' in patch && patch.id !== id) throw invalid('a user id cannot change')
    for (let attempt = 0; ; attempt++) {
      const user = await getUser(id)
      if (!user) return null
      const next = nextUser(user, patch)
      const moved = next.email !== user.email
      if (moved) {
        // An address kept by a break is refused, unless the account's own break lasts as long
        // (it is going back to its old address).
        const until = await emailExclusion(next.email)
        if (until && until > (activeExclusion(user) ?? '')) throw new DbError('email_excluded', 'that email is on a self-exclusion break')
      }
      const ver = user.ver ?? 0
      next.ver = ver + 1
      // The account, its new address, its old one and a break kept with that one change together or
      // not at all (iteration 187): with the address claimed first, a write that failed kept it.
      const key = `user:email:${next.email}`
      const out = await kv.commitIfVer(`user:${id}`, ver, [
        setJson(`user:${id}`, next), ['zAdd', 'users:index', Date.parse(user.createdAt), id],
        ...(moved ? [/** @type {BatchOp} */ (['set', key, id]), /** @type {BatchOp} */ (['del', `user:email:${user.email}`]), ...keepExclusion(user)] : []),
      ], moved ? { key, value: id } : undefined)
      if (out === 'missing') return null
      if (out === 'taken') throw new DbError('email_taken', 'that email is already registered')
      if (out === 'ok') {
        // A disabled account is signed out everywhere at once.
        if (next.disabled && !user.disabled) await revokeUserSessions(id)
        return next
      }
      if (attempt >= 4) throw new DbError('conflict', 'too many concurrent edits; try again')
    }
  })
  /** The account with `patch` applied and checked. @param {DbUser} user @param {UserPatch} patch @returns {DbUser} */
  function nextUser(user, patch) {
    /** @type {DbUser} */
    const next = { ...user }
    if (patch.role !== undefined) {
      if (typeof patch.role !== 'string' || !ROLES.includes(patch.role)) throw invalid(`role must be one of ${ROLES.join(', ')}`)
      next.role = patch.role
    }
    if (patch.disabled !== undefined) {
      if (typeof patch.disabled !== 'boolean') throw invalid('disabled must be true or false')
      next.disabled = patch.disabled
    }
    // Second factor (B-31-b-1): the encrypted secret, last used time step and hashed recovery
    // codes; `mfaPending` holds a secret between setup and the first valid code. null clears.
    if (patch.mfa !== undefined) {
      const m = patch.mfa
      if (m === null) delete next.mfa
      else if (isRec(m) && typeof m.secret === 'string' && typeof m.enabledAt === 'string' && typeof m.lastStep === 'number' && Number.isInteger(m.lastStep) && Array.isArray(m.recovery) && m.recovery.every((/** @type {unknown} */ h) => typeof h === 'string')) {
        next.mfa = { secret: m.secret, enabledAt: m.enabledAt, lastStep: m.lastStep, recovery: [...m.recovery] }
      } else throw invalid('mfa must be null or { secret, enabledAt, lastStep, recovery[] }')
    }
    // A code used, or new recovery codes, for the two-step sign-in with this secret. Applied to the
    // account as it is now, in the step written as one (iteration 177, code review G12): written back
    // from an earlier read, it restored a code spent meanwhile, or two-step sign-in just turned off.
    if (patch.mfaUse && user.mfa?.secret === patch.mfaUse.secret) {
      const { step, recovery, renew } = patch.mfaUse
      next.mfa = { ...user.mfa, lastStep: Math.max(user.mfa.lastStep, step ?? 0), recovery: renew ? [...renew] : user.mfa.recovery.filter((h) => h !== recovery) }
    }
    if (patch.mfaPending !== undefined) {
      const m = patch.mfaPending
      if (m === null) delete next.mfaPending
      else if (isRec(m) && typeof m.secret === 'string' && typeof m.createdAt === 'string') next.mfaPending = { secret: m.secret, createdAt: m.createdAt }
      else throw invalid('mfaPending must be null or { secret, createdAt }')
    }
    // Self-exclusion (shared/self-exclusion.mjs): when the break ends (ISO instant) and when it
    // was last set. Only server/auth.mjs sets it. An end never moves a running break earlier: checked
    // here, in the step that is written as one, so of two breaks chosen at once the longer stays
    // whichever is saved last (iteration 173, code review G6).
    if (patch.excludedUntil !== undefined) {
      const u = patch.excludedUntil
      if (u === null) { delete next.excludedUntil; delete next.excludedAt }
      else if (typeof u === 'string' && Number.isFinite(Date.parse(u))) {
        const [end, running] = [new Date(u).toISOString(), activeExclusion(user)]
        next.excludedUntil = running && running > end ? running : end
        next.excludedAt = now()
      }
      else throw invalid('excludedUntil must be null or an ISO date-time')
    }
    if (patch.passwordHash !== undefined) {
      if (typeof patch.passwordHash !== 'string' || !patch.passwordHash) throw invalid('a password hash is required')
      next.passwordHash = patch.passwordHash
    }
    if (patch.email !== undefined) {
      const e = normEmail(patch.email)
      if (e !== user.email && (!EMAIL.test(e) || e.length > 254)) throw invalid('a valid email address is required')
      next.email = e
    }
    // The versions of the terms accepted, oldest first, each with when. Only added to, so what
    // someone accepted before stays on record; accepting the latest again changes nothing.
    if (patch.acceptTerms !== undefined) {
      if (typeof patch.acceptTerms !== 'string' || !patch.acceptTerms) throw invalid('a version of the terms is required')
      const past = user.terms ?? []
      if (past.at(-1)?.version !== patch.acceptTerms) next.terms = [...past, { version: patch.acceptTerms, at: now() }]
    }
    // Their own monthly limit (shared/spend-limit.mjs): { amount, currency }, 'reviewed' when they
    // looked at it again and kept it, null to remove it.
    if (patch.spendLimit === null) delete next.spendLimit
    else if (patch.spendLimit === 'reviewed') { if (user.spendLimit) next.spendLimit = { ...user.spendLimit, reviewedAt: now() } }
    else if (patch.spendLimit !== undefined) {
      const l = isRec(patch.spendLimit) ? makeLimit(patch.spendLimit.amount, patch.spendLimit.currency, now()) : null
      if (!l) throw invalid('a limit needs an amount above 0 and a known currency')
      next.spendLimit = l
    }
    next.updatedAt = now()
    return next
  }
  async function listUsers(limit = 500) {
    return (/** @type {DbUser[]} */ (await listBy('users:index', 'user:', limit))).sort((a, b) => a.email.localeCompare(b.email))
  }
  /** @param {string} id */
  async function deleteUser(id) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const user = await getUser(id)
      if (!user) return false
      // Every key gathered first, then one step (B-18): a failure part-way left the user half deleted,
      // with the email still claimed. Read again if the account changed meanwhile (iteration 187): its
      // new address stayed held by an account that was gone, and a break just started was lost.
      const pushIds = await kv.zRangeRev(`user:${id}:push`, 0, -1)
      const keys = [
        ...(await kv.zRangeRev(`user:${id}:sessions`, 0, -1)).map((h) => `session:${h}`),
        ...(await kv.zRangeRev(`user:${id}:accas`, 0, -1)).map((a) => `acca:${a}`),
        ...(await kv.zRangeRev(`user:${id}:convs`, 0, -1)).map((c) => `conv:${c}`),
        ...pushIds.map((d) => `push:device:${d}`), `user:${id}:push`,
        `calls:${id}`, `user:${id}:sessions`, `user:${id}:accas`, `user:${id}:convs`, `user:${id}:mfafail`, `user:email:${user.email}`, `user:${id}`,
      ]
      const out = await kv.commitIfVer(`user:${id}`, user.ver ?? 0, [
        ...keys.map((k) => /** @type {BatchOp} */ (['del', k])), ...pushIds.map((d) => /** @type {BatchOp} */ (['zRem', 'push:index', d])),
        ['zRem', 'users:index', id], ['zRem', 'users:lastused', id], ...keepExclusion(user),
      ])
      if (out === 'ok') return true
    }
    throw new DbError('conflict', 'too many concurrent edits; try again')
  }
  /** When the account last signed in, or was first checked without a recorded sign-in (ISO); null: neither yet. @param {string} id */
  async function lastUsedAt(id) {
    const e = (await kv.zEntries('users:lastused')).find((x) => x.member === id)
    return e ? new Date(e.score).toISOString() : null
  }
  /**
   * Delete the accounts nobody has used for `months` (iteration 138), longest unused first, at most
   * `limit` a run, so that a mistake cannot empty the site in one night. A session lasts up to
   * SESSION_TTL_SECONDS after a sign-in and is not recorded as it is used, so that is added to the
   * period. Never deleted: administrators, disabled accounts (the address would be free to register
   * again), accounts on a break and accounts still signed in somewhere. An account with no recorded
   * sign-in starts counting now. `months` null: the period is not chosen, so nobody is deleted.
   * @param {{ months: number | null, limit?: number }} opts
   * @returns {Promise<{ deleted: string[], started: number, kept: number, left: number }>} `kept`: due, but never deleted
   */
  async function deleteUnusedUsers({ months, limit = 50 }) {
    if (months !== null && !(Number.isInteger(months) && months >= UNUSED_MONTHS_MIN)) throw invalid(`months must be a whole number, ${UNUSED_MONTHS_MIN} or more`)
    // The dates first: an account made in between is then in the index but has no date, never the reverse.
    const used = (await kv.zEntries('users:lastused')).reverse() // longest ago first
    const ids = new Set(await kv.zRangeRev('users:index', 0, -1))
    const known = new Set(used.map((e) => e.member))
    const out = { deleted: /** @type {string[]} */ ([]), started: 0, kept: 0, left: 0 }
    for (const id of ids) {
      if (known.has(id)) continue
      await kv.zAdd('users:lastused', Date.now(), id)
      out.started++
    }
    for (const id of known) if (!ids.has(id)) await kv.zRem('users:lastused', id) // the account is gone
    if (months === null) return out
    const cutoff = new Date(Date.now() - SESSION_TTL_SECONDS * 1000)
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months)
    for (const { member: id, score } of used) {
      if (score >= cutoff.getTime()) break
      const user = ids.has(id) ? await getUser(id) : null
      if (!user) continue
      if (user.role !== 'user' || user.disabled || activeExclusion(user) || (await listSessions(id)).length) out.kept++
      else if (out.deleted.length >= limit) out.left++
      else if (await deleteUser(id)) out.deleted.push(id)
    }
    return out
  }

  // ---- sessions
  /** @param {string} userId @param {{ ttlSec?: number }} [opts] */
  async function createSession(userId, { ttlSec = SESSION_TTL_SECONDS } = {}) {
    if (!(await getUser(userId))) throw notFound('no such user')
    await kv.zAdd('users:lastused', Date.now(), userId)
    const token = randomBytes(32).toString('base64url')
    const h = hashToken(token)
    const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString()
    await writeJson(`session:${h}`, { userId, createdAt: now(), expiresAt }, { ttlSec })
    // The index scores each session by its expiry. A session key ends with its Redis TTL, but its
    // index entry stayed until sign-out (iteration 36 audit): an account that never signs out
    // grew the set forever. Each new session drops the expired entries.
    await kv.zRemByScore(`user:${userId}:sessions`, 0, Date.now())
    await kv.zAdd(`user:${userId}:sessions`, Date.parse(expiresAt), h)
    return { token, expiresAt }
  }
  /** @param {unknown} token @returns {Promise<DbSession | null>} */
  async function getSession(token) {
    if (typeof token !== 'string' || !token) return null
    const s = await readJson(`session:${hashToken(token)}`)
    if (!s || Date.parse(s.expiresAt) <= Date.now()) return null
    return s
  }
  /** @param {unknown} token */
  async function revokeSession(token) {
    if (typeof token !== 'string' || !token) return false
    const h = hashToken(token)
    const s = await readJson(`session:${h}`)
    if (s) await kv.zRem(`user:${s.userId}:sessions`, h)
    return (await kv.del(`session:${h}`)) > 0
  }
  /** @param {string} userId */
  async function revokeUserSessions(userId) {
    let n = 0
    for (const h of await kv.zRangeRev(`user:${userId}:sessions`, 0, -1)) n += (await kv.del(`session:${h}`)) > 0 ? 1 : 0
    await kv.del(`user:${userId}:sessions`)
    return n
  }

  /** An account's live sessions, newest expiry first. @param {string} userId @returns {Promise<DbSession[]>} */
  async function listSessions(userId) {
    const rows = await listBy(`user:${userId}:sessions`, 'session:', 1000)
    return rows.filter((s) => Date.parse(s.expiresAt) > Date.now())
  }

  // ---- saved accumulators (owner-scoped)
  // Only these fields are stored; anything else a client sends (combined odds, returns,
  // ownerId, …) is dropped, and odds are recomputed from the legs when read.
  /** @param {Record<string, unknown> | null | undefined} raw */
  const accaFields = (raw) => {
    const clean = sanitizeSlip(raw)
    return {
      name: typeof raw?.name === 'string' ? raw.name.trim().slice(0, 60) : '',
      legs: clean.legs,
      stake: clean.stake,
      totalOdds: clean.totalOdds ?? null,
      currency: clean.currency,
      placedAt: typeof raw?.placedAt === 'string' && Number.isFinite(Date.parse(raw.placedAt)) ? raw.placedAt : null,
      results: cleanResults(raw?.results, clean.legs),
      cashOut: isValidCashOut(raw?.cashOut) ? normalizeMoney(/** @type {number} */ (raw?.cashOut)) : null, // whole cents (B-01)
      source: ACCA_SOURCES.includes(raw?.source) ? /** @type {string} */ (raw?.source) : 'custom',
      clientId: typeof raw?.clientId === 'string' && /^[\w-]{1,40}$/.test(raw.clientId) ? raw.clientId : null,
    }
  }
  /** @param {string} ownerId @param {string} id */
  async function getAccumulator(ownerId, id) {
    const a = await readJson(`acca:${id}`)
    return a && a.ownerId === ownerId ? a : null
  }
  /** @param {string} ownerId @param {Record<string, unknown> | null | undefined} slip */
  async function saveAccumulator(ownerId, slip) {
    if (!(await getUser(ownerId))) throw notFound('no such user')
    const index = `user:${ownerId}:accas`
    const limit = () => new DbError('limit', `at most ${MAX_SAVED_PER_USER} saved accumulators`)
    if ((await kv.zCard(index)) >= MAX_SAVED_PER_USER) throw limit()
    const t = now()
    const acca = { id: randomUUID(), ownerId, ...accaFields(slip), audit: [], rev: 1, createdAt: t, updatedAt: t }
    await batch([setJson(`acca:${acca.id}`, acca), ['zAdd', index, Date.parse(t), acca.id]])
    // Saves racing past the check above (B-02): the oldest MAX_SAVED_PER_USER stay; a later one
    // takes itself back out.
    if ((await kv.zCard(index)) > MAX_SAVED_PER_USER) {
      const newestFirst = await kv.zRangeRev(index, 0, -1)
      if (newestFirst.length - 1 - newestFirst.indexOf(acca.id) >= MAX_SAVED_PER_USER) {
        await batch([['del', `acca:${acca.id}`], ['zRem', index, acca.id]])
        throw limit()
      }
    }
    return acca
  }
  // Read-check-write of one accumulator runs one at a time per id (B-04), so two edits from
  // the same revision cannot both pass the check. This serialises within one API process;
  // several processes would need Redis WATCH (docs/ralph/BACKLOG.md B-20).
  /** @type {Map<string, Promise<unknown>>} */
  const locks = new Map()
  /** @template T @param {string} key @param {() => Promise<T>} fn @returns {Promise<T>} */
  const withLock = (key, fn) => {
    const run = (locks.get(key) ?? Promise.resolve()).then(fn)
    const tail = run.catch(() => {})
    locks.set(key, tail)
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key) })
    return run
  }
  /**
   * Apply `patch`. With `ifRev`, only when the stored revision is still that one; otherwise a
   * DbError 'conflict' carrying the current record, and nothing is written (B-04).
   * @param {string} ownerId @param {string} id @param {Record<string, unknown>} [patch] @param {{ ifRev?: number }} [opts]
   */
  const updateAccumulator = (ownerId, id, patch = {}, { ifRev = undefined } = {}) => withLock(`acca:${id}`, async () => {
    // Another process may write between our read and our write (B-20): the write only lands
    // if the record is still at the write we read (`ver`); otherwise read again (a few times).
    for (let attempt = 0; ; attempt++) {
      const a = await getAccumulator(ownerId, id)
      if (!a) return null
      const rev = a.rev ?? 0
      if (ifRev !== undefined && ifRev !== rev) throw Object.assign(new DbError('conflict', 'changed since it was loaded'), { current: a })
      const ver = a.ver ?? 0
      const next = { ...nextAccumulator(a, patch, rev), ver: ver + 1 }
      const out = kv.setJsonIfVer
        ? await kv.setJsonIfVer(`acca:${id}`, ver, JSON.stringify(next), `user:${ownerId}:accas`, Date.parse(next.updatedAt), id)
        : (await batch([setJson(`acca:${id}`, next), ['zAdd', `user:${ownerId}:accas`, Date.parse(next.updatedAt), id]]), 'ok')
      if (out === 'ok') return next
      if (out === 'missing') return null // deleted meanwhile: never written back
      if (attempt >= 4) throw new DbError('conflict', 'too many concurrent edits; try again')
    }
  })
  /**
   * @param {{ id: string, ownerId: string, createdAt: string, [k: string]: unknown }} a
   * @param {Record<string, unknown>} patch @param {number} rev
   */
  function nextAccumulator(a, patch, rev) {
    const t = now()
    const fields = accaFields({ ...a, ...patch })
    // The price for the whole bet belongs to its exact selections: an edit that changes them
    // without naming a price (a copy of the app from before iteration 158) drops it.
    const keys = (/** @type {unknown} */ legs) => (Array.isArray(legs) ? legs : []).map((l) => l?.key).join()
    if (patch.legs !== undefined && patch.totalOdds === undefined && keys(fields.legs) !== keys(a.legs)) fields.totalOdds = null
    /** @type {Record<string, unknown>} */
    const f2 = fields
    const edited = EDITED_FIELDS.some((f) => JSON.stringify(a[f] ?? null) !== JSON.stringify(f2[f] ?? null))
    // The trail is the server's (B-08): appended from the stored values, never taken from a client.
    const changes = AUDITED_FIELDS.filter((f) => (a[f] ?? null) !== (f2[f] ?? null)).map((f) => ({ at: t, field: f, from: a[f] ?? null, to: f2[f] ?? null }))
    const audit = [...(Array.isArray(a.audit) ? a.audit : []), ...changes].slice(-MAX_AUDIT)
    return { ...a, ...fields, audit, rev: edited ? rev + 1 : rev, id: a.id, ownerId: a.ownerId, createdAt: a.createdAt, updatedAt: t }
  }
  // Under the same lock: a delete landing between an update's read and write would otherwise
  // be undone by that write (the record and its index entry put back).
  /** @param {string} ownerId @param {string} id */
  const deleteAccumulator = (ownerId, id) => withLock(`acca:${id}`, async () => {
    if (!(await getAccumulator(ownerId, id))) return false
    await batch([['del', `acca:${id}`], ['zRem', `user:${ownerId}:accas`, id]])
    return true
  })
  /** The reader's own calls (iteration 210, shared/calls.mjs), oldest first. @param {string} userId @returns {Promise<Call[]>} */
  const getCalls = async (userId) => cleanCalls(await readJson(`calls:${userId}`))
  /**
   * Change an account's calls; null when there is no such account. Written in one step with the account's write
   * counter: two changes at once both stay, and one landing after a deletion leaves nothing behind.
   * @param {string} userId @param {(calls: Call[]) => Call[] | Promise<Call[]>} change gives the same list back to write nothing
   * @returns {Promise<Call[] | null>}
   */
  const updateCalls = (userId, change) => withLock(`user:${userId}`, async () => {
    for (let attempt = 0; ; attempt++) {
      const user = await getUser(userId) // before the calls: a change after this is a newer `ver`
      if (!user) return null
      const calls = await getCalls(userId)
      const next = await change(calls)
      if (next === calls) return calls
      const ver = user.ver ?? 0
      const out = await kv.commitIfVer(`user:${userId}`, ver, [
        setJson(`user:${userId}`, { ...user, ver: ver + 1 }),
        next.length ? setJson(`calls:${userId}`, next) : ['del', `calls:${userId}`],
      ])
      if (out === 'ok') return next
      if (out === 'missing') return null
      if (attempt >= 4) throw new DbError('conflict', 'too many concurrent edits; try again')
    }
  })
  /** Every account with calls, newest account first, a few at a time. @returns {AsyncGenerator<{ userId: string, calls: Call[] }>} */
  async function* eachCalls(size = 20) {
    const ids = await kv.zRangeRev('users:index', 0, -1)
    for (let i = 0; i < ids.length; i += size) {
      const part = ids.slice(i, i + size)
      const raws = await kv.mGet(part.map((id) => `calls:${id}`))
      for (const [j, raw] of raws.entries()) {
        const calls = cleanCalls(parseJson(`calls:${part[j]}`, raw))
        if (calls.length) yield { userId: part[j], calls }
      }
    }
  }
  /** @param {string} ownerId */
  const listAccumulators = (ownerId, limit = 200) => listBy(`user:${ownerId}:accas`, 'acca:', limit)

  // ---- conversations (owner-scoped)
  const cleanTitle = (/** @type {unknown} */ t) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, 80) : '')
  /** @param {string} ownerId @param {{ title?: unknown }} [opts] */
  async function createConversation(ownerId, { title = '' } = {}) {
    if (!(await getUser(ownerId))) throw notFound('no such user')
    const t = now()
    const c = { id: randomUUID(), ownerId, title: cleanTitle(title), messages: [], slip: null, createdAt: t, updatedAt: t }
    await batch([setJson(`conv:${c.id}`, c), ['zAdd', `user:${ownerId}:convs`, Date.parse(t), c.id]])
    return c
  }
  /** @param {string} ownerId @param {string} id @returns {Promise<DbConversation | null>} */
  async function getConversation(ownerId, id) {
    const c = await readJson(`conv:${id}`)
    return c && c.ownerId === ownerId ? c : null
  }
  /**
   * Read, change and write one conversation, losing no other write (iteration 94, code review
   * F14): one at a time per id in this process, and only onto the write that was read (`ver`), as
   * updateAccumulator does; otherwise read again. Null when it is gone, which is never undone.
   * @param {string} ownerId @param {string} id
   * @param {(c: DbConversation) => Partial<DbConversation>} change
   * @returns {Promise<DbConversation | null>}
   */
  const updateConversation = (ownerId, id, change) => withLock(`conv:${id}`, async () => {
    for (let attempt = 0; ; attempt++) {
      const c = await getConversation(ownerId, id)
      if (!c) return null
      const ver = c.ver ?? 0
      const next = { ...c, ...change(c), ver: ver + 1 }
      const index = `user:${ownerId}:convs`
      const out = kv.setJsonIfVer
        ? await kv.setJsonIfVer(`conv:${id}`, ver, JSON.stringify(next), index, Date.parse(next.updatedAt), id)
        : (await batch([setJson(`conv:${id}`, next), ['zAdd', index, Date.parse(next.updatedAt), id]]), 'ok')
      if (out === 'ok') return next
      if (out === 'missing') return null
      if (attempt >= 4) throw new DbError('conflict', 'too many concurrent changes; try again')
    }
  })
  /**
   * @param {string} ownerId @param {string} id
   * @param {{ role?: unknown, content?: unknown }[]} messages
   * @param {{ slip?: unknown }} [opts]
   */
  async function appendMessages(ownerId, id, messages, { slip = undefined } = {}) {
    if (!(await getConversation(ownerId, id))) return null
    for (const m of messages) {
      if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') throw invalid('messages need role user|assistant and text content')
    }
    const added = messages.map((m) => ({ role: String(m.role), content: String(m.content).slice(0, 8000), at: now() }))
    return updateConversation(ownerId, id, (c) => ({
      messages: [...c.messages, ...added].slice(-MAX_MESSAGES), updatedAt: now(),
      ...(slip !== undefined ? { slip: slip == null ? null : sanitizeSlip(slip) } : {}),
    }))
  }
  /** @param {string} ownerId */
  const listConversations = (ownerId, limit = 50) => listBy(`user:${ownerId}:convs`, 'conv:', limit)
  /**
   * Every conversation, a few read at a time (they have no limit on their number). The ids are
   * taken first, so one that becomes active meanwhile is neither missed nor given twice.
   * @param {string} ownerId @returns {AsyncGenerator<DbConversation>}
   */
  async function* eachConversation(ownerId, size = 10) {
    const keys = (await kv.zRangeRev(`user:${ownerId}:convs`, 0, -1)).map((id) => `conv:${id}`)
    for (let i = 0; i < keys.length; i += size) {
      const part = keys.slice(i, i + size)
      const raws = await kv.mGet(part)
      yield* raws.map((raw, j) => parseJson(part[j], raw)).filter((c) => c?.ownerId === ownerId)
    }
  }
  /** Rename; the order of the list (most recently active first) does not change. */
  /** @param {string} ownerId @param {string} id @param {unknown} title */
  async function renameConversation(ownerId, id, title) {
    if (!(await getConversation(ownerId, id))) return null
    const clean = cleanTitle(title)
    if (!clean) throw invalid('a title is required')
    return updateConversation(ownerId, id, () => ({ title: clean }))
  }
  /** @param {string} ownerId @param {string} id */
  const deleteConversation = (ownerId, id) => withLock(`conv:${id}`, async () => {
    if (!(await getConversation(ownerId, id))) return false
    await batch([['del', `conv:${id}`], ['zRem', `user:${ownerId}:convs`, id]])
    return true
  })

  // ---- jobs
  async function trimJobs() {
    const extra = (await kv.zCard('jobs:index')) - jobKeep
    if (extra <= 0) return
    for (const id of await kv.zRangeRev('jobs:index', jobKeep, -1)) {
      const j = await readJson(`job:${id}`)
      if (!j || j.status !== 'error') await kv.del(`job:${id}`) // failures live on in jobs:failures
      await kv.zRem('jobs:index', id)
    }
  }
  /** @param {unknown} type @param {Record<string, unknown>} [meta] @returns {Promise<DbJob>} */
  async function createJob(type, meta = {}) {
    if (typeof type !== 'string' || !type || type.length > 40) throw invalid('a job type is required')
    const t = now()
    const job = { id: randomUUID(), type, status: 'running', meta, error: null, startedAt: t, finishedAt: null, durationMs: null }
    await writeJson(`job:${job.id}`, job)
    await kv.zAdd('jobs:index', Date.parse(t), job.id)
    await trimJobs()
    return job
  }
  /** @param {string} id @returns {Promise<DbJob | null>} */
  const getJob = (id) => readJson(`job:${id}`)
  /**
   * @param {string} id @param {{ status?: unknown, error?: unknown, meta?: Record<string, unknown> }} [outcome]
   * @returns {Promise<DbJob | null>}
   */
  async function finishJob(id, { status = undefined, error = null, meta = {} } = {}) {
    if (typeof status !== 'string' || !JOB_STATUSES.includes(status)) throw invalid(`status must be one of ${JOB_STATUSES.join(', ')}`)
    const j = await getJob(id)
    if (!j) return null
    const t = now()
    const next = { ...j, status, error: error == null ? null : String(error).slice(0, 500), meta: { ...j.meta, ...meta }, finishedAt: t, durationMs: Date.parse(t) - Date.parse(j.startedAt) }
    await writeJson(`job:${id}`, next)
    // S-10: a copy of the last success of each type, kept however many newer jobs trim the
    // index, so a daily job (cron:backup) stays visible next to ~48 hourly ones a day.
    if (status === 'ok') await writeJson(`jobs:lastok:${j.type}`, next)
    if (status === 'error') {
      await kv.zAdd('jobs:failures', Date.parse(j.startedAt), id)
      if ((await kv.zCard('jobs:failures')) > failureKeep) {
        const recent = new Set(await kv.zRangeRev('jobs:index', 0, -1))
        for (const old of await kv.zRangeRev('jobs:failures', failureKeep, -1)) {
          if (!recent.has(old)) await kv.del(`job:${old}`) // still listed among recent jobs: keep it
          await kv.zRem('jobs:failures', old)
        }
      }
    }
    return next
  }
  /** @param {number} [limit] @param {{ failures?: boolean }} [opts] @returns {Promise<DbJob[]>} */
  const listJobs = (limit = 50, { failures = false } = {}) => listBy(failures ? 'jobs:failures' : 'jobs:index', 'job:', limit)
  /** The last job of `type` that finished ok, or null (S-10). */
  /** @param {string} type @returns {Promise<DbJob | null>} */
  const lastSuccessfulJob = async (type) => (await readJson(`jobs:lastok:${type}`)) ?? null

  // ---- settings
  async function getSettings() {
    /** @type {Record<string, unknown>} */
    const stored = (await readJson('settings')) || {}
    const out = defaultSettings()
    for (const [k, def] of Object.entries(SETTINGS)) if (k in stored && validSetting(def, stored[k])) out[k] = stored[k]
    return /** @type {Settings} */ (out)
  }
  /** @param {string} key @returns {Promise<unknown>} */
  async function getSetting(key) {
    if (!SETTINGS[key]) throw invalid(`unknown setting ${key}`)
    return (await getSettings())[/** @type {keyof Settings} */ (key)]
  }
  /** @param {string} key @param {unknown} value */
  async function setSetting(key, value) {
    const def = SETTINGS[key]
    if (!def) throw invalid(`unknown setting ${key}`)
    if (!validSetting(def, value)) throw invalid(`${key} must be a ${def.type}`)
    const next = /** @type {Settings} */ ({ ...(await getSettings()), [key]: value })
    await writeJson('settings', next)
    return next
  }

  // Assistant tool usage (B6, AI-TOOL-10; shown to admins in ADM-07): one counter per
  // tool for calls and one for calls that returned an error. Atomic increments, no reads.
  /** @param {unknown} name @param {boolean} ok */
  async function recordToolUse(name, ok) {
    if (typeof name !== 'string' || !/^[a-z_]{1,40}$/.test(name)) return
    await kv.zIncrBy('usage:tools:calls', 1, name)
    if (!ok) await kv.zIncrBy('usage:tools:errors', 1, name)
  }
  // ---- response cache (B12 statistics): JSON values with a TTL, under cache:
  const cacheGet = (/** @type {string} */ key) => readJson(`cache:${key}`)
  /** @param {string} key @param {unknown} value @param {number} ttlSec */
  const cacheSet = async (key, value, ttlSec) => { await writeJson(`cache:${key}`, value, { ttlSec }) }

  async function toolUsage() {
    const errors = new Map((await kv.zEntries('usage:tools:errors')).map((e) => [e.member, e.score]))
    return (await kv.zEntries('usage:tools:calls'))
      .map((e) => ({ tool: e.member, calls: e.score, errors: errors.get(e.member) ?? 0 }))
      .sort((x, y) => y.calls - x.calls || x.tool.localeCompare(y.tool))
  }

  // ---- admin audit trail (B-31-a): who changed what, and the values before and after
  /**
   * @param {{ by?: string, action?: string, target?: string | null, before?: object | null, after?: object | null }} entry
   */
  async function recordAdminAction({ by = undefined, action = undefined, target = null, before = null, after = null } = {}) {
    if (typeof by !== 'string' || !by) throw invalid('the admin is required')
    if (typeof action !== 'string' || !action || action.length > 40) throw invalid('an action is required')
    const e = { id: randomUUID(), at: now(), by, action, target: target ?? null, before: before ?? null, after: after ?? null }
    await batch([setJson(`admin_audit:${e.id}`, e), ['zAdd', 'admin_audit:index', Date.parse(e.at), e.id]])
    if ((await kv.zCard('admin_audit:index')) > auditKeep) {
      for (const old of await kv.zRangeRev('admin_audit:index', auditKeep, -1)) {
        await batch([['del', `admin_audit:${old}`], ['zRem', 'admin_audit:index', old]])
      }
    }
    return e
  }
  /** @param {number} [limit] */
  const listAdminActions = (limit = 50) => listBy('admin_audit:index', 'admin_audit:', limit)

  // ---- wrong second-factor codes per account (iteration 80, code review F8): the sign-in
  // limiter counts per address and email, so many addresses could keep guessing one account's
  // 6-digit code. A sliding window: entries older than windowMs are dropped on each read.
  /** @param {string} userId @param {number} windowMs */
  async function mfaFailures(userId, windowMs) {
    const k = `user:${userId}:mfafail`
    await kv.zRemByScore(k, 0, Date.now() - windowMs)
    return kv.zCard(k)
  }
  /** @param {string} userId */
  async function noteMfaFailure(userId) {
    await kv.zAdd(`user:${userId}:mfafail`, Date.now(), `${Date.now()}:${randomBytes(6).toString('hex')}`)
  }
  /** @param {string} userId */
  async function clearMfaFailures(userId) {
    await kv.del(`user:${userId}:mfafail`)
  }
  /**
   * Claims one use of a second-factor code (iteration 81, code review F12), atomically: true for
   * the first caller, false for any other until the claim expires. The user record's lastStep and
   * recovery list are read, checked and written in separate steps, so two requests at once with
   * the same code could both pass; this SET NX decides between them.
   * @param {string} userId @param {'t' | 'r'} kind TOTP time step or recovery-code hash
   * @param {string} id @param {number} ttlSec
   */
  async function claimMfaUse(userId, kind, id, ttlSec) {
    return kv.setNX(`mfa:used:${userId}:${kind}:${id}`, '1', { ttlSec })
  }

  // ---- notices to a device (iteration 151, server/push-notices.mjs)
  /** The site's key pair; the first caller makes it. A push service accepts only notices signed with it. @returns {Promise<{ publicKey: string, privateKey: string }>} */
  async function pushKeys() {
    if (!(await kv.get('push:keys'))) {
      const { default: webpush } = await import('web-push') // once in the site's life
      await kv.setNX('push:keys', JSON.stringify(webpush.generateVAPIDKeys()))
    }
    const keys = await readJson('push:keys')
    if (!keys?.publicKey || !keys.privateKey) throw new DbError('unavailable', 'the keys for notices cannot be read')
    return keys
  }
  const pushDeviceId = (/** @type {string} */ endpoint) => hashToken(endpoint)
  /** Turn notices on for a device, or change what it gets. It lasts as long as the sign-in it was turned on in. */
  /** @param {string} userId @param {unknown} token the session's @param {PushChoice} choice */
  async function savePushDevice(userId, token, choice) {
    const session = await getSession(token)
    if (session?.userId !== userId) throw notFound('no such session')
    const id = pushDeviceId(choice.endpoint)
    const before = /** @type {PushDevice | null} */ (await readJson(`push:device:${id}`))
    if (before && before.userId !== userId) await kv.zRem(`user:${before.userId}:push`, id) // another account used this browser
    const until = Date.parse(session.expiresAt)
    /** @type {PushDevice} */
    const device = { ...choice, id, userId, session: hashToken(token), createdAt: before?.userId === userId ? before.createdAt : now(), updatedAt: now() }
    await batch([
      ['set', `push:device:${id}`, JSON.stringify(device), { ttlSec: Math.max(1, Math.ceil((until - Date.now()) / 1000)) }],
      ['zAdd', `user:${userId}:push`, until, id], ['zAdd', 'push:index', until, id],
    ])
    await kv.zRemByScore(`user:${userId}:push`, 0, Date.now())
    for (const old of (await kv.zRangeRev(`user:${userId}:push`, 0, -1)).filter((d) => d !== id).slice(MAX_PUSH_DEVICES - 1)) await deletePushDevice(userId, old)
    return device
  }
  /** Only the account's own device. @param {string} userId @param {string} id */
  async function deletePushDevice(userId, id) {
    const device = /** @type {PushDevice | null} */ (await readJson(`push:device:${id}`))
    if (device && device.userId !== userId) return false
    await batch([['del', `push:device:${id}`], ['zRem', `user:${userId}:push`, id], ['zRem', 'push:index', id]])
    return Boolean(device)
  }
  /** Those of `ids` still signed in; the others are deleted. @param {string[]} ids @returns {Promise<PushDevice[]>} */
  async function livePushDevices(ids) {
    /** @type {PushDevice[]} */
    const out = []
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200)
      const found = (await kv.mGet(part.map((d) => `push:device:${d}`))).flatMap((raw, n) => parseJson(`push:device:${part[n]}`, raw) ?? [])
      const sessions = found.length ? await kv.mGet(found.map((d) => `session:${d.session}`)) : []
      for (const [n, d] of found.entries()) {
        if (sessions[n]) out.push(d)
        else await deletePushDevice(d.userId, d.id)
      }
    }
    return out
  }
  /** Every device that gets notices. */
  async function allPushDevices() {
    await kv.zRemByScore('push:index', 0, Date.now())
    return livePushDevices(await kv.zRangeRev('push:index', 0, -1))
  }
  /** @param {string} userId */
  const listPushDevices = async (userId) => livePushDevices(await kv.zRangeRev(`user:${userId}:push`, 0, -1))
  const sentKey = (/** @type {string} */ device, /** @type {string} */ notice) => `push:sent:${device}:${hashToken(notice)}`
  /** True for the first to send this notice to this device. @param {string} device @param {string} notice @param {number} ttlSec */
  const claimPushNotice = (device, notice, ttlSec) => kv.setNX(sentKey(device, notice), '1', { ttlSec })
  /** It could not be sent after all. @param {string} device @param {string} notice */
  const releasePushNotice = (device, notice) => kv.del(sentKey(device, notice))

  return {
    schemaVersion, mfaFailures, noteMfaFailure, clearMfaFailures, claimMfaUse,
    getUser, getUserByEmail, createUser, updateUser, listUsers, deleteUser, deleteUnusedUsers, lastUsedAt, emailExclusion,
    createSession, getSession, revokeSession, revokeUserSessions, listSessions,
    getAccumulator, saveAccumulator, updateAccumulator, deleteAccumulator, listAccumulators, getCalls, updateCalls, eachCalls,
    createConversation, getConversation, appendMessages, listConversations, eachConversation, deleteConversation, renameConversation,
    createJob, getJob, finishJob, listJobs, lastSuccessfulJob, cacheGet, cacheSet,
    getSettings, getSetting, setSetting,
    recordToolUse, toolUsage,
    recordAdminAction, listAdminActions,
    pushKeys, pushDeviceId, savePushDevice, deletePushDevice, allPushDevices, listPushDevices, claimPushNotice, releasePushNotice,
  }
}

/* c8 ignore start: needs a live Redis (checked by the smoke run in BUILD_STATUS) */
/** @type {ReturnType<typeof createDb> | undefined} */
let shared
/** @type {unknown} the connection `shared` uses */
let sharedOn
/** @typedef {ReturnType<typeof createDb>} Db the application database's helpers */
/**
 * The application database over the shared Redis connection (scripts/lib/store.mjs): a new one when that was
 * replaced. Kept on the first, accounts stayed away for good after an outage that ended it (iteration 205).
 */
export async function getDb() {
  const { getClient } = await import('./store.mjs')
  const client = await getClient()
  if (!shared || sharedOn !== client) {
    shared = createDb(redisKv(client))
    sharedOn = client
  }
  return shared
}
/* c8 ignore stop */
