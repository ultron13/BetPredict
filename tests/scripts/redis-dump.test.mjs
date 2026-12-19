// V-12: a logical backup of Redis that works on managed Redis (Upstash has no BGSAVE or
// file access), and a restore that will not overwrite data or a remote database by accident.
import { describe, it, expect } from 'vitest'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dumpRedis, restoreRedis, writeDump, readDump, checkRestoreTarget, FORMAT } from '../../scripts/redis-dump.mjs'

/** In-memory stand-in for the node-redis v4 calls the dump and restore use. */
function fakeRedis(initial = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, { ...v }]))
  const now = () => 0
  const c = {
    data,
    async *scanIterator({ MATCH = '*' } = {}) {
      const re = new RegExp(`^${MATCH.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`)
      for (const k of [...data.keys()]) if (re.test(k)) yield k
    },
    async type(k) { return data.get(k)?.t ?? 'none' },
    async pTTL(k) { const e = data.get(k); return !e ? -2 : e.ttl ?? -1 },
    async get(k) { return data.get(k)?.t === 'string' ? data.get(k).v : null },
    async zRangeWithScores(k) { return [...(data.get(k)?.v ?? [])].map(([value, score]) => ({ value, score })).sort((a, b) => a.score - b.score) },
    async hGetAll(k) { return { ...(data.get(k)?.v ?? {}) } },
    async sMembers(k) { return [...(data.get(k)?.v ?? [])] },
    async lRange(k) { return [...(data.get(k)?.v ?? [])] },
    async dbSize() { return data.size },
    async exists(keys) { return keys.filter((k) => data.has(k)).length },
    multi() {
      const ops = []
      const m = {
        del: (k) => (ops.push(() => data.delete(k)), m),
        set: (k, v) => (ops.push(() => data.set(k, { t: 'string', v })), m),
        zAdd: (k, items) => (ops.push(() => { const e = data.get(k) ?? { t: 'zset', v: [] }; for (const i of items) e.v.push([i.value, i.score]); data.set(k, e) }), m),
        hSet: (k, obj) => (ops.push(() => data.set(k, { t: 'hash', v: { ...(data.get(k)?.v ?? {}), ...obj } })), m),
        sAdd: (k, members) => (ops.push(() => data.set(k, { t: 'set', v: [...new Set([...(data.get(k)?.v ?? []), ...members])] })), m),
        rPush: (k, items) => (ops.push(() => data.set(k, { t: 'list', v: [...(data.get(k)?.v ?? []), ...items] })), m),
        pExpire: (k, ms) => (ops.push(() => { data.get(k).ttl = ms }), m),
        exec: async () => { ops.forEach((f) => f()); return ops.map(() => 'OK') },
      }
      return m
    },
    now,
  }
  return c
}

const sample = () => fakeRedis({
  'slate:2026-12-10': { t: 'string', v: '{"slateDate":"2026-12-10"}', ttl: 86_400_000 },
  'slate:index': { t: 'zset', v: [['2026-12-10', 20797], ['2026-12-09', 20796]] },
  'user:1': { t: 'string', v: '{"name":"a"}' },
  'h': { t: 'hash', v: { a: '1', b: '2' } },
  's': { t: 'set', v: ['x', 'y'] },
  'l': { t: 'list', v: ['1', '2', '1'] },
})

describe('V-12 dumpRedis', () => {
  it('reads every key with its type, value and remaining TTL', async () => {
    const recs = await dumpRedis(sample())
    expect(recs.map((r) => r.k).sort()).toEqual(['h', 'l', 's', 'slate:2026-12-10', 'slate:index', 'user:1'])
    const by = Object.fromEntries(recs.map((r) => [r.k, r]))
    expect(by['slate:2026-12-10']).toEqual({ k: 'slate:2026-12-10', t: 'string', ttl: 86_400_000, v: '{"slateDate":"2026-12-10"}' })
    expect(by['slate:index']).toEqual({ k: 'slate:index', t: 'zset', ttl: -1, v: [['2026-12-09', 20796], ['2026-12-10', 20797]] })
    expect(by.h.v).toEqual({ a: '1', b: '2' })
    expect([.../** @type {string[]} */ (by.s.v)].sort()).toEqual(['x', 'y'])
    expect(by.l.v).toEqual(['1', '2', '1'])
  })

  it('honours a key pattern', async () => {
    expect((await dumpRedis(sample(), { match: 'slate:*' })).map((r) => r.k).sort()).toEqual(['slate:2026-12-10', 'slate:index'])
  })

  it('skips a key that expired between the scan and the read', async () => {
    const c = sample()
    const get = c.get
    c.get = async (k) => (k === 'user:1' ? (c.data.delete('user:1'), null) : get(k))
    c.type = async (k) => (k === 'user:1' && !c.data.has(k) ? 'string' : c.data.get(k)?.t ?? 'none')
    const recs = await dumpRedis(c)
    expect(recs.map((r) => r.k)).not.toContain('user:1')
  })

  it('refuses a type it cannot copy faithfully', async () => {
    const c = fakeRedis({ st: { t: 'stream', v: [] } })
    await expect(dumpRedis(c)).rejects.toThrow('unsupported Redis type stream for key st')
  })
})

describe('V-12 writeDump / readDump', () => {
  it('round-trips through an NDJSON file with a header and a SHA-256 beside it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dump-'))
    const recs = await dumpRedis(sample())
    const { file, sha256, keys } = await writeDump(dir, recs, { now: new Date('2026-12-10T11:00:00Z') })
    expect(file).toBe(join(dir, 'redis-2026-12-10T11-00-00Z.ndjson'))
    expect(keys).toBe(6)
    expect((await readFile(`${file}.sha256`, 'utf8')).trim()).toBe(`${sha256}  redis-2026-12-10T11-00-00Z.ndjson`)
    const header = JSON.parse((await readFile(file, 'utf8')).split('\n')[0])
    expect(header).toMatchObject({ format: FORMAT, version: 1, createdAt: '2026-12-10T11:00:00.000Z', keys: 6 })
    expect(await readDump(file)).toEqual(recs)
  })

  it('refuses a file whose checksum does not match', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dump-'))
    const { file } = await writeDump(dir, await dumpRedis(sample()))
    await writeFile(file, (await readFile(file, 'utf8')).replace('slate', 'slatX'))
    await expect(readDump(file)).rejects.toThrow('checksum mismatch')
  })

  it('refuses a file that is not a dump, or whose key count is wrong', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dump-'))
    const other = join(dir, 'x.ndjson')
    await writeFile(other, '{"format":"something-else"}\n')
    await expect(readDump(other, { verify: false })).rejects.toThrow('not a BetPredict Redis dump')
    const short = join(dir, 'y.ndjson')
    await writeFile(short, `${JSON.stringify({ format: FORMAT, version: 1, keys: 2 })}\n${JSON.stringify({ k: 'a', t: 'string', ttl: -1, v: '1' })}\n`)
    await expect(readDump(short, { verify: false })).rejects.toThrow('expected 2 keys, found 1')
  })
})

describe('V-12 restoreRedis', () => {
  it('restores every type and its TTL into an empty database', async () => {
    const recs = await dumpRedis(sample())
    const target = fakeRedis()
    expect(await restoreRedis(target, recs)).toEqual({ restored: 6 })
    expect(await dumpRedis(target)).toEqual(expect.arrayContaining(recs))
    expect(target.data.get('slate:2026-12-10').ttl).toBe(86_400_000)
  })

  it('refuses a non-empty target unless replace is set, then replaces only the dumped keys', async () => {
    const recs = await dumpRedis(sample())
    const target = fakeRedis({ 'user:1': { t: 'string', v: 'old' }, other: { t: 'string', v: 'keep' } })
    await expect(restoreRedis(target, recs)).rejects.toThrow('target already holds 2 keys')
    await restoreRedis(target, recs, { replace: true })
    expect(target.data.get('user:1').v).toBe('{"name":"a"}')
    expect(target.data.get('other').v).toBe('keep')
  })
})

describe('V-12 checkRestoreTarget', () => {
  it('allows a private host, and a remote one only when asked explicitly', () => {
    expect(checkRestoreTarget('redis://127.0.0.1:6379/14')).toBeNull()
    expect(checkRestoreTarget('redis://redis:6379')).toBeNull()
    expect(checkRestoreTarget('rediss://default:pw@x.upstash.io:6379')).toMatch(/^refusing to restore into a remote Redis \(x\.upstash\.io\)/)
    expect(checkRestoreTarget('rediss://default:pw@x.upstash.io:6379', { allowRemote: true })).toBeNull()
  })
  it('never echoes the password', () => {
    expect(checkRestoreTarget('rediss://default:s3cret@x.upstash.io:6379')).not.toContain('s3cret')
    expect(checkRestoreTarget('not a url')).toBe('the target is not a redis:// or rediss:// URL')
  })
})
