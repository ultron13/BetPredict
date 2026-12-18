// Rate-limit counts shared through Redis (B-29), for express-rate-limit's `store` option.
// With the default in-memory store each API process counted on its own, so N replicas allowed
// N times every limit, sign-in guesses included. One key per client and limiter
// (`rl:<limiter>:<client>`), expiring with the limiter's window.
//
// If Redis cannot be reached the store falls back to a per-process in-memory count (the old
// behaviour) and logs one warning: requests are still limited, never failed, because of it.
import { MemoryStore } from 'express-rate-limit'

/** One hit: the new count and the milliseconds left in the window, set on the first hit. */
export const HIT_LUA = `
local n = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {n, ttl}`

/** Takes back one hit (a skipped request), never creating a key or going below zero. */
export const DECR_LUA = `
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n > 0 then return redis.call('DECR', KEYS[1]) end
return 0`

/**
 * The Redis commands the store uses (node-redis v4 names).
 * @typedef {{
 *   eval: (script: string, opts: { keys: string[], arguments: string[] }) => Promise<unknown>,
 *   del: (key: string) => Promise<unknown>,
 *   get: (key: string) => Promise<string | null>,
 *   pTTL: (key: string) => Promise<number>,
 * }} RateRedis
 */
/** @typedef {{ totalHits: number, resetTime: Date | undefined }} Hits */

/**
 * @param {{ getClient: () => Promise<RateRedis>, prefix: string, log?: (level: string, msg: string, meta?: object) => void }} opts
 */
export function redisRateStore({ getClient, prefix, log = () => {} }) {
  let windowMs = 60_000
  const fallback = new MemoryStore()
  let warned = false
  // Any Redis error: count in this process instead, and say so once.
  /**
   * @template T
   * @param {(c: RateRedis) => Promise<T>} fn
   * @param {() => T | Promise<T>} fallbackFn
   * @returns {Promise<T>}
   */
  const orFallback = async (fn, fallbackFn) => {
    try {
      return await fn(await getClient())
    } catch (e) {
      if (!warned) {
        warned = true
        log('warn', 'rate_limit_store_fallback', { prefix, error: e instanceof Error ? e.message : String(e) })
      }
      return fallbackFn()
    }
  }
  return {
    prefix,
    localKeys: false,
    /** @param {{ windowMs: number }} options */
    init(options) {
      windowMs = options.windowMs
      fallback.init(/** @type {import('express-rate-limit').Options} */ (/** @type {unknown} */ (options)))
    },
    /** @param {string} key */
    increment: (key) => orFallback(async (c) => {
      const [n, ttl] = /** @type {[unknown, unknown]} */ (await c.eval(HIT_LUA, { keys: [prefix + key], arguments: [String(windowMs)] }))
      return { totalHits: Number(n), resetTime: new Date(Date.now() + Number(ttl)) }
    }, () => fallback.increment(key)),
    /** @param {string} key */
    decrement: (key) => orFallback(async (c) => { await c.eval(DECR_LUA, { keys: [prefix + key], arguments: [] }) }, () => fallback.decrement(key)),
    /** @param {string} key */
    resetKey: (key) => orFallback(async (c) => { await c.del(prefix + key) }, () => fallback.resetKey(key)),
    /** @param {string} key */
    get: (key) => orFallback(/** @returns {Promise<Hits | undefined>} */ async (c) => {
      const [n, ttl] = await Promise.all([c.get(prefix + key), c.pTTL(prefix + key)])
      if (n == null) return undefined
      return { totalHits: Number(n), resetTime: new Date(Date.now() + Math.max(0, Number(ttl))) }
    }, () => fallback.get(key)),
    shutdown: () => fallback.shutdown(),
  }
}
