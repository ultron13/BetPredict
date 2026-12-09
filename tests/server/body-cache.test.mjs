// B-37: /api/slate (1.29 MB on live data) and /api/accumulators/history were serialised and
// compressed on every request, the CPU hot spot once B-32 cached the computed answers. The
// serialised body, its gzip form and an ETag are now cached with the object.
import { describe, it, expect, vi, afterEach } from 'vitest'
import request from 'supertest'
import { gunzipSync } from 'node:zlib'
import { get } from 'node:http'
import { createApp } from '../../server/app.mjs'
import { slate, match } from '../fixtures.mjs'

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
    expect(res.body).toEqual({ error: 'not_found', date: '2026-01-01' })
  })
})
