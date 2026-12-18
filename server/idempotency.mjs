/**
 * Idempotency keys for state-changing API requests (ENTERPRISE_PROGRESS.md, Phase 2), after the
 * IETF draft "The Idempotency-Key HTTP Header Field".
 *
 * A POST that creates something (a saved accumulator, a copy, an admin refresh) is not safe to
 * send twice: if the response is lost on a flaky connection the client cannot tell whether it
 * happened, and a retry would create a duplicate. With `Idempotency-Key: <unique key>` the
 * server remembers the outcome of the first request for 24 hours:
 *
 *   - the same key and the same body again → the stored response is replayed, with
 *     `Idempotent-Replayed: true`, and the handler does not run a second time;
 *   - the same key with a different body → 422 `idempotency_key_reused`;
 *   - the same key while the first request is still running → 409 `idempotency_in_progress`
 *     with `Retry-After: 1`;
 *   - a 5xx outcome is not remembered, so the request can be retried with the same key.
 *
 * The header is optional (no key, no change) and applies to POST and PATCH; PUT and DELETE are
 * idempotent by definition. Keys are scoped to the user (or, signed out, the client address),
 * the method and the path, so one client's key never replays another's response. Records live
 * in Redis (shared by every instance); if Redis cannot be reached, in this process's memory.
 */
import { createHash } from 'node:crypto'

export const HEADER = 'Idempotency-Key'
export const REPLAYED_HEADER = 'Idempotent-Replayed'
export const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/
export const DONE_TTL_MS = 24 * 60 * 60_000
export const PENDING_TTL_MS = 60_000
const METHODS = new Set(['POST', 'PATCH'])

/**
 * @typedef {{ state: 'pending', fp: string } | { state: 'done', fp: string, status: number, body: unknown }} IdemRecord
 * @typedef {{
 *   get: (key: string) => Promise<IdemRecord | null>,
 *   begin: (key: string, record: IdemRecord, ttlMs: number) => Promise<boolean>,
 *   complete: (key: string, record: IdemRecord, ttlMs: number) => Promise<void>,
 *   abandon: (key: string) => Promise<void>,
 * }} IdemStore
 */

/**
 * In-process store: a Map with expiry and a size cap (oldest entries go first).
 * @param {{ max?: number, now?: () => number }} [options]
 * @returns {IdemStore}
 */
export function memoryIdempotencyStore({ max = 10_000, now = Date.now } = {}) {
  /** @type {Map<string, { record: IdemRecord, until: number }>} */
  const map = new Map()
  /** @param {string} key */
  const live = (key) => {
    const e = map.get(key)
    if (e && e.until <= now()) { map.delete(key); return null }
    return e ?? null
  }
  /** @param {string} key @param {IdemRecord} record @param {number} ttlMs */
  const put = (key, record, ttlMs) => {
    map.delete(key)
    map.set(key, { record, until: now() + ttlMs })
    while (map.size > max) map.delete(/** @type {string} */ (map.keys().next().value))
  }
  return {
    get: async (key) => live(key)?.record ?? null,
    begin: async (key, record, ttlMs) => { if (live(key)) return false; put(key, record, ttlMs); return true },
    complete: async (key, record, ttlMs) => { put(key, record, ttlMs) },
    abandon: async (key) => { map.delete(key) },
  }
}

/**
 * Redis store (`idem:<hash>` keys, expiring on their own), falling back to memory with one
 * warning when Redis is unreachable: requests still work, only without cross-instance memory.
 * @typedef {{
 *   get: (key: string) => Promise<string | null>,
 *   set: (key: string, value: string, opts: { NX?: boolean, PX: number }) => Promise<string | null>,
 *   del: (key: string) => Promise<unknown>,
 * }} RedisLike the commands used, as node-redis v4 names them
 * @param {{ getClient: () => Promise<RedisLike>, log?: import('../shared/logger.mjs').LogFn, prefix?: string }} options
 * @returns {IdemStore}
 */
export function redisIdempotencyStore({ getClient, log = () => {}, prefix = 'idem:' }) {
  const fallback = memoryIdempotencyStore()
  let warned = false
  /**
   * @template T
   * @param {(c: RedisLike) => Promise<T>} fn @param {() => Promise<T>} orElse
   */
  const tryRedis = async (fn, orElse) => {
    try {
      return await fn(await getClient())
    } catch (e) {
      if (!warned) { warned = true; log('warn', 'idempotency_store_fallback', { error: e instanceof Error ? e.message : String(e) }) }
      return orElse()
    }
  }
  return {
    get: (key) => tryRedis(async (c) => { const raw = await c.get(prefix + key); return raw ? JSON.parse(raw) : null }, () => fallback.get(key)),
    begin: (key, record, ttlMs) => tryRedis(async (c) => (await c.set(prefix + key, JSON.stringify(record), { NX: true, PX: ttlMs })) === 'OK', () => fallback.begin(key, record, ttlMs)),
    complete: (key, record, ttlMs) => tryRedis(async (c) => { await c.set(prefix + key, JSON.stringify(record), { PX: ttlMs }) }, () => fallback.complete(key, record, ttlMs)),
    abandon: (key) => tryRedis(async (c) => { await c.del(prefix + key) }, () => fallback.abandon(key)),
  }
}

/**
 * The parts of Express's request and response this middleware uses (the project has no Express
 * type declarations; these keep the module strictly typed without them).
 * @typedef {{ method: string, baseUrl: string, path: string, ip?: string, body?: unknown, id?: string, user?: { id: string } | null, get: (name: string) => string | undefined }} Req
 * @typedef {{
 *   statusCode: number, writableFinished: boolean,
 *   status: (code: number) => Res, set: (name: string, value: string) => Res,
 *   json: (body: unknown) => Res, end: () => unknown, on: (event: string, fn: () => void) => unknown,
 * }} Res
 * @typedef {(req: Req, res: Res, next: () => void) => unknown} Middleware
 */

const sha256 = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex')

/**
 * The middleware. Mount it after the body parser (the request body is part of the fingerprint)
 * and after the user is known (it is part of the scope).
 * @param {{ store: IdemStore, log?: import('../shared/logger.mjs').LogFn }} options
 * @returns {Middleware}
 */
export function idempotency({ store, log = () => {} }) {
  return async (req, res, next) => {
    const key = req.get(HEADER)
    if (key === undefined || !METHODS.has(req.method)) return next()
    if (!KEY_RE.test(key)) {
      return res.status(400).json({ error: 'invalid_idempotency_key', message: 'Idempotency-Key must be 8 to 128 letters, digits, ".", "_", ":" or "-".' })
    }
    const scope = req.user ? `u:${req.user.id}` : `ip:${req.ip}`
    const id = sha256(`${scope}\n${req.method}\n${req.baseUrl}${req.path}\n${key}`)
    const fp = sha256(JSON.stringify(req.body ?? null))
    try {
      /** @param {IdemRecord | null} rec */
      const answer = (rec) => {
        if (!rec) return false
        if (rec.fp !== fp) {
          res.status(422).json({ error: 'idempotency_key_reused', message: 'This Idempotency-Key was already used with a different request body.' })
        } else if (rec.state === 'pending') {
          res.set('Retry-After', '1').status(409).json({ error: 'idempotency_in_progress', message: 'A request with this Idempotency-Key is still being processed.' })
        } else {
          res.set(REPLAYED_HEADER, 'true').status(rec.status)
          if (rec.body === undefined) res.end()
          else res.json(rec.body)
        }
        return true
      }
      if (answer(await store.get(id))) return
      if (!(await store.begin(id, { state: 'pending', fp }, PENDING_TTL_MS))) {
        if (answer(await store.get(id))) return // another request took the key first
      }
    } catch (e) {
      // The store failed outright (not even the in-memory fallback answered): serve the
      // request without idempotency rather than fail it.
      log('warn', 'idempotency_unavailable', { error: e instanceof Error ? e.message : String(e), requestId: req.id })
      return next()
    }
    /** @type {unknown} */
    let body
    const json = res.json.bind(res)
    res.json = (/** @type {unknown} */ b) => { body = b; return json(b) }
    let settled = false
    res.on('close', () => {
      // The client went away before an answer was sent: free the key for its retry.
      if (!settled && !res.writableFinished) { settled = true; store.abandon(id).catch(() => {}) }
    })
    res.on('finish', () => {
      if (settled) return
      settled = true
      const done = res.statusCode >= 500
        ? store.abandon(id)
        : store.complete(id, { state: 'done', fp, status: res.statusCode, body }, DONE_TTL_MS)
      done.catch((e) => log('warn', 'idempotency_not_recorded', { error: e instanceof Error ? e.message : String(e) }))
    })
    next()
  }
}

/** A pass-through, for routers built without idempotency (tests, tools). */
/** @type {Middleware} */
export const noIdempotency = (_req, _res, next) => next()
