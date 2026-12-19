// Daily off-site backup of Redis into a private Vercel Blob store (V-12, owner's request
// 2026-12-10: backups on a different system from the database).
import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { runBackup, BACKUP_PREFIX, BACKUP_KEEP } from '../../server/backup.mjs'
import { parseDump } from '../../scripts/redis-dump.mjs'
import { partial } from '../fixtures.mjs'

/** A Redis with two keys, through the calls dumpRedis makes. */
function redis() {
  const data = { 'slate:2026-12-10': '{"slateDate":"2026-12-10"}', 'user:1': '{"id":1}' }
  return {
    async *scanIterator() { yield* Object.keys(data) },
    async type() { return 'string' },
    async get(k) { return data[k] },
    async pTTL() { return -1 },
  }
}

/** An in-memory private Blob store with put/list/del. */
function blobStore(initial = []) {
  /** @type {Map<string, { body: string, uploadedAt?: Date, opts?: Record<string, unknown> }>} */
  const files = new Map(initial.map((p) => [p, { body: 'old', uploadedAt: new Date(0) }]))
  return {
    files,
    put: vi.fn(async (pathname, body, opts) => {
      if (files.has(pathname) && !opts.allowOverwrite) throw new Error('exists')
      files.set(pathname, { body, opts })
      return { pathname }
    }),
    list: vi.fn(async ({ prefix, cursor }) => {
      const all = [...files.keys()].filter((p) => p.startsWith(prefix)).sort()
      const start = cursor ? Number(cursor) : 0
      const page = all.slice(start, start + 3)
      return { blobs: page.map((pathname) => ({ pathname })), hasMore: start + 3 < all.length, cursor: String(start + 3) }
    }),
    del: vi.fn(async (paths) => { for (const p of [].concat(paths)) files.delete(p) }),
  }
}

const env = { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fake' }
const at = new Date('2026-12-10T02:15:00Z')

describe('runBackup', () => {
  it('writes a private dump and its checksum, readable by the restore tool', async () => {
    const blob = blobStore()
    const out = await runBackup({ getClient: async () => partial(redis()), blob, env, now: () => at })
    const name = 'redis-2026-12-10T02-15-00Z.ndjson'
    expect(out).toMatchObject({ status: 'ok', file: `${BACKUP_PREFIX}${name}`, keys: 2, deleted: 0 })
    const dump = blob.files.get(`${BACKUP_PREFIX}${name}`)
    const sum = blob.files.get(`${BACKUP_PREFIX}${name}.sha256`)
    expect(dump.opts).toMatchObject({ access: 'private', addRandomSuffix: false, contentType: 'application/x-ndjson' })
    expect(sum.opts).toMatchObject({ access: 'private', addRandomSuffix: false })
    expect(sum.body).toBe(`${createHash('sha256').update(dump.body).digest('hex')}  ${name}\n`)
    expect(out.sha256).toBe(sum.body.split(' ')[0])
    expect((await parseDump(dump.body)).map((r) => r.k).sort()).toEqual(['slate:2026-12-10', 'user:1'])
  })

  it(`keeps the newest ${BACKUP_KEEP} backups (dump and checksum together) and deletes older ones, across list pages`, async () => {
    const old = []
    for (let d = 1; d <= BACKUP_KEEP + 2; d++) {
      const n = `${BACKUP_PREFIX}redis-2026-11-${String(d).padStart(2, '0')}T02-15-00Z.ndjson`
      old.push(n, `${n}.sha256`)
    }
    const blob = blobStore([...old, 'other/keep-me.txt'])
    const out = await runBackup({ getClient: async () => partial(redis()), blob, env, now: () => at })
    // 32 old + 1 new = 33 backups: the 3 oldest go.
    expect(out.deleted).toBe(3)
    const left = [...blob.files.keys()].filter((p) => p.startsWith(BACKUP_PREFIX) && p.endsWith('.ndjson'))
    expect(left).toHaveLength(BACKUP_KEEP)
    expect(left).not.toContain(`${BACKUP_PREFIX}redis-2026-11-01T02-15-00Z.ndjson`)
    expect(blob.files.has(`${BACKUP_PREFIX}redis-2026-11-01T02-15-00Z.ndjson.sha256`)).toBe(false)
    expect(blob.files.has(`${BACKUP_PREFIX}redis-2026-11-04T02-15-00Z.ndjson`)).toBe(true)
    expect(blob.files.has('other/keep-me.txt')).toBe(true)
  })

  it('fails clearly when no Blob store is connected, before reading Redis', async () => {
    const getClient = vi.fn()
    await expect(runBackup({ getClient, blob: blobStore(), env: {} })).rejects.toThrow('BLOB_READ_WRITE_TOKEN is not set: connect the backup Blob store')
    expect(getClient).not.toHaveBeenCalled()
  })

  it('never overwrites an existing backup of the same second', async () => {
    const name = `${BACKUP_PREFIX}redis-2026-12-10T02-15-00Z.ndjson`
    await expect(runBackup({ getClient: async () => partial(redis()), blob: blobStore([name]), env, now: () => at })).rejects.toThrow('exists')
  })
})
