// Logical backup and restore of a Redis database (V-12), for managed Redis such as Upstash,
// where BGSAVE and the dump file are not available (scripts/redis-backup.sh needs both).
//
//   node scripts/redis-dump.mjs dump    [--from-env REDIS_URL] [--out backups/cloud] [--match '*']
//   node scripts/redis-dump.mjs restore <file> --to-env RESTORE_URL [--replace] [--allow-remote]
//
// Connection URLs are read from the named environment variable, never from the command line, so
// a password never shows in the process list or shell history.
//
// The dump reads each key with SCAN and ordinary commands: it is read-only for the source, but
// not a point-in-time snapshot. Keys written during the dump may or may not be in it. For this
// app (a daily slate, accounts and sessions) that is acceptable; run it outside the 00:01 build.
// Format: NDJSON, one header line, then one record per key { k, t, ttl, v }, where ttl is the
// remaining time to live in ms (-1 = none). A .sha256 file sits beside it.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { privateHost } from '../server/config.mjs'
import { applyBreaks, BREAK_KEYS, breaksInLog, breaksInRecords } from './lib/breaks.mjs'

export const FORMAT = 'betpredict-redis-dump'

/**
 * One dumped key. `v` depends on the type: a string, [member, score] pairs for a zset, a field
 * map for a hash, members for a set or list.
 * @typedef {string | Array<[string, number]> | Record<string, string> | string[]} DumpValue
 * @typedef {{ k: string, t: string, ttl: number, v: DumpValue }} DumpRecord
 */

/**
 * The node-redis commands the dump and restore use (method signatures, so a real client fits).
 * @typedef {{
 *   del(k: string): DumpMulti, set(k: string, v: string): DumpMulti,
 *   zAdd(k: string, m: Array<{ value: string, score: number }>): DumpMulti,
 *   hSet(k: string, v: Record<string, string>): DumpMulti, sAdd(k: string, v: string[]): DumpMulti,
 *   rPush(k: string, v: string[]): DumpMulti, pExpire(k: string, ms: number): DumpMulti,
 *   exec(): Promise<unknown>
 * }} DumpMulti
 * @typedef {{
 *   type(k: string): Promise<string>, get(k: string): Promise<string | null>,
 *   zRangeWithScores(k: string, start: number, stop: number): Promise<Array<{ value: string, score: number }>>,
 *   hGetAll(k: string): Promise<Record<string, string>>, sMembers(k: string): Promise<string[]>,
 *   lRange(k: string, start: number, stop: number): Promise<string[]>, pTTL(k: string): Promise<number>,
 *   scanIterator(o: { MATCH: string, COUNT: number }): AsyncIterable<string | string[]>,
 *   dbSize(): Promise<number>, multi(): DumpMulti
 * }} DumpClient
 */

/**
 * Read one key as a record, or null when it expired between the scan and the read.
 * @param {DumpClient} client
 * @param {string} k
 * @returns {Promise<DumpRecord | null>}
 */
async function readKey(client, k) {
  const t = await client.type(k)
  /** @type {DumpValue | null} */
  let v
  if (t === 'none') return null
  else if (t === 'string') v = await client.get(k)
  else if (t === 'zset') v = (await client.zRangeWithScores(k, 0, -1)).map((e) => /** @type {[string, number]} */ ([e.value, e.score]))
  else if (t === 'hash') v = await client.hGetAll(k)
  else if (t === 'set') v = await client.sMembers(k)
  else if (t === 'list') v = await client.lRange(k, 0, -1)
  else throw new Error(`unsupported Redis type ${t} for key ${k}`)
  if (v === null) return null
  const ttl = await client.pTTL(k)
  if (ttl === -2) return null
  return { k, t, ttl, v }
}

/**
 * Every key matching `match`, as records. Read-only for the source.
 * @param {DumpClient} client
 * @param {{ match?: string, count?: number }} [opts]
 */
export async function dumpRedis(client, { match = '*', count = 500 } = {}) {
  /** @type {DumpRecord[]} */
  const out = []
  for await (const key of client.scanIterator({ MATCH: match, COUNT: count })) {
    // node-redis 4 yields single keys; 5 yields batches.
    for (const k of Array.isArray(key) ? key : [key]) {
      const rec = await readKey(client, k)
      if (rec) out.push(rec)
    }
  }
  return out
}

const sha = (/** @type {string} */ text) => createHash('sha256').update(text).digest('hex')

/**
 * The dump as text: its file name, NDJSON body, SHA-256 and the .sha256 line.
 * @param {DumpRecord[]} records
 * @param {{ now?: Date }} [opts]
 */
export function serializeDump(records, { now = new Date() } = {}) {
  const name = `redis-${now.toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-')}.ndjson`
  const header = { format: FORMAT, version: 1, createdAt: now.toISOString(), keys: records.length }
  const text = [header, ...records].map((r) => JSON.stringify(r)).join('\n') + '\n'
  const sha256 = sha(text)
  return { name, text, sha256, checksumLine: `${sha256}  ${name}\n` }
}

/**
 * Records from dump text, after checking its header and key count.
 * @param {string} text
 * @param {{ label?: string }} [opts]
 * @returns {DumpRecord[]}
 */
export function parseDump(text, { label = 'the dump' } = {}) {
  const [head, ...lines] = text.split('\n').filter(Boolean)
  const header = JSON.parse(head)
  if (header.format !== FORMAT || header.version !== 1) throw new Error(`${label} is not a BetPredict Redis dump`)
  const records = lines.map((l) => /** @type {DumpRecord} */ (JSON.parse(l)))
  if (records.length !== header.keys) throw new Error(`expected ${header.keys} keys, found ${records.length}`)
  return records
}

/**
 * Write records to <dir>/redis-<UTC time>.ndjson with a .sha256 beside it.
 * @param {string} dir
 * @param {DumpRecord[]} records
 * @param {{ now?: Date }} [opts]
 */
export async function writeDump(dir, records, { now = new Date() } = {}) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const { name, text, sha256, checksumLine } = serializeDump(records, { now })
  const file = join(dir, name)
  // The dump holds account data: readable by the owner only.
  await writeFile(file, text, { mode: 0o600 })
  await writeFile(`${file}.sha256`, checksumLine, { mode: 0o600 })
  return { file, sha256, keys: records.length }
}

/**
 * Read and check a dump: its checksum (unless `verify` is false), header and key count.
 * @param {string} file
 * @param {{ verify?: boolean }} [opts]
 */
export async function readDump(file, { verify = true } = {}) {
  const text = await readFile(file, 'utf8')
  if (verify) {
    const want = (await readFile(`${file}.sha256`, 'utf8')).split(/\s+/)[0]
    if (sha(text) !== want) throw new Error(`checksum mismatch for ${basename(file)}`)
  }
  return parseDump(text, { label: basename(file) })
}

/**
 * Write records into `client`. Refuses a non-empty database unless `replace` is set; with it,
 * each dumped key is replaced and other keys are left alone. TTLs are the remaining times at
 * dump time.
 * @param {DumpClient} client
 * @param {DumpRecord[]} records
 * @param {{ replace?: boolean }} [opts]
 */
export async function restoreRedis(client, records, { replace = false } = {}) {
  const existing = await client.dbSize()
  if (existing && !replace) throw new Error(`target already holds ${existing} keys; pass --replace to overwrite the dumped keys`)
  for (const { k, t, ttl, v } of records) {
    const m = client.multi().del(k)
    // The type tag says which shape `v` has (see DumpRecord).
    if (t === 'string') m.set(k, /** @type {string} */ (v))
    else if (t === 'zset') {
      const pairs = /** @type {Array<[string, number]>} */ (v)
      if (pairs.length) m.zAdd(k, pairs.map(([value, score]) => ({ value, score })))
    } else if (t === 'hash') {
      const fields = /** @type {Record<string, string>} */ (v)
      if (Object.keys(fields).length) m.hSet(k, fields)
    } else if (t === 'set' || t === 'list') {
      const members = /** @type {string[]} */ (v)
      if (members.length) { if (t === 'set') m.sAdd(k, members); else m.rPush(k, members) }
    }
    else throw new Error(`unsupported Redis type ${t} for key ${k}`)
    if (ttl > 0) m.pExpire(k, ttl)
    await m.exec()
  }
  return { restored: records.length }
}

/**
 * Null when restoring into `url` is allowed: a private host, or any host with `allowRemote`.
 * Otherwise the reason, without the password (20.0.3: no writes to the cloud Redis by accident).
 * @param {string} url
 * @param {{ allowRemote?: boolean }} [opts]
 * @returns {string | null}
 */
export function checkRestoreTarget(url, { allowRemote = false } = {}) {
  let u
  try { u = new URL(url) } catch { return 'the target is not a redis:// or rediss:// URL' }
  if (u.protocol !== 'redis:' && u.protocol !== 'rediss:') return 'the target is not a redis:// or rediss:// URL'
  if (allowRemote || privateHost(u.hostname)) return null
  return `refusing to restore into a remote Redis (${u.hostname}); pass --allow-remote only with a verified backup and the owner's written approval`
}

/**
 * Every self-exclusion break running in `client`'s database.
 * @param {DumpClient} client
 */
export async function breaksInRedis(client) {
  const records = []
  for (const match of BREAK_KEYS) records.push(...await dumpRedis(client, { match }))
  return breaksInRecords(records)
}

/**
 * The breaks in a file: a dump (its checksum is checked) or a server log.
 * @param {string} file
 */
export async function breaksInFile(file) {
  const text = await readFile(file, 'utf8')
  return text.startsWith(`{"format":"${FORMAT}"`) ? breaksInRecords(await readDump(file)) : breaksInLog(text)
}

/* c8 ignore start -- command-line wrapper; the functions above are tested. */
/**
 * @param {string[]} argv
 * @param {string} name
 * @returns {string | undefined} the value after `name`, or undefined when it is missing
 */
function arg(argv, name) {
  const i = argv.indexOf(name)
  return i === -1 ? undefined : argv[i + 1]
}

/** @param {string[]} argv */
async function main(argv) {
  const { createClient } = await import('redis')
  const [cmd, maybeFile] = argv
  const connect = async (/** @type {string} */ envName) => {
    const url = process.env[envName]
    if (!url) throw new Error(`${envName} is not set`)
    const c = createClient({ url, socket: { connectTimeout: 10_000, reconnectStrategy: false } })
    c.on('error', () => {})
    await c.connect()
    return { c, url }
  }
  if (cmd === 'dump') {
    const { c } = await connect(arg(argv, '--from-env') ?? 'REDIS_URL')
    try {
      const t = Date.now()
      const records = await dumpRedis(c, { match: arg(argv, '--match') ?? '*' })
      const out = await writeDump(arg(argv, '--out') ?? 'backups/cloud', records)
      console.log(JSON.stringify({ ...out, ms: Date.now() - t }))
    } finally { await c.quit() }
  } else if (cmd === 'restore' && maybeFile && !maybeFile.startsWith('--')) {
    const envName = arg(argv, '--to-env')
    if (!envName) throw new Error('restore needs --to-env NAME (the variable holding the target URL)')
    const url = process.env[envName]
    if (!url) throw new Error(`${envName} is not set`)
    const refusal = checkRestoreTarget(url, { allowRemote: argv.includes('--allow-remote') })
    if (refusal) throw new Error(refusal)
    const records = await readDump(maybeFile)
    const { c } = await connect(envName)
    try {
      // Breaks running in the database being written over are kept (iteration 202).
      const breaks = await breaksInRedis(c)
      const restored = await restoreRedis(c, records, { replace: argv.includes('--replace') })
      console.log(JSON.stringify({ ...restored, breaksKept: await applyBreaks(c, breaks) }))
      console.error('Before people can sign in again, set the breaks started since this backup: npm run redis:keep-breaks (docs/BACKUP_AND_RECOVERY.md)')
    } finally { await c.quit() }
  } else if (cmd === 'keep-breaks') {
    const from = arg(argv, '--from-env')
    const file = maybeFile && !maybeFile.startsWith('--') ? maybeFile : undefined
    const envName = arg(argv, '--to-env')
    if (!envName || Boolean(file) === Boolean(from)) throw new Error('usage: redis-dump.mjs keep-breaks <dump or log file> | --from-env NAME, and --to-env NAME [--allow-remote]')
    const url = process.env[envName]
    if (!url) throw new Error(`${envName} is not set`)
    const refusal = checkRestoreTarget(url, { allowRemote: argv.includes('--allow-remote') })
    if (refusal) throw new Error(refusal)
    let breaks
    if (from) {
      const { c: old } = await connect(from)
      try { breaks = await breaksInRedis(old) } finally { await old.quit() }
    } else breaks = await breaksInFile(/** @type {string} */ (file))
    const { c } = await connect(envName)
    try {
      console.log(JSON.stringify({ found: breaks.accounts.size + breaks.addresses.size, ...await applyBreaks(c, breaks) }))
    } finally { await c.quit() }
  } else {
    throw new Error('usage: redis-dump.mjs dump [--from-env NAME] [--out DIR] [--match PATTERN] | restore <file> --to-env NAME [--replace] [--allow-remote] | keep-breaks <dump or log file> --to-env NAME')
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1) })
}
/* c8 ignore stop */
