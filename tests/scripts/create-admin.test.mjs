// AUTH-08: create-admin creates or promotes; sign-up can never set a role (see auth.test SEC-05).
import { describe, it, expect } from 'vitest'
import { createAdmin } from '../../scripts/create-admin.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { verifyPassword } from '../../server/auth.mjs'

describe('create-admin', () => {
  it('creates an admin with a given or generated password, promotes a user, and is idempotent', async () => {
    const db = createDb(memoryKv())
    const a = await createAdmin(db, 'Root@Example.com', { password: 'a long admin password' })
    expect(a).toMatchObject({ action: 'created', user: { email: 'root@example.com', role: 'admin' } })
    expect(a.password).toBeUndefined()
    expect(await verifyPassword('a long admin password', a.user.passwordHash)).toBe(true)

    const g = await createAdmin(db, 'ops@example.com')
    expect(g.password).toMatch(/^[A-Za-z0-9_-]{20}$/)
    expect(await verifyPassword(g.password, g.user.passwordHash)).toBe(true)

    const u = await db.createUser({ email: 'ann@example.com', passwordHash: 'kept' })
    const p = await createAdmin(db, 'ANN@example.com')
    expect(p).toMatchObject({ action: 'promoted', user: { id: u.id, role: 'admin', passwordHash: 'kept' } })
    expect((await createAdmin(db, 'ann@example.com')).action).toBe('unchanged')
  })
  it('refuses a short password and a bad email', async () => {
    const db = createDb(memoryKv())
    await expect(createAdmin(db, 'x@example.com', { password: 'short' })).rejects.toThrow(/at least 10/)
    await expect(createAdmin(db, 'nope', { password: 'a long admin password' })).rejects.toMatchObject({ code: 'invalid' })
  })
})
