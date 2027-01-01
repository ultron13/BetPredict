// "Download my data" (iteration 121): everything stored about the account, nothing of anyone
// else's, and no secret.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { problemType } from '../../shared/problem.mjs'

const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'

async function setup(opts = {}) {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const logs = []
  const app = createApp({ store, db, log: (level, msg, extra = {}) => logs.push(JSON.stringify({ level, msg, ...extra })), ...opts })
  const join = async (email) => {
    const res = await request(app).post('/api/auth/register').set(H).send({ email, password: PW })
    return { cookie: res.headers['set-cookie'][0].split(';')[0], id: res.body.user.id }
  }
  const get = (cookie, body = /** @type {object} */ ({ password: PW })) => request(app).post('/api/auth/export').set(H).set('Cookie', cookie).send(body)
  return { app, db, logs, join, get }
}

describe('POST /api/auth/export', () => {
  it('returns the account, sign-ins, accumulators, conversations and admin actions about it', async () => {
    const { db, logs, join, get } = await setup()
    const ann = await join('ann@example.com')
    const bob = await join('bob@example.com')
    await db.saveAccumulator(ann.id, { name: 'Ann slip', legs: [], stake: 10 })
    await db.saveAccumulator(bob.id, { name: 'Bob slip', legs: [] })
    const chances = { date: '2026-12-05', sport: 'football', matchId: 'm', home: 'Leeds', away: 'Hull', kickoffUtc: '2026-12-05T15:00:00.000Z', at: '2026-12-05T09:00:00.000Z', p: { home: 50, draw: 30, away: 20 } }
    await db.updateCalls(ann.id, () => [chances])
    await db.updateCalls(bob.id, () => [{ ...chances, home: 'Bob FC' }])
    // More than one read's worth, and more than the 50 the app lists.
    for (let i = 0; i < 55; i++) await db.createConversation(ann.id, { title: `talk ${i}` })
    const [c] = await db.listConversations(ann.id)
    await db.appendMessages(ann.id, c.id, [{ role: 'user', content: 'who plays today?' }])
    await db.createConversation(bob.id, { title: 'Bob talk' })
    await db.recordAdminAction({ by: bob.id, action: 'user.update', target: ann.id, before: { role: 'user' }, after: { role: 'user' } })
    await db.recordAdminAction({ by: bob.id, action: 'settings.update' })
    await db.updateUser(ann.id, { mfa: { secret: 'SEALED-SECRET', enabledAt: '2026-12-20T10:00:00.000Z', lastStep: 1, recovery: ['RECOVERY-HASH'] } })

    const res = await get(ann.cookie)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/application\/json/)
    expect(res.headers['content-disposition']).toBe('attachment; filename="betpredict-my-data.json"')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body.account).toMatchObject({ id: ann.id, email: 'ann@example.com', mfaEnabled: true, twoStepSince: '2026-12-20T10:00:00.000Z', break: null })
    expect(Math.abs(Date.parse(res.body.account.lastUsedAt) - Date.parse(res.body.sessions[0].createdAt))).toBeLessThan(5000)
    expect(res.body.sessions).toEqual([{ createdAt: expect.any(String), expiresAt: expect.any(String) }])
    expect(res.body.accumulators.map((a) => a.name)).toEqual(['Ann slip'])
    expect(res.body.calls).toEqual([chances])
    expect(res.body.conversations).toHaveLength(55)
    expect(new Set(res.body.conversations.map((x) => x.id)).size).toBe(55)
    expect(res.body.conversations.find((x) => x.id === c.id).messages[0]).toMatchObject({ role: 'user', content: 'who plays today?' })
    expect(res.body.adminActions).toEqual([expect.objectContaining({ action: 'user.update', by: 'an administrator' })])
    expect(res.body.leftOut.length).toBeGreaterThan(0)
    expect(res.text).not.toMatch(/scrypt|SEALED-SECRET|RECOVERY-HASH|bob@example|Bob/)
    expect(res.text).not.toContain(bob.id)
    const line = logs.find((l) => l.includes('account_exported'))
    expect(line).toContain(ann.id)
    expect(line).not.toContain('ann@')
  })

  it('needs a sign-in, the CSRF header and the password, and gives nothing without them', async () => {
    const { app, join, get } = await setup()
    const ann = await join('ann@example.com')
    expect((await request(app).post('/api/auth/export').set(H).send({ password: PW })).status).toBe(401)
    expect((await request(app).post('/api/auth/export').set('Cookie', ann.cookie).send({ password: PW })).status).toBe(403)
    for (const body of [{}, { password: 'not the password' }]) {
      const res = await get(ann.cookie, body)
      expect(res.status).toBe(401)
      expect(res.body).toMatchObject({ type: problemType('invalid_credentials'), field: 'password' })
      expect(res.text).not.toContain('ann@example.com')
    }
  })

  it('works during a self-exclusion break, and says when it ends', async () => {
    const { db, join, get } = await setup()
    const ann = await join('ann@example.com')
    const until = new Date(Date.now() + 86_400_000).toISOString()
    await db.updateUser(ann.id, { excludedUntil: until })
    const res = await get(ann.cookie)
    expect(res.status).toBe(200)
    expect(res.body.account.break).toMatchObject({ until })
    expect(res.body).toMatchObject({ accumulators: [], conversations: [], adminActions: [] })
  })

  it('a failure part-way cuts the answer off, so part of the data never looks complete', async () => {
    const { db, logs, join, get } = await setup()
    const ann = await join('ann@example.com')
    await db.createConversation(ann.id, { title: 'one' })
    db.eachConversation = /** @type {typeof db.eachConversation} */ (/** @type {unknown} */ (async function* () { yield { id: 'one' }; throw new Error('redis went away') }))
    await expect(get(ann.cookie).then((r) => r.body)).rejects.toThrow()
    expect(logs.some((l) => l.includes('account_export_failed'))).toBe(true)
  })
})
