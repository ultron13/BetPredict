// Iteration 138: accounts nobody uses are deleted after the period in shared/legal.mjs, which is
// not chosen yet. Deleting cannot be undone, so most of this is about who is never deleted.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createDb, memoryKv, SESSION_TTL_SECONDS } from '../../scripts/lib/db.mjs'
import { CRON_TASKS, CRON_TASKS_DEFERRED } from '../../server/cron.mjs'
import { IN_PROCESS_STEPS } from '../../server/refresh.mjs'
import { runUnusedAccounts } from '../../server/unused-accounts.mjs'
import { UNUSED_ACCOUNT_MONTHS, DETAILS, unusedAccountsText } from '../../shared/legal.mjs'

const START = '2026-01-10T10:00:00Z'
/** @type {ReturnType<typeof createDb>} */
let db
/** @type {ReturnType<typeof memoryKv>} */
let kv
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(START))
  kv = memoryKv()
  db = createDb(kv, { log: { warn: () => {} } })
})
afterEach(() => vi.useRealTimers())

const at = (/** @type {string} */ iso) => vi.setSystemTime(new Date(iso))
/** An account that signed in at the current time. @param {string} name @param {string} [role] */
async function account(name, role = 'user') {
  const u = await db.createUser({ email: `${name}@example.com`, passwordHash: 'h', role })
  await db.createSession(u.id)
  return u
}
const emails = async () => (await db.listUsers()).map((u) => u.email.split('@')[0])

describe('deleting unused accounts', () => {
  it('happens once the period and the longest session have passed since the last sign-in, with everything they own', async () => {
    const ann = await account('ann')
    const acca = await db.saveAccumulator(ann.id, { legs: [], name: 'Mine' })
    const conv = await db.createConversation(ann.id)
    at('2027-02-09T09:00:00Z') // 12 months and just under 30 days
    expect(await db.deleteUnusedUsers({ months: 12 })).toMatchObject({ deleted: [] })
    at('2027-02-09T11:00:00Z')
    expect(await db.deleteUnusedUsers({ months: 12 })).toMatchObject({ deleted: [ann.id], kept: 0, left: 0 })
    expect(await db.getUser(ann.id)).toBeNull()
    expect(await kv.get(`acca:${acca.id}`)).toBeNull()
    expect(await kv.get(`conv:${conv.id}`)).toBeNull()
    expect(await kv.zEntries('users:lastused')).toEqual([])
    expect(await db.createUser({ email: 'ann@example.com', passwordHash: 'h' })).toMatchObject({ email: 'ann@example.com' }) // the address is free again
  })
  it('a sign-in starts the period again', async () => {
    const ann = await account('ann')
    await account('bob')
    at('2026-12-01T10:00:00Z')
    await db.createSession(ann.id)
    at('2027-03-01T10:00:00Z')
    await db.deleteUnusedUsers({ months: 12 })
    expect(await emails()).toEqual(['ann'])
  })
  it('never takes an administrator, a blocked account, one on a break or one still signed in', async () => {
    await account('admin', 'admin')
    const blocked = await account('blocked')
    const paused = await account('paused')
    const signedIn = await account('signedin')
    await account('unused')
    await db.updateUser(blocked.id, { disabled: true })
    at('2028-01-10T10:00:00Z')
    await db.updateUser(paused.id, { excludedUntil: '2028-06-01T00:00:00.000Z' })
    await db.createSession(signedIn.id)
    await kv.zAdd('users:lastused', Date.parse(START), signedIn.id) // even if the date were wrong
    expect(await db.deleteUnusedUsers({ months: 12 })).toMatchObject({ kept: 4 })
    expect(await emails()).toEqual(['admin', 'blocked', 'paused', 'signedin'])
  })
  it('an account with no recorded sign-in counts from the first run, not from when it was made', async () => {
    const old = await db.createUser({ email: 'old@example.com', passwordHash: 'h' })
    at('2029-01-10T10:00:00Z')
    expect(await db.deleteUnusedUsers({ months: 12 })).toMatchObject({ started: 1, deleted: [] })
    at('2030-03-10T10:00:00Z')
    expect(await db.deleteUnusedUsers({ months: 12 })).toMatchObject({ started: 0, deleted: [old.id] })
  })
  it('stops at the limit, longest unused first, and says how many are left', async () => {
    for (const n of ['a', 'b', 'c']) { await account(n); vi.advanceTimersByTime(1000) }
    at('2028-01-10T10:00:00Z')
    const out = await db.deleteUnusedUsers({ months: 12, limit: 2 })
    expect(out.deleted).toHaveLength(2)
    expect(out.left).toBe(1)
    expect(await emails()).toEqual(['c'])
  })
  it('without a period it deletes nobody; a period under a year is refused', async () => {
    await account('ann')
    at('2040-01-10T10:00:00Z')
    expect(await db.deleteUnusedUsers({ months: null })).toEqual({ deleted: [], started: 0, kept: 0, left: 0 })
    for (const months of [0, 1, 11, 12.5, -24, NaN]) await expect(db.deleteUnusedUsers({ months })).rejects.toMatchObject({ code: 'invalid' })
    expect(await emails()).toEqual(['ann'])
  })
  it('an account deleted by its owner leaves no date behind', async () => {
    const ann = await account('ann')
    await db.deleteUser(ann.id)
    expect(await kv.zEntries('users:lastused')).toEqual([])
    await kv.zAdd('users:lastused', Date.now(), 'gone') // left by a sign-in that raced a deletion
    await db.deleteUnusedUsers({ months: null })
    expect(await kv.zEntries('users:lastused')).toEqual([])
  })
})

describe('the daily job', () => {
  it('is off until the owner chooses a period, which the legal pages then state', () => {
    expect(UNUSED_ACCOUNT_MONTHS === null || (Number.isInteger(UNUSED_ACCOUNT_MONTHS) && UNUSED_ACCOUNT_MONTHS >= 12)).toBe(true)
    expect(DETAILS.unusedAccounts.value).toBe(unusedAccountsText(UNUSED_ACCOUNT_MONTHS))
    expect(unusedAccountsText(null)).toBeNull()
    expect(unusedAccountsText(24)).toContain('24 months')
  })
  it('every scheduled task has a step behind it; one without would answer ok and do nothing', () => {
    for (const t of [...CRON_TASKS, ...CRON_TASKS_DEFERRED]) expect(IN_PROCESS_STEPS, t).toHaveProperty(t)
  })
  it('logs each deletion by account number, never the address', async () => {
    const ann = await account('ann')
    at('2028-01-10T10:00:00Z')
    const log = vi.fn()
    await runUnusedAccounts({ getDb: async () => db, months: 12, log })
    expect(log).toHaveBeenCalledWith('info', 'account_deleted', { userId: ann.id, reason: 'unused' })
    expect(log).toHaveBeenCalledWith('info', 'unused_accounts_checked', { months: 12, deleted: 1, started: 0, kept: 0, left: 0 })
    expect(JSON.stringify(log.mock.calls)).not.toContain('ann@')
  })
  it('a session is far shorter than the shortest period', () => expect(SESSION_TTL_SECONDS).toBeLessThan(60 * 86400))
})
