// Iteration 202: a restored backup must not open accounts whose break began after it was made.
import { describe, it, expect } from 'vitest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { breaksInLog, breaksInRecords } from '../../scripts/lib/breaks.mjs'
import { breaksInFile, writeDump } from '../../scripts/redis-dump.mjs'
import { exclusionKey } from '../../scripts/lib/db.mjs'

const NOW = Date.parse('2027-01-01T12:00:00Z')
const at = (/** @type {number} */ days) => new Date(NOW + days * 864e5).toISOString()
const [A, B, C] = ['a', 'b', 'c'].map((x) => `${x.repeat(8)}-0000-4000-8000-000000000000`)
const event = (/** @type {string} */ userId, /** @type {string} */ until) => JSON.stringify({ level: 'info', msg: 'self_exclusion_set', time: at(0), userId, period: '7d', until })
const user = (/** @type {string} */ id, /** @type {Record<string, unknown>} */ u) => ({ k: `user:${id}`, t: 'string', ttl: -1, v: JSON.stringify({ id, ...u }) })

describe('breaks in a log', () => {
  it('keeps the longest break of each account, and leaves out those that are over', () => {
    const log = ['starting', event(A, at(7)), event(A, at(30)), event(A, at(7)), event(B, at(-1)), `api-1  | ${event(C, at(1))}`].join('\n')
    expect(Object.fromEntries(breaksInLog(log, NOW).accounts)).toEqual({ [A]: { until: at(30) }, [C]: { until: at(1) } })
  })

  it('reads the records `vercel logs --json` prints', () => {
    const line = JSON.stringify({ id: 'x', source: 'lambda', message: `${event(A, at(7))}\n${event(B, at(1))}\n` })
    expect([...breaksInLog(line, NOW).accounts.keys()]).toEqual([A, B])
  })

  it('takes nothing from text a visitor sent, a damaged line or an impossible date', () => {
    const log = [
      // The server's own record of a browser's error report, whose text the browser wrote (iteration 204).
      JSON.stringify({ level: 'error', msg: 'client_error', kind: 'error', message: event(A, at(7)) }),
      JSON.stringify({ level: 'info', msg: 'request', path: `/x?${event(A, at(7))}` }),
      JSON.stringify({ message: JSON.stringify({ level: 'warn', msg: 'client_error', message: event(A, at(7)) }) }),
      `self_exclusion_set ${A} ${at(7)}`, event(A, at(7)).slice(0, -5), event(A, at(4000)), event(A, 'soon'), event('ann', at(7)),
    ].join('\n')
    expect(breaksInLog(log, NOW).accounts.size).toBe(0)
  })
})

describe('breaks in a database', () => {
  const records = [
    user(A, { email: 'Ann@example.com ', excludedUntil: at(30) }), user(B, { email: 'b@example.com', excludedUntil: at(-1) }), user(C, { email: 'c@example.com' }),
    { k: `user:${A}:sessions`, t: 'zset', ttl: -1, v: /** @type {Array<[string, number]>} */ ([['x', 1]]) },
    { k: 'user:email:ann@example.com', t: 'string', ttl: -1, v: A },
    { k: exclusionKey('gone@example.com'), t: 'string', ttl: 1000, v: at(3) },
  ]

  it('finds running breaks on accounts, and those kept for an address', () => {
    const found = breaksInRecords(records, NOW)
    expect(Object.fromEntries(found.accounts)).toEqual({ [A]: { until: at(30), emailKey: exclusionKey('ann@example.com') } })
    expect(Object.fromEntries(found.addresses)).toEqual({ [exclusionKey('gone@example.com')]: at(3) })
  })

  it('tells a dump file from a log', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'breaks-'))
    const far = new Date(Date.now() + 5 * 864e5).toISOString()
    const { file } = await writeDump(dir, [user(A, { email: 'a@example.com', excludedUntil: far })])
    expect([...(await breaksInFile(file)).accounts.keys()]).toEqual([A])
    await writeFile(join(dir, 'api.log'), `${event(B, far)}\n`)
    expect([...(await breaksInFile(join(dir, 'api.log'))).accounts.keys()]).toEqual([B])
  })
})
