// Daily off-site backup of Redis (V-12). The owner asked (2026-12-10) for backups on a
// different system from the database: the data lives in Upstash (iad1), the copies go to a
// private Vercel Blob store (betpredict-backups, cdg1). Called by the `backup-daily` schedule
// through POST /api/cron/backup. Restore: docs/VERCEL_DATABASE.md.
import { dumpRedis, serializeDump } from '../scripts/redis-dump.mjs'

export const BACKUP_PREFIX = 'redis/'
export const BACKUP_KEEP = 30

/**
 * The part of @vercel/blob the backup uses (method signatures, so the real module and test fakes fit).
 * @typedef {{ access: 'private', addRandomSuffix: boolean, allowOverwrite: boolean, contentType: string }} PutOpts
 * @typedef {{
 *   put(pathname: string, body: string, opts: PutOpts): Promise<unknown>,
 *   list(o: { prefix: string, cursor?: string, limit: number }): Promise<{ blobs: Array<{ pathname: string }>, hasMore: boolean, cursor?: string }>,
 *   del(paths: string[]): Promise<unknown>
 * }} BlobStore
 */

/**
 * Dump every key, upload the dump and its .sha256 (private, never overwritten), then delete
 * all but the newest `keep` backups. Throws on any failure, so the cron run reports an error.
 * @param {{
 *   getClient: () => Promise<import('../scripts/redis-dump.mjs').DumpClient>, blob?: BlobStore | null,
 *   env?: Record<string, string | undefined>, now?: () => Date, keep?: number,
 *   log?: (level: string, msg: string, fields?: Record<string, unknown>) => void
 * }} opts
 */
export async function runBackup({ getClient, blob = null, env = process.env, now = () => new Date(), keep = BACKUP_KEEP, log = () => {} }) {
  // @vercel/blob reads this variable; the Blob store's connection sets it.
  if (!env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not set: connect the backup Blob store')
  /** @type {BlobStore} */
  const store = blob ?? (await import('@vercel/blob'))
  const records = await dumpRedis(await getClient())
  const { name, text, sha256, checksumLine } = serializeDump(records, { now: now() })
  const opts = { access: /** @type {const} */ ('private'), addRandomSuffix: false, allowOverwrite: false }
  await store.put(`${BACKUP_PREFIX}${name}`, text, { ...opts, contentType: 'application/x-ndjson' })
  await store.put(`${BACKUP_PREFIX}${name}.sha256`, checksumLine, { ...opts, contentType: 'text/plain' })

  // Retention: names sort by time, so the newest `keep` dumps are the last ones.
  /** @type {string[]} */
  const paths = []
  /** @type {string | undefined} */
  let cursor
  do {
    const page = await store.list({ prefix: BACKUP_PREFIX, cursor, limit: 1000 })
    paths.push(...page.blobs.map((b) => b.pathname))
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  const dumps = paths.filter((p) => p.endsWith('.ndjson')).sort()
  const old = dumps.slice(0, Math.max(0, dumps.length - keep))
  if (old.length) await store.del(old.flatMap((p) => [p, `${p}.sha256`]))

  const out = { status: 'ok', file: `${BACKUP_PREFIX}${name}`, keys: records.length, bytes: Buffer.byteLength(text), sha256, deleted: old.length }
  log('info', 'backup_written', out)
  return out
}
