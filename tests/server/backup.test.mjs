// Daily off-site backup of Redis into a private Vercel Blob store (V-12, owner's request
// 2026-12-10: backups on a different system from the database).
import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { runBackup, acceptBackup, BACKUP_PREFIX, BACKUP_KEEP } from '../../server/backup.mjs'
import { parseDump, serializeDump } from '../../scripts/redis-dump.mjs'
import { partial } from '../fixtures.mjs'

/** A Redis with two keys, through the calls dumpRedis makes. */
function redis(data = { 'slate:2026-12-10': '{"slateDate":"2026-12-10"}', 'user:1': '{"id":1}' }) {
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
  const files = new Map(initial.map((p) => [p, { body: serializeDump([]).text, uploadedAt: new Date(0) }]))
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
    get: vi.fn(async (p) => (files.has(p) ? { statusCode: 200, stream: new Blob([files.get(p).body]).stream() } : null)),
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

describe('an emptied database (iteration 216, release audit F2)', () => {
  /** A database with a slate and these accounts. @param {...(string | number)} ids */
  const withAccounts = (...ids) => redis(Object.fromEntries([['slate:2026-12-10', '{}'], ...ids.flatMap((id) => [[`user:${id}`, '{}'], [`user:email:${id}@x.test`, String(id)], [`user:${id}:accas`, '{}']])]))
  /** @param {ReturnType<typeof blobStore>} blob @param {number} day @param {ReturnType<typeof redis>} db @param {number} [keep] */
  const backup = (blob, day, db, keep = 3, log = () => {}) => runBackup({ getClient: async () => partial(db), blob, env, keep, log, now: () => new Date(Date.UTC(2027, 0, day, 2, 15)) })
  const kept = (/** @type {ReturnType<typeof blobStore>} */ blob) => [...blob.files.keys()].filter((p) => p.endsWith('.ndjson')).map((p) => Number(p.slice(20, 22)))

  it('is marked, and the good copies are kept however many empty ones follow', async () => {
    const blob = blobStore()
    for (const day of [1, 2, 3]) expect(await backup(blob, day, withAccounts(1, 2, 3, 4))).toMatchObject({ suspect: false })
    const log = vi.fn()
    expect(await backup(blob, 4, withAccounts(), 3, log)).toMatchObject({ suspect: true, accountsBefore: 4, accountsLeft: 0, deleted: 0 })
    expect(log).toHaveBeenCalledWith('error', 'backup_accounts_missing', expect.objectContaining({ accountsLeft: 0 }))
    // New people signing up do not hide that the old accounts are gone.
    for (const day of [5, 6, 7, 8]) expect(await backup(blob, day, withAccounts(11, 12, 13, 14, 15))).toMatchObject({ suspect: true, deleted: 0 })
    expect(kept(blob)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    // After a restore the accounts are back: the copies count again, the empty ones not towards the number kept.
    expect(await backup(blob, 9, withAccounts(1, 2, 3, 4, 11))).toMatchObject({ suspect: false, deleted: 1 })
    expect(kept(blob)).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
    for (const day of [10, 11]) await backup(blob, day, withAccounts(1, 2, 3, 4, 11))
    expect(kept(blob)).toEqual([9, 10, 11])
    expect([...blob.files.keys()].filter((p) => p.endsWith('.suspect'))).toEqual([]) // marks go with their copy
  })

  it('half of the accounts left is no alarm, fewer is', async () => {
    const blob = blobStore()
    await backup(blob, 1, withAccounts(1, 2, 3, 4))
    expect(await backup(blob, 2, withAccounts(1, 2))).toMatchObject({ suspect: false, accountsLeft: 2 })
    expect(await backup(blob, 3, withAccounts())).toMatchObject({ suspect: true })
  })

  it('the owner can accept a fall that was meant', async () => {
    const blob = blobStore()
    await backup(blob, 1, withAccounts(1, 2, 3))
    await expect(acceptBackup({ blob, env })).rejects.toThrow('not marked')
    await backup(blob, 2, withAccounts(1))
    expect(await acceptBackup({ blob, env })).toEqual({ accepted: `${BACKUP_PREFIX}redis-2027-01-02T02-15-00Z.ndjson` })
    expect(await backup(blob, 3, withAccounts(1))).toMatchObject({ suspect: false, accountsBefore: 1 })
  })

  it('a last good copy that cannot be read fails the run, after saving a marked copy and deleting nothing', async () => {
    const blob = blobStore()
    for (const day of [1, 2, 3]) await backup(blob, day, withAccounts(1))
    blob.get.mockResolvedValueOnce(null)
    await expect(backup(blob, 4, withAccounts(1))).rejects.toThrow(/saved, but not compared/)
    expect(kept(blob)).toEqual([1, 2, 3, 4])
    expect(blob.files.has(`${BACKUP_PREFIX}redis-2027-01-04T02-15-00Z.ndjson.suspect`)).toBe(true)
  })

  it('the copy is saved, marked, when the store cannot be listed (iteration 217)', async () => {
    const blob = blobStore()
    blob.list.mockRejectedValueOnce(new Error('list down'))
    await expect(backup(blob, 1, withAccounts(1))).rejects.toThrow(/saved, but not compared.*list down/)
    expect([...blob.files.keys()].map((p) => p.replace(/^.*ndjson/, ''))).toEqual(['.suspect', '', '.sha256'])
  })

  it('the mark is stored before the copy, so a run cut off in between leaves no unmarked one', async () => {
    const blob = blobStore()
    await backup(blob, 1, withAccounts(1))
    blob.put.mockClear()
    await backup(blob, 2, withAccounts())
    expect(blob.put.mock.calls.map(([p]) => p.replace(/^.*ndjson/, ''))).toEqual(['.suspect', '', '.sha256'])
  })
})
