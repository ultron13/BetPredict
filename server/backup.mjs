// Daily off-site backup of Redis (V-12). The owner asked (2026-12-10) for backups on a
// different system from the database: the data lives in Upstash (iad1), the copies go to a
// private Vercel Blob store (betpredict-backups, cdg1). Called by the `backup-daily` schedule
// through POST /api/cron/backup. Restore: docs/VERCEL_DATABASE.md.
import { dumpRedis, parseDump, serializeDump } from '../scripts/redis-dump.mjs'

export const BACKUP_PREFIX = 'redis/'
export const BACKUP_KEEP = 30

// Iteration 216 (release audit 2027-01-02, F2): a database that restarts empty fills itself with matches again and looks
// normal, and 30 daily copies of it used to push out the last copy with people's accounts in it. So each copy is compared
// with the last good one before it. The mark is a file name beside the copy, because anything kept in the database is
// lost with it. Ids are compared, not numbers: new sign-ups must not hide that the old accounts are gone.
/** Beside a copy that lacks most accounts of the last good one, or could not be compared with it. */
export const SUSPECT = '.suspect'
/** Beside a suspect copy the owner says is right (`npm run redis:backup-accept`). */
export const ACCEPTED = '.accepted'

/** The dumps among the stored paths, oldest first, and those of them known to be good. @param {string[]} paths */
export function dumpsIn(paths) {
  const all = new Set(paths)
  const dumps = paths.filter((p) => p.endsWith('.ndjson')).sort()
  return { dumps, good: dumps.filter((p) => !all.has(`${p}${SUSPECT}`) || all.has(`${p}${ACCEPTED}`)) }
}

/** The account ids in a dump. @param {import('../scripts/redis-dump.mjs').DumpRecord[]} records */
const accountsIn = (records) => new Set(records.flatMap(({ k }) => /^user:([^:]+)$/.exec(k)?.[1] ?? []))

/** Every path in the backup store. @param {Pick<BlobStore, 'list'>} store */
export async function listBackups(store) {
  /** @type {string[]} */
  const paths = []
  /** @type {string | undefined} */
  let cursor
  do {
    const page = await store.list({ prefix: BACKUP_PREFIX, cursor, limit: 1000 })
    paths.push(...page.blobs.map((b) => b.pathname))
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return paths
}

/**
 * How many accounts of the newest good copy there are, and how many of them are in `records`; null when there is no
 * good copy yet. Throws when that copy cannot be read.
 * @param {BlobStore} store @param {string | undefined} last @param {import('../scripts/redis-dump.mjs').DumpRecord[]} records
 */
async function compareAccounts(store, last, records) {
  if (!last) return null
  const got = await store.get(last, { access: 'private', useCache: false })
  if (!got || got.statusCode !== 200) throw new Error(`could not read ${last}`)
  const before = accountsIn(parseDump(await new Response(got.stream).text(), { label: last }))
  const now = accountsIn(records)
  return { before: before.size, left: [...before].filter((id) => now.has(id)).length }
}

/**
 * The part of @vercel/blob the backup uses (method signatures, so the real module and test fakes fit).
 * @typedef {{ access: 'private', addRandomSuffix: boolean, allowOverwrite: boolean, contentType: string }} PutOpts
 * @typedef {{
 *   put(pathname: string, body: string, opts: PutOpts): Promise<unknown>,
 *   list(o: { prefix: string, cursor?: string, limit: number }): Promise<{ blobs: Array<{ pathname: string }>, hasMore: boolean, cursor?: string }>,
 *   del(paths: string[]): Promise<unknown>,
 *   get(pathname: string, o: { access: 'private', useCache: boolean }): Promise<{ statusCode: number, stream: ReadableStream<Uint8Array> | null } | null>
 * }} BlobStore
 */

/**
 * Dump every key, upload the dump and its .sha256 (private, never overwritten), then delete
 * all but the newest `keep` good backups. Throws on any failure, so the cron run reports an error.
 * When fewer than half of the last good copy's accounts are left, the copy is kept but marked, nothing is deleted
 * and `suspect` is true: the backup objective then reads as missed (server/slo.mjs).
 * @param {{
 *   getClient: () => Promise<import('../scripts/redis-dump.mjs').DumpClient>, blob?: BlobStore | null,
 *   env?: Record<string, string | undefined>, now?: () => Date, keep?: number,
 *   log?: import('../shared/logger.mjs').LogFn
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
  const file = `${BACKUP_PREFIX}${name}`
  /** @type {Awaited<ReturnType<typeof compareAccounts>>} */
  let accounts = null
  /** @type {Error | null} */
  let unread = null
  /** @type {string[]} */
  let paths = []
  // Also when the store cannot be listed: today's copy is saved first (iteration 217).
  try { paths = await listBackups(store); accounts = await compareAccounts(store, dumpsIn(paths).good.at(-1), records) } catch (e) { unread = /** @type {Error} */ (e) }
  const suspect = unread != null || (accounts != null && accounts.left * 2 < accounts.before)
  // The mark first: a run cut off in between must not leave an unmarked copy of an emptied database.
  if (suspect) await store.put(`${file}${SUSPECT}`, `${unread ? 'not compared' : `${accounts?.left} of ${accounts?.before} accounts left`}\n`, { ...opts, contentType: 'text/plain' })
  await store.put(file, text, { ...opts, contentType: 'application/x-ndjson' })
  await store.put(`${file}.sha256`, checksumLine, { ...opts, contentType: 'text/plain' })

  if (unread) throw new Error(`the copy was saved, but not compared with the last good one, and no old copy was deleted: ${unread.message}`)

  // Retention: names sort by time. Suspect copies do not count towards `keep`, and go with the good ones of their age.
  const { dumps, good } = dumpsIn([...paths, file])
  const oldest = suspect ? undefined : good.slice(-keep)[0]
  const old = dumps.filter((p) => oldest && p < oldest)
  const gone = new Set(old)
  if (old.length) await store.del(paths.filter((p) => gone.has(p.replace(/(\.ndjson)\.\w+$/, '$1'))))

  const out = { status: 'ok', file, keys: records.length, bytes: Buffer.byteLength(text), sha256, deleted: old.length, suspect, ...(accounts ? { accountsBefore: accounts.before, accountsLeft: accounts.left } : {}) }
  log(suspect ? 'error' : 'info', suspect ? 'backup_accounts_missing' : 'backup_written', out)
  return out
}

/**
 * The owner says the newest copy is right (many accounts were deleted on purpose): the next backup is compared with it.
 * @param {{ blob?: BlobStore | null, env?: Record<string, string | undefined> }} [opts]
 */
export async function acceptBackup({ blob = null, env = process.env } = {}) {
  if (!env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not set: run `vercel env pull .env.local --environment development --yes` and load it')
  /** @type {BlobStore} */
  const store = blob ?? (await import('@vercel/blob'))
  const { dumps, good } = dumpsIn(await listBackups(store))
  const newest = dumps.at(-1)
  if (!newest || good.includes(newest)) throw new Error('the newest backup is not marked: there is nothing to accept')
  await store.put(`${newest}${ACCEPTED}`, 'accepted\n', { access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType: 'text/plain' })
  return { accepted: newest }
}
