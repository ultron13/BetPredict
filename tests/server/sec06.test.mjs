// SEC-06 server side: a saved-accumulator name and a conversation title with markup are
// stored and returned as the characters sent (no stripping or escaping that would change
// them), always as JSON with nosniff and a script-blocking CSP, so a browser never renders
// an API response as a page. The UI side is tests/ui/sec06.test.jsx.
import { describe, it, expect, beforeEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { match, slate } from '../fixtures.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const D = '2026-12-05'
const NAME = '<script>alert(1)</script>Acca'
const TITLE = '<img src=x onerror=alert(1)>Chat'
const day = slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'ars-che' })] }])
const leg = { date: D, sport: 'football', matchId: 'ars-che', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 2, oddsKind: 'bookmaker', prob: 0.5 }

/** JSON, never sniffed as HTML, and a CSP that blocks inline script. */
function safeJson(res) {
  expect(res.headers['content-type']).toMatch(/^application\/json/)
  expect(res.headers['x-content-type-options']).toBe('nosniff')
  expect(res.headers['content-security-policy']).toMatch(/script-src 'self'/)
  expect(res.headers['content-security-policy']).not.toMatch(/script-src[^;]*'unsafe-inline'/)
}

describe('SEC-06 markup in saved names and conversation titles (server)', () => {
  let app
  let db
  let cookie
  beforeEach(async () => {
    db = createDb(memoryKv(), { log: { warn: () => {} } })
    app = createApp({ store: { listDates: async () => [D], getSlate: async () => day, getSlates: async () => [day], ping: async () => true }, db, log: () => {} })
    const res = await request(app).post('/api/auth/register').set(H).send({ email: 'ann@example.com', password: 'correct horse battery' })
    cookie = res.headers['set-cookie'][0].split(';')[0]
  })

  it('a saved accumulator name comes back exactly as sent, as JSON', async () => {
    const saved = await request(app).post('/api/accumulators').set(H).set('Cookie', cookie).send({ name: NAME, stake: 10, currency: 'R', legs: [leg] })
    expect(saved.status).toBe(201)
    expect(saved.body.name).toBe(NAME)
    safeJson(saved)
    const list = await request(app).get('/api/accumulators').set('Cookie', cookie)
    expect(list.body.map((a) => a.name)).toContain(NAME)
    safeJson(list)
    const one = await request(app).get(`/api/accumulators/${saved.body.id}`).set('Cookie', cookie)
    expect(one.body.name).toBe(NAME)
    safeJson(one)
  })

  it('a conversation title comes back exactly as sent, as JSON', async () => {
    const ann = await db.getUserByEmail('ann@example.com')
    const c = await db.createConversation(ann.id, { title: 'x' })
    const renamed = await request(app).patch(`/api/conversations/${c.id}`).set(H).set('Cookie', cookie).send({ title: TITLE })
    expect(renamed.status).toBe(200)
    expect(renamed.body.title).toBe(TITLE)
    safeJson(renamed)
    const list = await request(app).get('/api/conversations').set('Cookie', cookie)
    expect(list.body.map((x) => x.title)).toContain(TITLE)
    safeJson(list)
  })

  it('every API response carries nosniff and the script-blocking policy', async () => {
    const res = await request(app).get('/api/health')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['content-security-policy']).toMatch(/script-src 'self'/)
  })
})

// 2026-12-14: styles and fonts no longer load from any https: origin (the app bundles both).
it('the CSP allows styles and fonts only from the app itself', async () => {
  const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
  const res = await request(createApp({ store, log: () => {} })).get('/api/health')
  const csp = res.headers['content-security-policy']
  expect(csp).toMatch(/font-src 'self' data:(;|$)/)
  expect(csp).toMatch(/style-src 'self' 'unsafe-inline'(;|$)/)
  expect(csp).not.toMatch(/https:/)
})
