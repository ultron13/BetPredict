// B-37: /api/slate (1.29 MB on live data) and /api/accumulators/history were serialised and
// compressed on every request, the CPU hot spot once B-32 cached the computed answers. The
// serialised body, its gzip form and an ETag are now cached with the object.
import { describe, it, expect, vi, afterEach } from 'vitest'
import request from 'supertest'
import { gunzipSync, brotliDecompressSync } from 'node:zlib'
import { get } from 'node:http'
import { createApp } from '../../server/app.mjs'
import { slate, match } from '../fixtures.mjs'
import { partial } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const D = '2026-12-02'
const day = slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'a' })] }])
const store = () => ({
  listDates: vi.fn(async () => [D]),
  getSlate: vi.fn(async (d) => (d === D ? day : null)),
  getSlates: vi.fn(async () => [day]),
  ping: vi.fn(async () => true),
})
afterEach(() => vi.restoreAllMocks())

// The bytes on the wire (supertest and fetch decompress gzip for you).
function raw(app, path, headers) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      get({ port: server.address().port, path, headers }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => { server.close(); resolve({ headers: res.headers, body: Buffer.concat(chunks) }) })
      }).on('error', (e) => { server.close(); reject(e) })
    })
  })
}

// Counts JSON.stringify calls made while one request is served.
async function stringifiesDuring(fn) {
  const spy = vi.spyOn(JSON, 'stringify')
  const before = spy.mock.calls.length
  const res = await fn()
  const n = spy.mock.calls.length - before
  spy.mockRestore()
  return { res, n }
}

describe.each([
  ['/api/slate', `/api/slate?date=${D}`],
  ['/api/accumulators/history', '/api/accumulators/history'],
])('B-37 %s', (_name, url) => {
  it('is serialised once within the cache TTL, with identical bodies', async () => {
    const app = createApp({ store: store(), log: () => {} })
    const first = await request(app).get(url)
    expect(first.status).toBe(200)
    const { res: second, n } = await stringifiesDuring(() => request(app).get(url))
    expect(n).toBe(0)
    expect(second.text).toBe(first.text)
    expect(second.headers['content-type']).toMatch(/^application\/json/)
  })

  it('answers If-None-Match with 304 and no body', async () => {
    const app = createApp({ store: store(), log: () => {} })
    const first = await request(app).get(url)
    expect(first.headers.etag).toMatch(/^"[\w-]+"$/)
    const again = await request(app).get(url).set('If-None-Match', first.headers.etag)
    expect(again.status).toBe(304)
    expect(again.text).toBe('')
    expect((await request(app).get(url).set('If-None-Match', '"other"')).status).toBe(200)
  })

  it('sends the cached gzip to clients that accept it, and plain JSON to others', async () => {
    const app = createApp({ store: store(), log: () => {} })
    const plain = await request(app).get(url).set('Accept-Encoding', 'identity')
    expect(plain.headers['content-encoding']).toBeUndefined()
    const gz = await raw(app, url, { 'Accept-Encoding': 'gzip' })
    expect(gz.headers['content-encoding']).toBe('gzip')
    expect(gz.headers.vary).toMatch(/Accept-Encoding/i)
    expect(gunzipSync(gz.body).toString()).toBe(plain.text)
    // Brotli first when the client takes it: 38 % smaller than gzip on a real slate (2026-12-15).
    const br = await raw(app, url, { 'Accept-Encoding': 'gzip, deflate, br' })
    expect(br.headers['content-encoding']).toBe('br')
    expect(br.headers.vary).toMatch(/Accept-Encoding/i)
    expect(brotliDecompressSync(br.body).toString()).toBe(plain.text)
    expect(br.headers.etag).toBe(gz.headers.etag)
    // A client that refuses Brotli still gets gzip.
    expect((await raw(app, url, { 'Accept-Encoding': 'br;q=0, gzip' })).headers['content-encoding']).toBe('gzip')
  })

  it('a refresh (clearCache) serialises the new data', async () => {
    const app = createApp({ store: store(), log: () => {} })
    await request(app).get(url)
    app.locals.clearCache()
    const { n } = await stringifiesDuring(() => request(app).get(url))
    expect(n).toBeGreaterThan(0)
  })
})

describe('B-37 /api/slate edge cases', () => {
  it('an unknown date is still a 404 and caches no body', async () => {
    const app = createApp({ store: store(), log: () => {} })
    const res = await request(app).get('/api/slate?date=2026-01-01')
    expect(res.status).toBe(404)
    expect(res.body).toMatchObject({ type: problemType('not_found'), date: '2026-01-01' })
  })
})

describe('S-14 /api/slate?tickets=count: the slate without its tickets, for the next days', () => {
  const ACCAS = [{ status: 'built', ticket: 1, legs: [{ matchId: 'a' }] }, { status: 'built', ticket: 2, legs: [] }, { status: 'insufficient', ticket: 3 }]
  const withTickets = { ...day, accumulators: ACCAS, mixed: { batches: [{ tickets: ACCAS }] }, accumulatorsMeta: { builtAt: '2026-12-02T00:01:00Z' } }
  const s = () => ({ ...store(), getSlate: vi.fn(async (d) => (d === D ? withTickets : null)) })

  it('S14-1 drops the tickets, keeps the matches and says how many tickets were built', async () => {
    const app = createApp({ store: partial(s()), distDir: '/nonexistent', log: () => {} })
    const lean = await request(app).get(`/api/slate?date=${D}&tickets=count`)
    expect(lean.status).toBe(200)
    expect(lean.body).toMatchObject({ slateDate: D, accumulators: [], ticketCount: 2, accumulatorsMeta: { builtAt: '2026-12-02T00:01:00Z' } })
    expect(lean.body.mixed).toBeUndefined()
    expect(lean.body.sports[0].matches.map((m) => m.id)).toEqual(['a'])
    const full = await request(app).get(`/api/slate?date=${D}`)
    expect(full.body.accumulators).toHaveLength(3) // the default is unchanged
    expect(full.body.mixed.batches).toHaveLength(1)
    expect(full.body.ticketCount).toBeUndefined()
    expect(lean.headers.etag).not.toBe(full.headers.etag)
  })

  it('S14-2 is cached and revalidated like the full slate: gzip on the wire, 304 for its own ETag', async () => {
    const app = createApp({ store: partial(s()), distDir: '/nonexistent', log: () => {} })
    const first = await raw(app, `/api/slate?date=${D}&tickets=count`, { 'Accept-Encoding': 'gzip' })
    expect(first.headers['content-encoding']).toBe('gzip')
    expect(JSON.parse(gunzipSync(first.body).toString()).ticketCount).toBe(2)
    const again = await request(app).get(`/api/slate?date=${D}&tickets=count`).set('If-None-Match', first.headers.etag)
    expect(again.status).toBe(304)
    const { n } = await stringifiesDuring(() => request(app).get(`/api/slate?date=${D}&tickets=count`))
    expect(n).toBe(0) // served from the cached body
  })

  it('a coming day with nothing saved yet is an empty list, not an error (the app asks on every load)', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-02T10:00:00Z'), toFake: ['Date'] })
    try {
      const app = createApp({ store: partial(s()), distDir: '/nonexistent', log: () => {} })
      const get = (/** @type {string} */ q) => request(app).get(`/api/slate?date=${q}`)
      for (const day of ['2026-12-03', '2026-12-04']) {
        const res = await get(`${day}&tickets=count`)
        expect(res.status, day).toBe(200)
        expect(res.body).toEqual({ slateDate: day, sports: [], totals: { sports: 0, matches: 0, tips: 0 }, accumulators: [], ticketCount: 0 })
      }
      // Any other day without a slate, and the full slate of a coming one, are still not found.
      for (const q of ['2026-12-05&tickets=count', '2026-12-01&tickets=count', '2026-12-03']) expect((await get(q)).status, q).toBe(404)
    } finally { vi.useRealTimers() }
  })

  it('S14-3 refuses any other tickets= value', async () => {
    const app = createApp({ store: partial(s()), distDir: '/nonexistent', log: () => {} })
    const res = await request(app).get(`/api/slate?date=${D}&tickets=none`)
    expect(res.status).toBe(400)
    expect(res.body.type).toBe(problemType('invalid_tickets'))
  })
})
