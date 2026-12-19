// Numbered, idempotent schema migrations for the Redis key schema (backlog B1).
//
//   npm run migrate
//
// `schema:version` holds the last applied migration. Each migration runs once, in
// order, and the version is written after it succeeds, so a failure stops the run and
// keeps the version of the last good migration. Each `up` must itself be safe to
// re-run (it may be retried after a crash between its writes and the version bump).
import { fileURLToPath } from 'node:url'
import { defaultSettings } from './lib/db.mjs'

/** The key-value calls a migration needs (a Redis client has them). @typedef {{ get: (key: string) => Promise<string | null>, set: (key: string, value: string) => Promise<unknown> }} Kv */
/** @typedef {{ version: number, name: string, up: (kv: Kv) => Promise<void> }} Migration */

/** @type {Migration[]} */
export const MIGRATIONS = [
  {
    version: 1,
    name: 'baseline: store default settings',
    async up(kv) {
      if ((await kv.get('settings')) == null) await kv.set('settings', JSON.stringify(defaultSettings()))
    },
  },
]

/** @param {Kv} kv @param {{ migrations?: Migration[], log?: Pick<Console, 'info'> }} [opts] */
export async function migrate(kv, { migrations = MIGRATIONS, log = console } = {}) {
  const v = Number(await kv.get('schema:version'))
  const from = Number.isInteger(v) && v > 0 ? v : 0
  /** @type {number[]} */
  const applied = []
  let to = from
  for (const m of migrations) {
    if (m.version <= to) continue
    log.info(`[migrate] ${m.version}: ${m.name}`)
    await m.up(kv)
    await kv.set('schema:version', String(m.version))
    to = m.version
    applied.push(m.version)
  }
  return { from, to, applied }
}

/* c8 ignore start */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { getClient, close } = await import('./lib/store.mjs')
  const { redisKv } = await import('./lib/db.mjs')
  try {
    const r = await migrate(redisKv(await getClient()))
    console.log(`[migrate] schema ${r.from} → ${r.to}${r.applied.length ? ` (applied ${r.applied.join(', ')})` : ' (up to date)'}`)
  } finally {
    await close()
  }
}
/* c8 ignore stop */
