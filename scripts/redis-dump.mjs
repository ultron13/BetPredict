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

export const FORMAT = 'betpredict-redis-dump'

/** Read one key as a record, or null when it expired between the scan and the read. */
async function readKey(client, k) {
  const t = await client.type(k)
  let v
  if (t === 'none') return null
  else if (t === 'string') v = await client.get(k)
  else if (t === 'zset') v = (await client.zRangeWithScores(k, 0, -1)).map((e) => [e.value, e.score])
  else if (t === 'hash') v = await client.hGetAll(k)
  else if (t === 'set') v = await client.sMembers(k)
  else if (t === 'list') v = await client.lRange(k, 0, -1)
  else throw new Error(`unsupported Redis type ${t} for key ${k}`)
  if (v === null) return null
  const ttl = await client.pTTL(k)
  if (ttl === -2) return null
  return { k, t, ttl, v }
}

/** Every key matching `match`, as records. Read-only for the source. */
export async function dumpRedis(client, { match = '*', count = 500 } = {}) {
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

const sha = (text) => createHash('sha256').update(text).digest('hex')

/** The dump as text: its file name, NDJSON body, SHA-256 and the .sha256 line. */
export function serializeDump(records, { now = new Date() } = {}) {
  const name = `redis-${now.toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-')}.ndjson`
  const header = { format: FORMAT, version: 1, createdAt: now.toISOString(), keys: records.length }
  const text = [header, ...records].map((r) => JSON.stringify(r)).join('\n') + '\n'
  const sha256 = sha(text)
  return { name, text, sha256, checksumLine: `${sha256}  ${name}\n` }
}

/** Records from dump text, after checking its header and key count. */
export function parseDump(text, { label = 'the dump' } = {}) {
  const [head, ...lines] = text.split('\n').filter(Boolean)
  const header = JSON.parse(head)
  if (header.format !== FORMAT || header.version !== 1) throw new Error(`${label} is not a BetPredict Redis dump`)
  const records = lines.map((l) => JSON.parse(l))
  if (records.length !== header.keys) throw new Error(`expected ${header.keys} keys, found ${records.length}`)
  return records
}

/** Write records to <dir>/redis-<UTC time>.ndjson with a .sha256 beside it. */
export async function writeDump(dir, records, { now = new Date() } = {}) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const { name, text, sha256, checksumLine } = serializeDump(records, { now })
  const file = join(dir, name)
  // The dump holds account data: readable by the owner only.
  await writeFile(file, text, { mode: 0o600 })
  await writeFile(`${file}.sha256`, checksumLine, { mode: 0o600 })
  return { file, sha256, keys: records.length }
}

/** Read and check a dump: its checksum (unless `verify` is false), header and key count. */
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
 */
export async function restoreRedis(client, records, { replace = false } = {}) {
  const existing = await client.dbSize()
  if (existing && !replace) throw new Error(`target already holds ${existing} keys; pass --replace to overwrite the dumped keys`)
  for (const { k, t, ttl, v } of records) {
    const m = client.multi().del(k)
    if (t === 'string') m.set(k, v)
    else if (t === 'zset') { if (v.length) m.zAdd(k, v.map(([value, score]) => ({ value, score }))) }
    else if (t === 'hash') { if (Object.keys(v).length) m.hSet(k, v) }
    else if (t === 'set') { if (v.length) m.sAdd(k, v) }
    else if (t === 'list') { if (v.length) m.rPush(k, v) }
    else throw new Error(`unsupported Redis type ${t} for key ${k}`)
    if (ttl > 0) m.pExpire(k, ttl)
    await m.exec()
  }
  return { restored: records.length }
}

/**
 * Null when restoring into `url` is allowed: a private host, or any host with `allowRemote`.
 * Otherwise the reason, without the password (20.0.3: no writes to the cloud Redis by accident).
 */
export function checkRestoreTarget(url, { allowRemote = false } = {}) {
  let u
  try { u = new URL(url) } catch { return 'the target is not a redis:// or rediss:// URL' }
  if (u.protocol !== 'redis:' && u.protocol !== 'rediss:') return 'the target is not a redis:// or rediss:// URL'
  if (allowRemote || privateHost(u.hostname)) return null
  return `refusing to restore into a remote Redis (${u.hostname}); pass --allow-remote only with a verified backup and the owner's written approval`
}

/* c8 ignore start -- command-line wrapper; the functions above are tested. */
function arg(argv, name, fallback) {
  const i = argv.indexOf(name)
  return i === -1 ? fallback : argv[i + 1]
}

async function main(argv) {
  const { createClient } = await import('redis')
  const [cmd, maybeFile] = argv
  const connect = async (envName) => {
    const url = process.env[envName]
    if (!url) throw new Error(`${envName} is not set`)
    const c = createClient({ url, socket: { connectTimeout: 10_000, reconnectStrategy: false } })
    c.on('error', () => {})
    await c.connect()
    return { c, url }
  }
  if (cmd === 'dump') {
    const { c } = await connect(arg(argv, '--from-env', 'REDIS_URL'))
    try {
      const t = Date.now()
      const records = await dumpRedis(c, { match: arg(argv, '--match', '*') })
      const out = await writeDump(arg(argv, '--out', 'backups/cloud'), records)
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
      console.log(JSON.stringify(await restoreRedis(c, records, { replace: argv.includes('--replace') })))
    } finally { await c.quit() }
  } else {
    throw new Error('usage: redis-dump.mjs dump [--from-env NAME] [--out DIR] [--match PATTERN] | restore <file> --to-env NAME [--replace] [--allow-remote]')
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1) })
}
/* c8 ignore stop */
