// Iteration 202, on a real Redis: back up, start breaks, restore, set the breaks again. Runs only with REDIS_TEST_URL.
// Its accounts have their own addresses and are removed afterwards, so it can run beside the other files.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient } from 'redis'
import { applyBreaks, breaksInLog } from '../../scripts/lib/breaks.mjs'
import { breaksInRedis, dumpRedis, restoreRedis } from '../../scripts/redis-dump.mjs'
import { createDb, exclusionKey, redisKv } from '../../scripts/lib/db.mjs'

const URL = process.env.REDIS_TEST_URL
const days = (/** @type {number} */ n) => new Date(Date.now() + n * 864e5).toISOString()
const mail = (/** @type {string} */ name) => `breaks-${process.pid}-${name}@example.test`
const NAMES = ['stays', 'longer', 'deleted', 'later']

describe.skipIf(!URL)('breaks across a restore, over real Redis', () => {
  /** @type {import('../../scripts/lib/store.mjs').RedisClient} */
  let c
  /** @type {ReturnType<typeof createDb>} */
  let db
  const clean = async () => {
    for (const n of NAMES) {
      const u = await db.getUserByEmail(mail(n))
      if (u) await db.deleteUser(u.id)
      await c.del(exclusionKey(mail(n)))
    }
  }
  beforeAll(async () => {
    c = /** @type {typeof c} */ (/** @type {unknown} */ (await createClient({ url: URL }).connect()))
    if (!(Number(new globalThis.URL(String(URL)).pathname.slice(1)) >= 1)) throw new Error('REDIS_TEST_URL must select a database other than 0')
    db = createDb(redisKv(c))
    await clean()
  })
  afterAll(async () => { await clean(); await c.quit() })

  it('the restore alone ends them; keep-breaks sets each one again, never shorter', async () => {
    const make = (/** @type {string} */ n) => db.createUser({ email: mail(n), passwordHash: 'x' })
    const [stays, longer, deleted] = [await make('stays'), await make('longer'), await make('deleted')]
    await db.updateUser(longer.id, { excludedUntil: days(60) })
    const ids = [stays.id, longer.id, deleted.id]
    const backup = []
    for (const id of ids) backup.push(...await dumpRedis(c, { match: `user:${id}*` }))
    for (const n of NAMES.slice(0, 3)) backup.push(...await dumpRedis(c, { match: `user:email:${mail(n)}` }))

    // After the backup: a break, an account deleted during one, and a new account on one.
    await db.updateUser(stays.id, { excludedUntil: days(30) })
    await db.updateUser(deleted.id, { excludedUntil: days(20) })
    await db.deleteUser(deleted.id)
    const later = await make('later')
    await db.updateUser(later.id, { excludedUntil: days(10) })
    const found = await breaksInRedis(/** @type {import('../../scripts/redis-dump.mjs').DumpClient} */ (/** @type {unknown} */ (c)))
    const before = new Map([...found.accounts].filter(([id]) => [...ids, later.id].includes(id)))
    const mine = { accounts: before, addresses: new Map([...found.addresses].filter(([k]) => k === exclusionKey(mail('deleted')))) }

    // The database is lost and the backup restored.
    await clean()
    await restoreRedis(/** @type {import('../../scripts/redis-dump.mjs').DumpClient} */ (/** @type {unknown} */ (c)), backup, { replace: true })
    for (const id of [stays.id, deleted.id]) {
      await c.zAdd('users:index', [{ score: Date.now(), value: id }])
      expect((await db.getUser(id))?.excludedUntil).toBeUndefined() // the fault
    }

    // From the log alone: the accounts that are there. The one opened later cannot be found.
    const event = (/** @type {string} */ userId, /** @type {number} */ n) => JSON.stringify({ msg: 'self_exclusion_set', userId, until: days(n) })
    expect(await applyBreaks(c, breaksInLog([event(stays.id, 5), event(longer.id, 1), event(later.id, 10)].join('\n')))).toEqual({ accounts: 2, addresses: 0, missing: 1 })
    expect((await db.getUser(longer.id))?.excludedUntil?.slice(0, 10)).toBe(days(60).slice(0, 10))

    // From the old database: all of them, twice without harm.
    for (let i = 0; i < 2; i++) expect(await applyBreaks(c, mine)).toEqual({ accounts: 3, addresses: 2, missing: 0 })
    const end = async (/** @type {string} */ id) => (await db.getUser(id))?.excludedUntil?.slice(0, 10)
    expect([await end(stays.id), await end(longer.id), await end(deleted.id)]).toEqual([30, 60, 20].map((n) => days(n).slice(0, 10)))
    await expect(make('later')).rejects.toThrow('self-exclusion break')
    expect(await c.pTTL(exclusionKey(mail('later')))).toBeGreaterThan(9 * 864e5)
  })
})
