// Iteration 156: the page behind an accumulator's share link.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { partial } from '../fixtures.mjs'
import { readShare, sharePath, shareTitle, sharedAppPath } from '../../shared/share.mjs'

const store = { listDates: async () => { throw new Error('read') }, getSlate: async () => { throw new Error('read') }, getSlates: async () => [], ping: async () => true }
const app = createApp({ store, log: () => {}, botGuardMode: 'block', siteUrl: 'https://bets.example' })
const Q = { date: '2026-12-27', size: '6', ticket: '2' }

describe('share links', () => {
  it('name a ticket and lead to it, daily or mixed', () => {
    const t = { date: '2026-12-27', size: 6, ticket: 2, batch: null }
    expect(sharePath(t)).toBe('/share?date=2026-12-27&size=6&ticket=2')
    expect(sharedAppPath(t)).toBe('/accumulators?date=2026-12-27&size=6&ticket=2')
    const m = { ...t, batch: 3 }
    expect(sharedAppPath(m)).toBe('/accumulators?date=2026-12-27&size=6&ticket=2&view=mixed&batch=3')
    const c = { ...t, size: 3, combo: true }
    expect(sharedAppPath(c)).toBe('/accumulators?date=2026-12-27&size=3&ticket=2&view=combos')
    expect(shareTitle(c)).toBe('BetPredict 3-match combo · 27 December 2026 · ticket 2')
    for (const x of [t, m, c]) expect(readShare(Object.fromEntries(new URL(sharePath(x), 'https://x.y').searchParams))).toEqual(x)
  })
  it('refuse anything else', () => {
    for (const bad of [{ date: '2026-02-30' }, { date: 'x' }, { date: ['2026-12-27'] }, { size: '7' }, { size: undefined }, { ticket: '0' }, { ticket: '1e1' }, { ticket: '"><script>' }, { batch: '' }, { batch: '-1' }, { view: 'combos' }, { view: 'combos', size: '2', batch: '1' }, { size: '3' }]) {
      expect(readShare({ ...Q, ...bad }), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('GET /share', () => {
  it.each(['/share', '/api/share'])('%s gives a chat app a title and picture, with no pick, even to a plain HTTP client', async (path) => {
    const res = await request(app).get(path).query(Q).set('User-Agent', 'curl/8')
    expect(res.status).toBe(200)
    expect(res.type).toBe('text/html')
    expect(res.text).toContain('<meta property="og:title" content="BetPredict 6-selection accumulator · 27 December 2026 · ticket 2">')
    expect(res.text).toContain('content="https://bets.example/og-image.png"')
    expect(res.text).toContain('content="https://bets.example/share?date=2026-12-27&#38;size=6&#38;ticket=2"')
    expect(res.text).toMatch(/not a guarantee\. 18\+/)
    expect(res.text).toContain('href="/accumulators?date=2026-12-27&#38;size=6&#38;ticket=2"')
    expect(res.text).not.toMatch(/<script(?! src="\/share\.js")/) // the CSP allows no inline script
  })
  it('opens for a browser on a break: the app it leads to keeps the break', async () => {
    const res = await request(app).get('/api/share').query(Q).set('Cookie', `bp_break=${encodeURIComponent(new Date(Date.now() + 86400000).toISOString())}`)
    expect(res.status).toBe(200)
    expect((await request(app).get('/api/slate').set('User-Agent', 'Mozilla/5.0').set('Cookie', `bp_break=${encodeURIComponent(new Date(Date.now() + 86400000).toISOString())}`)).status).toBe(403)
  })
  it('opens for a signed-in browser when the database is down', async () => {
    const down = createApp({ store, log: () => {}, db: partial(new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : async () => { throw new Error('down') }) })) })
    const cookie = `bp_session=${'a'.repeat(64)}`
    expect((await request(down).get('/api/auth/me').set('Cookie', cookie)).status).toBeGreaterThanOrEqual(500)
    expect((await request(down).get('/api/share').query(Q).set('Cookie', cookie)).status).toBe(200)
  })
  it('sends a damaged link to the accumulators, never to an address from the link', async () => {
    const res = await request(app).get('/share').query({ date: '//evil.example', size: '6' })
    expect([res.status, res.headers.location]).toEqual([302, '/accumulators'])
  })
})
