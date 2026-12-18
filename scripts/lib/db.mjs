// Persistence layer for user-facing entities (backlog B1). Redis stays the system of
// record (PROMPT.md §3); this module adds typed helpers for users, sessions, saved
// accumulators, assistant conversations, jobs and settings over a small key-value
// interface, so the same code runs on Redis (`redisKv`) and on the in-memory double
// (`memoryKv`) that tests use.
//
// Key schema (version in `schema:version`, raised by scripts/migrate.mjs):
//   user:{id}                 JSON user { id, email (lower-case), passwordHash, role, mfa?, mfaPending?, createdAt, updatedAt }
//   user:email:{email}        user id (unique index, claimed with SET NX)
//   users:index               zset createdAt → user id
//   session:{sha256(token)}   JSON { userId, createdAt, expiresAt }, Redis TTL = session life
//   user:{id}:sessions        zset expiresAt → session hash
//   acca:{id}                 JSON saved accumulator { id, ownerId, name, legs, stake, currency, placedAt, cashOut, results, audit, rev, createdAt, updatedAt }
//   user:{id}:accas           zset updatedAt → accumulator id
//   conv:{id}                 JSON conversation { id, ownerId, messages[], slip, createdAt, updatedAt }
//   user:{id}:convs           zset updatedAt → conversation id
//   job:{id}                  JSON job { id, type, status, meta, error, startedAt, finishedAt, durationMs }
//   jobs:index / jobs:failures zsets startedAt → job id (successes trimmed, failures kept longer)
//   jobs:lastok:<type>        the last job of that type that finished ok (S-10), never trimmed
//   settings                  JSON object of validated settings (defaults fill the gaps)
//   admin_audit:{id}          JSON admin action { id, at, by, action, target, before, after } (B-31-a)
//   admin_audit:index         zset at → audit id (newest AUDIT_KEEP kept)
//
// Session tokens are 32 random bytes; only their SHA-256 is stored, so a copy of the
// database does not hold usable sessions. Corrupt JSON is logged and skipped.
import { normalizeMoney } from '../../shared/money.mjs'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { sanitizeSlip, cleanResults, isValidCashOut } from '../../shared/slip.mjs'

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60
export const MAX_MESSAGES = 100
export const JOB_KEEP = 200
export const FAILURE_KEEP = 500
export const AUDIT_KEEP = 1000
export const ROLES = ['user', 'admin']
export const MAX_SAVED_PER_USER = 200
// B-08: a tracked bet's money and placement edits are kept (newest last, at most this many).
export const AUDITED_FIELDS = ['stake', 'cashOut', 'currency', 'placedAt']
export const MAX_AUDIT = 50
// B-04: what a user edits. A change to any of these moves the revision; grading does not.
const EDITED_FIELDS = ['name', 'legs', 'stake', 'currency', 'placedAt', 'cashOut']
export const ACCA_SOURCES = ['custom', 'betpredict']
export const JOB_STATUSES = ['ok', 'error', 'partial', 'skipped']

/** Validated application settings and their defaults. */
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
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
const invalid = (m) => new DbError('invalid', m)
const notFound = (m) => new DbError('not_found', m)

export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex')
const normEmail = (e) => String(e ?? '').trim().toLowerCase()
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// ---------------------------------------------------------------------------
// Key-value adapters

/**
 * In-memory double with Redis semantics for the commands used: strings with TTL
 * (expiry read from the clock, so fake timers work) and sorted sets.
 */
export function memoryKv() {
  const strings = new Map() // key -> { v, exp }
  const zsets = new Map() // key -> Map(member -> score)
  const live = (k) => {
    const e = strings.get(k)
    if (e && e.exp != null && Date.now() >= e.exp) { strings.delete(k); return null }
    return e ?? null
  }
  const desc = (z) => [...z.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
  const range = (arr, start, stop) => arr.slice(start, stop < 0 ? arr.length + stop + 1 : stop + 1)
  // The write commands batch() can hold (B-02), applied synchronously: no other call can run
  // between them, as with MULTI/EXEC.
  const WRITE = {
    set: (k, v, { ttlSec = undefined } = {}) => { strings.set(k, { v: String(v), exp: ttlSec ? Date.now() + ttlSec * 1000 : null }) },
    del: (k) => { strings.delete(k); zsets.delete(k) },
    zAdd: (k, score, member) => { if (!zsets.has(k)) zsets.set(k, new Map()); zsets.get(k).set(member, score) },
    zRem: (k, member) => { zsets.get(k)?.delete(member) },
  }
  return {
    async batch(ops) {
      for (const [op] of ops) if (!WRITE[op]) throw new Error(`unknown batch op: ${op}`)
      for (const [op, ...args] of ops) WRITE[op](...args)
    },
    // B-20: compare-and-set on a JSON record's write counter `ver`, plus its index entry.
    async setJsonIfVer(k, expectVer, json, index, score, member) {
      const cur = live(k)
      if (!cur) return 'missing'
      if ((JSON.parse(cur.v).ver ?? 0) !== expectVer) return 'stale'
      WRITE.set(k, json)
      WRITE.zAdd(index, score, member)
      return 'ok'
    },
    async get(k) { return live(k)?.v ?? null },
    async mGet(keys) { return keys.map((k) => live(k)?.v ?? null) },
    async set(k, v, { ttlSec = undefined } = {}) { strings.set(k, { v: String(v), exp: ttlSec ? Date.now() + ttlSec * 1000 : null }) },
    async setNX(k, v, { ttlSec = undefined } = {}) {
      if (live(k)) return false
      strings.set(k, { v: String(v), exp: ttlSec ? Date.now() + ttlSec * 1000 : null })
      return true
    },
    async del(k) { const had = live(k) != null || zsets.has(k); strings.delete(k); zsets.delete(k); return had ? 1 : 0 },
    async zAdd(k, score, member) { if (!zsets.has(k)) zsets.set(k, new Map()); zsets.get(k).set(member, score) },
    async zRem(k, member) { return zsets.get(k)?.delete(member) ? 1 : 0 },
    async zRangeRev(k, start, stop) { const z = zsets.get(k); return z ? range(desc(z), start, stop).map(([m]) => m) : [] },
    async zCard(k) { return zsets.get(k)?.size ?? 0 },
    async zIncrBy(k, by, member) {
      if (!zsets.has(k)) zsets.set(k, new Map())
      const z = zsets.get(k)
      z.set(member, (z.get(member) ?? 0) + by)
      return z.get(member)
    },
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

/** Adapter over a node-redis v4 client. */
export function redisKv(c) {
  return {
    async setJsonIfVer(k, expectVer, json, index, score, member) {
      const r = Number(await c.eval(SET_IF_VER_LUA, { keys: [k, index], arguments: [String(expectVer), json, String(score), member] }))
      return r === 1 ? 'ok' : r === 0 ? 'missing' : 'stale'
    },
    get: (k) => c.get(k),
    mGet: (keys) => (keys.length ? c.mGet(keys) : Promise.resolve([])),
    set: (k, v, { ttlSec = undefined } = {}) => c.set(k, v, ttlSec ? { EX: ttlSec } : {}),
    setNX: async (k, v, { ttlSec = undefined } = {}) => (await c.set(k, v, { NX: true, ...(ttlSec ? { EX: ttlSec } : {}) })) === 'OK',
    del: (k) => c.del(k),
    zAdd: (k, score, member) => c.zAdd(k, [{ score, value: member }]),
    zRem: (k, member) => c.zRem(k, member),
    zRangeRev: (k, start, stop) => c.zRange(k, start, stop, { REV: true }),
    zCard: (k) => c.zCard(k),
    zIncrBy: (k, by, member) => c.zIncrBy(k, by, member),
    zEntries: (k) => c.zRangeWithScores(k, 0, -1, { REV: true }).then((rows) => rows.map((r) => ({ member: r.value, score: r.score }))),
    // B-02: several writes as one MULTI/EXEC transaction.
    async batch(ops) {
      const m = c.multi()
      for (const [op, k, ...a] of ops) {
        if (op === 'set') m.set(k, a[0], a[1]?.ttlSec ? { EX: a[1].ttlSec } : {})
        else if (op === 'del') m.del(k)
        else if (op === 'zAdd') m.zAdd(k, [{ score: a[0], value: a[1] }])
        else if (op === 'zRem') m.zRem(k, a[0])
        else throw new Error(`unknown batch op: ${op}`)
      }
      await m.exec()
    },
  }
}

// ---------------------------------------------------------------------------
// Settings validation

function validSetting(def, v) {
  if (v === null && def.nullable) return true
  switch (def.type) {
    case 'boolean': return typeof v === 'boolean'
    case 'string': return typeof v === 'string' && v.length <= def.max
    case 'string[]': return Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length <= 60)
    case 'number': return Number.isFinite(v) && v >= def.min && v <= def.max && (!def.int || Number.isInteger(v))
    /* c8 ignore next */
    default: return false
  }
}
export const defaultSettings = () => Object.fromEntries(Object.entries(SETTINGS).map(([k, d]) => [k, structuredClone(d.default)]))

// ---------------------------------------------------------------------------

/**
 * Typed helpers over a kv adapter. Options: `log` ({ warn }), `jobKeep` (jobs kept in
 * the recent index), `failureKeep` (failed jobs kept in the failure index).
 */
export function createDb(kv, { log = console, jobKeep = JOB_KEEP, failureKeep = FAILURE_KEEP, auditKeep = AUDIT_KEEP } = {}) {
  const now = () => new Date().toISOString()

  async function readJson(key) {
    return parseJson(key, await kv.get(key))
  }
  function parseJson(key, raw) {
    if (raw == null) return null
    try {
      return JSON.parse(raw)
    } catch {
      log.warn(`[db] corrupt JSON in ${key}; skipped`)
      return null
    }
  }
  const writeJson = (key, value, opts) => kv.set(key, JSON.stringify(value), opts)
  // Several writes at once (B-02): one transaction where the kv has batch(); in order otherwise.
  const batch = async (ops) => {
    if (kv.batch) return kv.batch(ops)
    for (const [op, ...a] of ops) await kv[op](...a)
  }
  const setJson = (key, value) => ['set', key, JSON.stringify(value)]

  /** Records listed by an index, newest first; vanished or corrupt ones are skipped. */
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
  async function getUser(id) {
    return id ? readJson(`user:${id}`) : null
  }
  async function getUserByEmail(email) {
    const id = await kv.get(`user:email:${normEmail(email)}`)
    return id ? getUser(id) : null
  }
  async function createUser({ email = undefined, passwordHash = undefined, role = 'user' } = {}) {
    const e = normEmail(email)
    if (!EMAIL.test(e) || e.length > 254) throw invalid('a valid email address is required')
    if (typeof passwordHash !== 'string' || !passwordHash) throw invalid('a password hash is required')
    if (!ROLES.includes(role)) throw invalid(`role must be one of ${ROLES.join(', ')}`)
    const id = randomUUID()
    if (!(await kv.setNX(`user:email:${e}`, id))) throw new DbError('email_taken', 'that email is already registered')
    const t = now()
    const user = { id, email: e, passwordHash, role, createdAt: t, updatedAt: t }
    await writeJson(`user:${id}`, user)
    await kv.zAdd('users:index', Date.parse(t), id)
    return user
  }
  async function updateUser(id, patch = {}) {
    const user = await getUser(id)
    if (!user) return null
    if ('id' in patch && patch.id !== id) throw invalid('a user id cannot change')
    const next = { ...user }
    if (patch.role !== undefined) {
      if (!ROLES.includes(patch.role)) throw invalid(`role must be one of ${ROLES.join(', ')}`)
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
      if (m !== null && !(typeof m === 'object' && typeof m.secret === 'string' && typeof m.enabledAt === 'string' && Number.isInteger(m.lastStep) && Array.isArray(m.recovery) && m.recovery.every((h) => typeof h === 'string'))) throw invalid('mfa must be null or { secret, enabledAt, lastStep, recovery[] }')
      if (m === null) delete next.mfa
      else next.mfa = { secret: m.secret, enabledAt: m.enabledAt, lastStep: m.lastStep, recovery: [...m.recovery] }
    }
    if (patch.mfaPending !== undefined) {
      const m = patch.mfaPending
      if (m !== null && !(typeof m === 'object' && typeof m.secret === 'string' && typeof m.createdAt === 'string')) throw invalid('mfaPending must be null or { secret, createdAt }')
      if (m === null) delete next.mfaPending
      else next.mfaPending = { secret: m.secret, createdAt: m.createdAt }
    }
    // Self-exclusion (shared/self-exclusion.mjs): when the break ends (ISO instant) and when it
    // was last set. Only server/auth.mjs sets it, and never earlier than a running one.
    if (patch.excludedUntil !== undefined) {
      const u = patch.excludedUntil
      if (u !== null && !(typeof u === 'string' && Number.isFinite(Date.parse(u)))) throw invalid('excludedUntil must be null or an ISO date-time')
      if (u === null) { delete next.excludedUntil; delete next.excludedAt } else { next.excludedUntil = new Date(u).toISOString(); next.excludedAt = now() }
    }
    if (patch.passwordHash !== undefined) {
      if (typeof patch.passwordHash !== 'string' || !patch.passwordHash) throw invalid('a password hash is required')
      next.passwordHash = patch.passwordHash
    }
    if (patch.email !== undefined && normEmail(patch.email) !== user.email) {
      const e = normEmail(patch.email)
      if (!EMAIL.test(e)) throw invalid('a valid email address is required')
      if (!(await kv.setNX(`user:email:${e}`, id))) throw new DbError('email_taken', 'that email is already registered')
      await kv.del(`user:email:${user.email}`)
      next.email = e
    }
    next.updatedAt = now()
    await writeJson(`user:${id}`, next)
    // A disabled account is signed out everywhere at once.
    if (next.disabled && !user.disabled) await revokeUserSessions(id)
    return next
  }
  async function listUsers(limit = 500) {
    return (await listBy('users:index', 'user:', limit)).sort((a, b) => a.email.localeCompare(b.email))
  }
  async function deleteUser(id) {
    const user = await getUser(id)
    if (!user) return false
    // Every key gathered first, then one transaction (B-18): a failure part-way left the user
    // half deleted, with the email still claimed.
    const keys = [
      ...(await kv.zRangeRev(`user:${id}:sessions`, 0, -1)).map((h) => `session:${h}`),
      ...(await kv.zRangeRev(`user:${id}:accas`, 0, -1)).map((a) => `acca:${a}`),
      ...(await kv.zRangeRev(`user:${id}:convs`, 0, -1)).map((c) => `conv:${c}`),
      `user:${id}:sessions`, `user:${id}:accas`, `user:${id}:convs`, `user:email:${user.email}`, `user:${id}`,
    ]
    await batch([...keys.map((k) => ['del', k]), ['zRem', 'users:index', id]])
    return true
  }

  // ---- sessions
  async function createSession(userId, { ttlSec = SESSION_TTL_SECONDS } = {}) {
    if (!(await getUser(userId))) throw notFound('no such user')
    const token = randomBytes(32).toString('base64url')
    const h = hashToken(token)
    const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString()
    await writeJson(`session:${h}`, { userId, createdAt: now(), expiresAt }, { ttlSec })
    await kv.zAdd(`user:${userId}:sessions`, Date.parse(expiresAt), h)
    return { token, expiresAt }
  }
  async function getSession(token) {
    if (typeof token !== 'string' || !token) return null
    const s = await readJson(`session:${hashToken(token)}`)
    if (!s || Date.parse(s.expiresAt) <= Date.now()) return null
    return s
  }
  async function revokeSession(token) {
    if (typeof token !== 'string' || !token) return false
    const h = hashToken(token)
    const s = await readJson(`session:${h}`)
    if (s) await kv.zRem(`user:${s.userId}:sessions`, h)
    return (await kv.del(`session:${h}`)) > 0
  }
  async function revokeUserSessions(userId) {
    let n = 0
    for (const h of await kv.zRangeRev(`user:${userId}:sessions`, 0, -1)) n += (await kv.del(`session:${h}`)) > 0 ? 1 : 0
    await kv.del(`user:${userId}:sessions`)
    return n
  }

  // ---- saved accumulators (owner-scoped)
  // Only these fields are stored; anything else a client sends (combined odds, returns,
  // ownerId, …) is dropped, and odds are recomputed from the legs when read.
  const accaFields = (raw) => {
    const clean = sanitizeSlip(raw)
    return {
      name: typeof raw?.name === 'string' ? raw.name.trim().slice(0, 60) : '',
      legs: clean.legs,
      stake: clean.stake,
      currency: clean.currency,
      placedAt: typeof raw?.placedAt === 'string' && Number.isFinite(Date.parse(raw.placedAt)) ? raw.placedAt : null,
      results: cleanResults(raw?.results, clean.legs),
      cashOut: isValidCashOut(raw?.cashOut) ? normalizeMoney(raw.cashOut) : null, // whole cents (B-01)
      source: ACCA_SOURCES.includes(raw?.source) ? raw.source : 'custom',
      clientId: typeof raw?.clientId === 'string' && /^[\w-]{1,40}$/.test(raw.clientId) ? raw.clientId : null,
    }
  }
  async function getAccumulator(ownerId, id) {
    const a = await readJson(`acca:${id}`)
    return a && a.ownerId === ownerId ? a : null
  }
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
  const locks = new Map()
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
  function nextAccumulator(a, patch, rev) {
    const t = now()
    const fields = accaFields({ ...a, ...patch })
    const edited = EDITED_FIELDS.some((f) => JSON.stringify(a[f] ?? null) !== JSON.stringify(fields[f] ?? null))
    // The trail is the server's (B-08): appended from the stored values, never taken from a client.
    const changes = AUDITED_FIELDS.filter((f) => (a[f] ?? null) !== (fields[f] ?? null)).map((f) => ({ at: t, field: f, from: a[f] ?? null, to: fields[f] ?? null }))
    const audit = [...(Array.isArray(a.audit) ? a.audit : []), ...changes].slice(-MAX_AUDIT)
    return { ...a, ...fields, audit, rev: edited ? rev + 1 : rev, id: a.id, ownerId: a.ownerId, createdAt: a.createdAt, updatedAt: t }
  }
  // Under the same lock: a delete landing between an update's read and write would otherwise
  // be undone by that write (the record and its index entry put back).
  const deleteAccumulator = (ownerId, id) => withLock(`acca:${id}`, async () => {
    if (!(await getAccumulator(ownerId, id))) return false
    await batch([['del', `acca:${id}`], ['zRem', `user:${ownerId}:accas`, id]])
    return true
  })
  const listAccumulators = (ownerId, limit = 200) => listBy(`user:${ownerId}:accas`, 'acca:', limit)

  // ---- conversations (owner-scoped)
  const cleanTitle = (t) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, 80) : '')
  async function createConversation(ownerId, { title = '' } = {}) {
    if (!(await getUser(ownerId))) throw notFound('no such user')
    const t = now()
    const c = { id: randomUUID(), ownerId, title: cleanTitle(title), messages: [], slip: null, createdAt: t, updatedAt: t }
    await batch([setJson(`conv:${c.id}`, c), ['zAdd', `user:${ownerId}:convs`, Date.parse(t), c.id]])
    return c
  }
  async function getConversation(ownerId, id) {
    const c = await readJson(`conv:${id}`)
    return c && c.ownerId === ownerId ? c : null
  }
  async function appendMessages(ownerId, id, messages, { slip = undefined } = {}) {
    const c = await getConversation(ownerId, id)
    if (!c) return null
    for (const m of messages) {
      if (!m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string') throw invalid('messages need role user|assistant and text content')
    }
    const added = messages.map((m) => ({ role: m.role, content: m.content.slice(0, 8000), at: now() }))
    const next = { ...c, messages: [...c.messages, ...added].slice(-MAX_MESSAGES), updatedAt: now() }
    if (slip !== undefined) next.slip = slip == null ? null : sanitizeSlip(slip)
    await writeJson(`conv:${id}`, next)
    await kv.zAdd(`user:${ownerId}:convs`, Date.parse(next.updatedAt), id)
    return next
  }
  const listConversations = (ownerId, limit = 50) => listBy(`user:${ownerId}:convs`, 'conv:', limit)
  /** Rename; the order of the list (most recently active first) does not change. */
  async function renameConversation(ownerId, id, title) {
    const c = await getConversation(ownerId, id)
    if (!c) return null
    const clean = cleanTitle(title)
    if (!clean) throw invalid('a title is required')
    const next = { ...c, title: clean }
    await writeJson(`conv:${id}`, next)
    return next
  }
  async function deleteConversation(ownerId, id) {
    if (!(await getConversation(ownerId, id))) return false
    await batch([['del', `conv:${id}`], ['zRem', `user:${ownerId}:convs`, id]])
    return true
  }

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
  async function createJob(type, meta = {}) {
    if (typeof type !== 'string' || !type || type.length > 40) throw invalid('a job type is required')
    const t = now()
    const job = { id: randomUUID(), type, status: 'running', meta, error: null, startedAt: t, finishedAt: null, durationMs: null }
    await writeJson(`job:${job.id}`, job)
    await kv.zAdd('jobs:index', Date.parse(t), job.id)
    await trimJobs()
    return job
  }
  const getJob = (id) => readJson(`job:${id}`)
  async function finishJob(id, { status = undefined, error = null, meta = {} } = {}) {
    if (!JOB_STATUSES.includes(status)) throw invalid(`status must be one of ${JOB_STATUSES.join(', ')}`)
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
  const listJobs = (limit = 50, { failures = false } = {}) => listBy(failures ? 'jobs:failures' : 'jobs:index', 'job:', limit)
  /** The last job of `type` that finished ok, or null (S-10). */
  const lastSuccessfulJob = async (type) => (await readJson(`jobs:lastok:${type}`)) ?? null

  // ---- settings
  async function getSettings() {
    const stored = (await readJson('settings')) || {}
    const out = defaultSettings()
    for (const [k, def] of Object.entries(SETTINGS)) if (k in stored && validSetting(def, stored[k])) out[k] = stored[k]
    return out
  }
  async function getSetting(key) {
    if (!SETTINGS[key]) throw invalid(`unknown setting ${key}`)
    return (await getSettings())[key]
  }
  async function setSetting(key, value) {
    const def = SETTINGS[key]
    if (!def) throw invalid(`unknown setting ${key}`)
    if (!validSetting(def, value)) throw invalid(`${key} must be a ${def.type}`)
    const next = { ...(await getSettings()), [key]: value }
    await writeJson('settings', next)
    return next
  }

  // Assistant tool usage (B6, AI-TOOL-10; shown to admins in ADM-07): one counter per
  // tool for calls and one for calls that returned an error. Atomic increments, no reads.
  async function recordToolUse(name, ok) {
    if (typeof name !== 'string' || !/^[a-z_]{1,40}$/.test(name)) return
    await kv.zIncrBy('usage:tools:calls', 1, name)
    if (!ok) await kv.zIncrBy('usage:tools:errors', 1, name)
  }
  // ---- response cache (B12 statistics): JSON values with a TTL, under cache:
  const cacheGet = (key) => readJson(`cache:${key}`)
  const cacheSet = (key, value, ttlSec) => writeJson(`cache:${key}`, value, { ttlSec })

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
  const listAdminActions = (limit = 50) => listBy('admin_audit:index', 'admin_audit:', limit)

  return {
    schemaVersion,
    getUser, getUserByEmail, createUser, updateUser, listUsers, deleteUser,
    createSession, getSession, revokeSession, revokeUserSessions,
    getAccumulator, saveAccumulator, updateAccumulator, deleteAccumulator, listAccumulators,
    createConversation, getConversation, appendMessages, listConversations, deleteConversation, renameConversation,
    createJob, getJob, finishJob, listJobs, lastSuccessfulJob, cacheGet, cacheSet,
    getSettings, getSetting, setSetting,
    recordToolUse, toolUsage,
    recordAdminAction, listAdminActions,
  }
}

/* c8 ignore start: needs a live Redis (checked by the smoke run in BUILD_STATUS) */
let shared
/** The application database over the shared Redis connection (scripts/lib/store.mjs). */
export async function getDb() {
  if (!shared) {
    const { getClient } = await import('./store.mjs')
    shared = createDb(redisKv(await getClient()))
  }
  return shared
}
/* c8 ignore stop */
