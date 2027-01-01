// GET /api/posted and /api/posted-file (iteration 195).
import { createHash } from 'node:crypto'
import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { postedFile, postings } from '../../scripts/lib/posted-record.mjs'
import { addDays, localDate, slateZone } from '../../shared/dates.mjs'

const today = localDate(new Date(), slateZone()) ?? ''
const made = (/** @type {string} */ date, /** @type {number} */ n, version = 1) => {
  const [p] = postings({ slateDate: date, accumulatorsMeta: {}, accumulators: [{ status: 'built', size: 1, ticket: 1, legs: [{ home: 'Atlético', away: 'B', market: 'Match Result', pick: 'Draw' }] }] })
  return postedFile(date, p, { n, version, previous: null, now: new Date() })
}
const old = made(addDays(today, -40), 1)
const now = made(today, 2, 2)
const base = { listDates: vi.fn(async () => []), getSlate: vi.fn(async () => null), ping: vi.fn(async () => true) }
const listPosted = vi.fn(async (/** @type {string} */ _from) => [old.entry, now.entry])
const app = createApp({ store: { ...base, listPosted, getPosted: async (h) => [old.entry, now.entry].find((e) => e.hash === h) ?? null, getPostedFile: async (h) => (h === now.entry.hash ? now.text : null) }, log: () => {} })

describe('the fingerprints', () => {
  it('lists the kept days, newest first, and finds an older one by its fingerprint', async () => {
    const { entries } = (await request(app).get('/api/posted').expect(200)).body
    expect(entries.map((/** @type {{ hash: string }} */ e) => e.hash)).toEqual([now.entry.hash])
    expect(entries[0]).not.toHaveProperty('content')
    // Only the kept days are asked for, and nothing more for one fingerprint (iteration 209).
    expect(listPosted.mock.calls).toEqual([[addDays(today, -30)]])
    expect((await request(app).get(`/api/posted?fingerprint=${old.entry.hash}`)).body.entries).toHaveLength(1)
    expect((await request(app).get(`/api/posted?fingerprint=${'0'.repeat(64)}`)).body.entries).toEqual([])
    expect((await request(app).get('/api/posted?fingerprint=XYZ')).status).toBe(400)
    expect(listPosted).toHaveBeenCalledTimes(1)
  })

  it('sends the file byte for byte, compressed or not', async () => {
    for (const enc of ['identity', 'gzip']) {
      const res = await request(app).get(`/api/posted-file?fingerprint=${now.entry.hash}`).set('Accept-Encoding', enc).buffer(true).parse((r, done) => {
        /** @type {Buffer[]} */
        const parts = []
        r.on('data', (/** @type {Buffer} */ b) => parts.push(b)).on('end', () => done(null, Buffer.concat(parts)))
      })
      expect(res.status).toBe(200)
      expect(createHash('sha256').update(res.body).digest('hex')).toBe(now.entry.hash)
      expect(res.headers['content-disposition']).toBe(`attachment; filename="betpredict-${today}-daily-v2.json"`)
    }
    expect((await request(app).get(`/api/posted-file?fingerprint=${old.entry.hash}`)).status).toBe(404)
    expect((await request(app).get('/api/posted-file')).status).toBe(400)
  })

  it('a store without the record lists none', async () => {
    expect((await request(createApp({ store: base, log: () => {} })).get('/api/posted')).body).toEqual({ entries: [] })
  })
})
