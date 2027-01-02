// V-12: download the newest off-site backup from the private Blob store, ready for
// `npm run redis:dump-restore`.
import { describe, it, expect } from 'vitest'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fetchLatestBackup } from '../../scripts/backup-fetch.mjs'
import { readDump, serializeDump } from '../../scripts/redis-dump.mjs'

const dump = (iso) => serializeDump([{ k: 'a', t: 'string', ttl: -1, v: iso }], { now: new Date(iso) })

function blob(files) {
  const store = new Map(files.flatMap((d) => [[`redis/${d.name}`, d.text], [`redis/${d.name}.sha256`, d.checksumLine]]))
  return {
    list: async ({ prefix }) => ({ blobs: [...store.keys()].filter((p) => p.startsWith(prefix)).map((pathname) => ({ pathname })), hasMore: false }),
    get: async (p, { access }) => {
      if (access !== 'private') throw new Error('access must be private')
      return store.has(p) ? { statusCode: 200, stream: new Blob([store.get(p)]).stream() } : null
    },
  }
}

describe('fetchLatestBackup', () => {
  it('skips newer copies of an emptied database (iteration 216)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fetch-'))
    const good = dump('2026-12-09T02:15:00.000Z')
    const empty = dump('2026-12-10T02:15:00.000Z')
    const mark = { name: `${empty.name}.suspect`, text: '0 of 4 accounts left', checksumLine: '' }
    expect(await fetchLatestBackup({ blob: blob([good, empty, mark]), dir, env: { BLOB_READ_WRITE_TOKEN: 't' } })).toEqual({ file: join(dir, good.name), skipped: 1 })
    await expect(fetchLatestBackup({ blob: blob([empty, mark]), dir, env: { BLOB_READ_WRITE_TOKEN: 't' } })).rejects.toThrow('marked suspect')
  })

  it('downloads the newest dump and its checksum (mode 600), and the result passes readDump', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fetch-'))
    const older = dump('2026-12-09T02:15:00.000Z')
    const newer = dump('2026-12-10T02:15:00.000Z')
    const out = await fetchLatestBackup({ blob: blob([older, newer]), dir, env: { BLOB_READ_WRITE_TOKEN: 't' } })
    expect(out.file).toBe(join(dir, newer.name))
    expect(await readFile(`${out.file}.sha256`, 'utf8')).toBe(newer.checksumLine)
    expect((await stat(out.file)).mode & 0o777).toBe(0o600)
    expect((await readDump(out.file))[0].v).toBe('2026-12-10T02:15:00.000Z')
  })

  it('says so when there is no backup yet, or no store is connected', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fetch-'))
    await expect(fetchLatestBackup({ blob: blob([]), dir, env: { BLOB_READ_WRITE_TOKEN: 't' } })).rejects.toThrow('no backups in the Blob store yet')
    await expect(fetchLatestBackup({ blob: blob([]), dir, env: {} })).rejects.toThrow('BLOB_READ_WRITE_TOKEN is not set')
  })

  it('fails when a listed file cannot be read', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fetch-'))
    const b = blob([dump('2026-12-10T02:15:00.000Z')])
    b.get = async () => null
    await expect(fetchLatestBackup({ blob: b, dir, env: { BLOB_READ_WRITE_TOKEN: 't' } })).rejects.toThrow('could not download')
  })
})
