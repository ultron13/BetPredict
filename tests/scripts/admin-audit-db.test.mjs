// B-31-a: the admin audit trail in the data layer.
import { describe, it, expect } from 'vitest'
import { createDb, memoryKv, AUDIT_KEEP, DbError } from '../../scripts/lib/db.mjs'

const make = (opts = {}) => {
  const kv = memoryKv()
  return { kv, db: createDb(kv, { log: { warn: () => {} }, ...opts }) }
}

describe('B-31-a recordAdminAction / listAdminActions', () => {
  it('stores an entry with an id and time, and lists newest first', async () => {
    const { db } = make()
    const a = await db.recordAdminAction({ by: 'u1', action: 'user.update', target: 'u2', before: { role: 'user' }, after: { role: 'admin' } })
    expect(a).toMatchObject({ by: 'u1', action: 'user.update', target: 'u2', before: { role: 'user' }, after: { role: 'admin' } })
    expect(typeof a.id).toBe('string')
    expect(Number.isFinite(Date.parse(a.at))).toBe(true)
    await new Promise((r) => setTimeout(r, 5))
    const b = await db.recordAdminAction({ by: 'u1', action: 'refresh.start' })
    expect(b).toMatchObject({ target: null, before: null, after: null })
    expect((await db.listAdminActions()).map((e) => e.id)).toEqual([b.id, a.id])
    expect((await db.listAdminActions(1)).map((e) => e.id)).toEqual([b.id])
  })

  it('keeps the newest entries only (default 1000)', async () => {
    expect(AUDIT_KEEP).toBe(1000)
    const { db, kv } = make({ auditKeep: 3 })
    const ids = []
    for (let i = 0; i < 5; i++) {
      ids.push((await db.recordAdminAction({ by: 'u1', action: 'source.update', target: `s${i}` })).id)
      await new Promise((r) => setTimeout(r, 2))
    }
    expect((await db.listAdminActions(10)).map((e) => e.id)).toEqual(ids.slice(2).reverse())
    expect(await kv.get(`admin_audit:${ids[0]}`)).toBeNull()
    expect(await kv.zCard('admin_audit:index')).toBe(3)
  })

  it('refuses an entry without an admin or an action', async () => {
    const { db } = make()
    await expect(db.recordAdminAction({ action: 'user.update' })).rejects.toBeInstanceOf(DbError)
    await expect(db.recordAdminAction({ by: 'u1' })).rejects.toBeInstanceOf(DbError)
    await expect(db.recordAdminAction({ by: 'u1', action: 'x'.repeat(41) })).rejects.toBeInstanceOf(DbError)
  })

  it('writes the entry and its index entry in one batch', async () => {
    const kv = memoryKv()
    const calls = []
    const spy = { ...kv, batch: async (ops) => { calls.push(ops.map((o) => [o[0], o[1].split(':')[0]])); return kv.batch(ops) } }
    const db = createDb(spy, { log: { warn: () => {} } })
    await db.recordAdminAction({ by: 'u1', action: 'refresh.start' })
    expect(calls[0]).toEqual([['set', 'admin_audit'], ['zAdd', 'admin_audit']])
  })
})
