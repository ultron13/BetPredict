// Create an administrator, or promote an existing user (backlog B2, AUTH-08).
//
//   npm run create-admin -- <email>
//
// Sign-up can never create an admin; this script is the only way. For a new account the
// password comes from ADMIN_PASSWORD (at least 10 characters) or, if unset, a random one
// that is printed once. An existing account keeps its password and becomes an admin.
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { hashPassword, MIN_PASSWORD } from '../server/auth.mjs'

/**
 * Returns { action: 'created' | 'promoted' | 'unchanged', user, password? } (`password`
 * only when one was generated). Throws on an invalid email or a short ADMIN_PASSWORD.
 * @param {Pick<import('./lib/db.mjs').Db, 'getUserByEmail' | 'updateUser' | 'createUser'>} db
 * @param {string} email @param {{ password?: string }} [opts]
 * @returns {Promise<{ action: 'created' | 'promoted' | 'unchanged', user: import('./lib/db.mjs').DbUser | null, password?: string }>}
 */
export async function createAdmin(db, email, { password = undefined } = {}) {
  const existing = await db.getUserByEmail(email)
  if (existing) {
    if (existing.role === 'admin') return { action: 'unchanged', user: existing }
    return { action: 'promoted', user: await db.updateUser(existing.id, { role: 'admin' }) }
  }
  if (password != null && String(password).length < MIN_PASSWORD) throw new Error(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD} characters`)
  const generated = password == null ? randomBytes(15).toString('base64url') : null
  const user = await db.createUser({ email, passwordHash: await hashPassword(password ?? generated), role: 'admin' })
  return { action: 'created', user, ...(generated ? { password: generated } : {}) }
}

/* c8 ignore start */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const email = process.argv[2]
  if (!email) {
    console.error('usage: npm run create-admin -- <email>')
    process.exit(2)
  }
  const { getDb } = await import('./lib/db.mjs')
  const { close } = await import('./lib/store.mjs')
  try {
    const r = await createAdmin(await getDb(), email, { password: process.env.ADMIN_PASSWORD || undefined })
    console.log(`[create-admin] ${r.action}: ${r.user?.email ?? email} (role ${r.user?.role ?? 'unknown'})`)
    if (r.password) console.log(`[create-admin] generated password (shown once, store it safely): ${r.password}`)
  } catch (e) {
    console.error(`[create-admin] ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  } finally {
    await close()
  }
}
/* c8 ignore stop */
