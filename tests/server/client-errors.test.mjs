// Iteration 68: browser crash reports reach the server log (server/client-errors.mjs).
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { checkClientError, stripQueries, CLIENT_ERROR_KINDS } from '../../server/client-errors.mjs'
import { BREAK_COOKIE } from '../../server/auth.mjs'
import { slate } from '../fixtures.mjs'

const s = slate('2026-12-02')
const store = { listDates: async () => ['2026-12-02'], getSlate: async () => s, getSlates: async () => [s], ping: async () => true }
const H = { 'X-Requested-With': 'BetPredict' }

function setup() {
  const logs = []
  const app = createApp({ store, log: (level, msg, extra = {}) => logs.push({ level, msg, ...extra }), metricsToken: 't' })
  return { app, logs }
}

describe('checkClientError', () => {
  it('keeps known fields, cut to size, and drops query strings and fragments', () => {
    const r = checkClientError({
      kind: 'render', name: 'TypeError', message: 'x is undefined at https://site.test/assets/a.js?token=abc', page: '/predictions?q=arsenal#top',
      stack: 'at f (https://site.test/assets/index-1.js?v=2#x:1:2)\n'.repeat(200), componentStack: 'in Page', release: 'index-1.js', email: 'a@b.co',
    })
    expect('report' in r && r.report).toMatchObject({ kind: 'render', name: 'TypeError', page: '/predictions', release: 'index-1.js', componentStack: 'in Page' })
    const rep = 'report' in r ? r.report : null
    expect(rep?.message).toBe('x is undefined at https://site.test/assets/a.js')
    expect(rep?.stack?.length).toBeLessThanOrEqual(4000)
    expect(rep?.stack).not.toMatch(/\?v=|#x/)
    expect(JSON.stringify(rep)).not.toMatch(/a@b\.co/) // unknown fields are not kept
    expect(stripQueries('see https://a.test/p?x=1 and https://b.test/q#h)')).toBe('see https://a.test/p and https://b.test/q)')
  })

  it('refuses a body without a known kind or a message, and a page that is not a path', () => {
    expect(checkClientError(null)).toEqual({ error: expect.any(String) })
    expect(checkClientError([])).toEqual({ error: expect.any(String) })
    expect(checkClientError({ kind: 'boom', message: 'x' })).toEqual({ error: expect.stringMatching(/kind/) })
    expect(checkClientError({ kind: 'error', message: '  ' })).toEqual({ error: expect.stringMatching(/message/) })
    const r = checkClientError({ kind: 'error', message: 'x', page: 'https://evil.test/' })
    expect('report' in r && r.report.page).toBeNull()
    expect(CLIENT_ERROR_KINDS).toEqual(['render', 'error', 'rejection', 'chunk'])
  })
})

describe('POST /api/client-errors', () => {
  it('logs one client_error line and counts it; a stale chunk is a warning', async () => {
    const { app, logs } = setup()
    const res = await request(app).post('/api/client-errors').set(H).send({ kind: 'render', message: 'Boom', page: '/tracker' })
    expect(res.status).toBe(204)
    expect(logs.find((l) => l.msg === 'client_error')).toMatchObject({ level: 'error', kind: 'render', message: 'Boom', page: '/tracker', requestId: expect.any(String) })
    await request(app).post('/api/client-errors').set(H).send({ kind: 'chunk', message: 'Failed to fetch dynamically imported module' })
    expect(logs.filter((l) => l.msg === 'client_error').at(-1)).toMatchObject({ level: 'warn', kind: 'chunk' })
    const metrics = await request(app).get('/api/metrics').set('Authorization', 'Bearer t')
    expect(metrics.text).toMatch(/bp_client_errors_total\{kind="render"\} 1/)
    expect(metrics.text).toMatch(/bp_client_errors_total\{kind="chunk"\} 1/)
  })

  it('needs the CSRF header, refuses bad reports, and limits each client to 10 a minute', async () => {
    const { app, logs } = setup()
    expect((await request(app).post('/api/client-errors').send({ kind: 'error', message: 'x' })).status).toBe(403)
    expect((await request(app).post('/api/client-errors').set(H).send({ kind: 'nope', message: 'x' })).status).toBe(400)
    const big = 'x'.repeat(20_000)
    expect((await request(app).post('/api/client-errors').set(H).send({ kind: 'error', message: 'x', stack: big })).status).toBe(413)
    let last = 0
    for (let i = 0; i < 11; i++) last = (await request(app).post('/api/client-errors').set(H).send({ kind: 'error', message: `e${i}` })).status
    expect(last).toBe(429)
    expect(logs.filter((l) => l.msg === 'client_error').length).toBeLessThanOrEqual(10)
  })

  it('stays open on a browser that carries a self-exclusion break', async () => {
    const { app } = setup()
    const until = new Date(Date.now() + 864e5).toISOString()
    const res = await request(app).post('/api/client-errors').set(H).set('Cookie', `${BREAK_COOKIE}=${encodeURIComponent(until)}`).send({ kind: 'error', message: 'x' })
    expect(res.status).toBe(204)
  })
})
