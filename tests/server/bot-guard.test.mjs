// Phase 3: bot protection on the public prediction reads (server/bot-guard.mjs).
import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { classifyClient, PROTECTED_PATHS } from '../../server/bot-guard.mjs'
import { loadServerConfig } from '../../server/config.mjs'
import { slate } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const HEADLESS = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36'

function fakeStore() {
  const s = slate('2026-12-02')
  return {
    listDates: vi.fn(async () => ['2026-12-02']),
    getSlate: vi.fn(async () => s),
    getSlates: vi.fn(async () => [s]),
    ping: vi.fn(async () => true),
  }
}
const app = (over = {}) => createApp({ store: fakeStore(), log: () => {}, botGuardMode: 'block', ...over })

describe('classifyClient', () => {
  it.each([
    [undefined, 'no_user_agent'],
    ['', 'no_user_agent'],
    ['  ', 'no_user_agent'],
    ['python-requests/2.32.3', 'automation_library'],
    ['Scrapy/2.11.2 (+https://scrapy.org)', 'automation_library'],
    ['Go-http-client/2.0', 'automation_library'],
    ['curl/8.5.0', 'automation_library'],
    ['Wget/1.21.4', 'automation_library'],
    ['axios/1.7.7', 'automation_library'],
    ['node', 'automation_library'],
    ['Java/17.0.2', 'automation_library'],
    ['Mozilla/5.0 (compatible; MyBot) python-httpx/0.27', 'automation_library'],
    [BROWSER, null],
    [HEADLESS, null], // Playwright runs headless browsers: the e2e and smoke tests must pass
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', null],
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', null],
  ])('%j → %s', (ua, want) => {
    expect(classifyClient(ua)).toBe(want)
  })
})

describe('bot guard on the API', () => {
  it('refuses automation libraries and missing user agents on prediction reads with a 403 problem', async () => {
    const a = app()
    for (const ua of ['python-requests/2.32.3', 'curl/8.5.0']) {
      const res = await request(a).get('/api/stats').set('User-Agent', ua)
      expect(res.status).toBe(403)
      expect(res.headers['content-type']).toMatch(/problem\+json/)
      expect(res.body).toMatchObject({ reason: 'automation_library', status: 403, type: 'urn:betpredict:problem:automated_client' })
    }
    const none = await request(a).get('/api/slate').set('User-Agent', '')
    expect(none.body).toMatchObject({ type: problemType('automated_client'), reason: 'no_user_agent' })
    expect((await request(a).get('/api/slate').set('User-Agent', BROWSER)).status).toBe(200)
    expect((await request(a).get('/api/slate?date=2026-12-02').set('User-Agent', HEADLESS)).status).toBe(200)
  })

  // Iteration 140: Express answers /api/stats/ and /api/STATS as /api/stats, but the guard compared the address exactly.
  it('guards the same read written with a trailing slash or capitals', async () => {
    const a = app({ burstLimit: 3 })
    for (const path of ['/api/stats/', '/api/STATS', '/API/Stats/', '/api/source-record/?source=sa']) {
      expect((await request(a).get(path).set('User-Agent', 'curl/8.5.0')).status, path).toBe(403)
    }
    const b = app({ burstLimit: 3 })
    for (const path of ['/api/stats', '/api/stats/', '/api/STATS']) expect((await request(b).get(path).set('User-Agent', BROWSER)).status, path).toBe(200)
    expect((await request(b).get('/api/Stats/').set('User-Agent', BROWSER)).status).toBe(429)
  })

  it('never checks health, liveness, auth or other routes, so monitors and schedulers keep working', async () => {
    const a = app()
    expect((await request(a).get('/api/health').set('User-Agent', 'curl/8.5.0')).status).not.toBe(403)
    expect((await request(a).get('/api/live').set('User-Agent', 'curl/8.5.0')).status).toBe(200)
    expect((await request(a).get('/api/auth/me').set('User-Agent', 'curl/8.5.0')).status).toBe(401)
    expect((await request(a).post('/api/stats').set('User-Agent', 'curl/8.5.0')).body.type).not.toBe(problemType('automated_client')) // not a read
    expect([...PROTECTED_PATHS]).toEqual(expect.arrayContaining(['/api/slate', '/api/stats', '/api/backtest', '/api/source-record', '/api/dates']))
  })

  it('limits bursts of prediction reads per client with a 429 and RateLimit headers', async () => {
    const a = app({ burstLimit: 5 })
    for (let i = 0; i < 5; i++) expect((await request(a).get('/api/dates').set('User-Agent', BROWSER)).status).toBe(200)
    const res = await request(a).get('/api/sports').set('User-Agent', BROWSER)
    expect(res.status).toBe(429)
    expect(res.body).toMatchObject({ type: problemType('too_many_requests'), reason: 'burst', status: 429 })
    expect(res.headers.ratelimit).toBeDefined()
    expect((await request(a).get('/api/health').set('User-Agent', BROWSER)).status).not.toBe(429) // not counted
  })

  it('log mode lets everything through but logs and counts what it would refuse', async () => {
    const log = vi.fn()
    const a = createApp({ store: fakeStore(), log, botGuardMode: 'log', burstLimit: 5, metricsToken: 't' })
    expect((await request(a).get('/api/stats').set('User-Agent', 'python-requests/2')).status).toBe(200)
    for (let i = 0; i < 6; i++) expect((await request(a).get('/api/dates').set('User-Agent', BROWSER)).status).toBe(200)
    expect(log).toHaveBeenCalledWith('warn', 'bot_refused', expect.objectContaining({ reason: 'automation_library', enforced: false, path: '/api/stats' }))
    expect(log).toHaveBeenCalledWith('warn', 'bot_refused', expect.objectContaining({ reason: 'burst', enforced: false }))
    const metrics = await request(a).get('/api/metrics').set('Authorization', 'Bearer t')
    expect(metrics.text).toContain('bp_bot_refusals_total{reason="automation_library"} 1')
    expect(metrics.text).toContain('bp_bot_refusals_total{reason="burst"} 2') // 7 prediction reads against a limit of 5
    expect(metrics.text).toContain('bp_bot_refusals_total{reason="no_user_agent"} 0')
  })

  it('is off by default in createApp and configurable from the environment', async () => {
    expect((await request(createApp({ store: fakeStore(), log: () => {} })).get('/api/stats').set('User-Agent', 'curl/8')).status).toBe(200)
    expect(loadServerConfig({}).config).toMatchObject({ botGuardMode: 'block', burstLimit: 40 })
    expect(loadServerConfig({ BOT_GUARD: 'LOG', BOT_BURST_LIMIT: '100' }).config).toMatchObject({ botGuardMode: 'log', burstLimit: 100 })
    expect(loadServerConfig({ BOT_GUARD: 'maybe' }).errors.join()).toMatch(/BOT_GUARD must be block, log or off/)
    expect(loadServerConfig({ BOT_BURST_LIMIT: '2' }).errors.join()).toMatch(/BOT_BURST_LIMIT/)
    expect(loadServerConfig({ NODE_ENV: 'production', BOT_GUARD: 'off', REDIS_URL: 'redis://redis:6379' }).warnings.join()).toMatch(/BOT_GUARD=off/)
  })
})
