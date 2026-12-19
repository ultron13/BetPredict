// V-1: the API as one Vercel Function. Building it must not listen, start timers or register
// signal handlers; the rewrite's __path must route like the original URL; bad settings
// answer 503 instead of crashing every invocation.
import { describe, it, expect, vi, afterEach } from 'vitest'
import express from 'express'
import request from 'supertest'
import { restoreApiPath, createHandler, PATH_PARAM } from '../../server/vercel.mjs'
import { buildApp, defaultLog } from '../../server/build.mjs'
import { partial } from '../fixtures.mjs'

afterEach(() => { vi.restoreAllMocks() })

/** @type {typeof import('../../shared/logger.mjs').logger} */
const quiet = partial(() => {})

/**
 * Records every timer started while `fn` runs, with whether it keeps the process alive and
 * where it came from. Only express-rate-limit's in-memory fallback store (B-29) may start
 * timers at build time: unref'd cleanup intervals that do no I/O. Anything else (the hourly
 * auto-updater above all) would be work running inside a function instance.
 */
async function timersDuring(fn) {
  const made = []
  for (const name of /** @type {const} */ (['setTimeout', 'setInterval'])) {
    const real = globalThis[name]
    vi.spyOn(globalThis, name).mockImplementation((cb, ms, ...rest) => {
      const t = real(cb, ms, ...rest)
      made.push({ t, from: new Error().stack ?? '' })
      return t
    })
  }
  const result = await fn()
  vi.restoreAllMocks()
  const timers = made.map(({ t, from }) => ({ ref: t.hasRef(), rateLimitCleanup: /express-rate-limit/.test(from) }))
  for (const { t } of made) clearTimeout(t)
  return { result, timers }
}
const onlyRateLimitCleanup = (timers) => timers.every((t) => !t.ref && t.rateLimitCleanup)

describe('V-1 restoreApiPath', () => {
  const url = (u) => { const req = { url: u }; restoreApiPath(req); return req.url }

  it('turns the rewrite destination back into the original API path, keeping the query', () => {
    expect(url(`/api?${PATH_PARAM}=slate&date=2026-12-10`)).toBe('/api/slate?date=2026-12-10')
    expect(url(`/api?${PATH_PARAM}=auth%2Flogin`)).toBe('/api/auth/login')
    expect(url(`/api?${PATH_PARAM}=admin/users&page=2`)).toBe('/api/admin/users?page=2')
  })

  it('works when the function already sees the original URL', () => {
    expect(url(`/api/slate?date=2026-12-10&${PATH_PARAM}=slate`)).toBe('/api/slate?date=2026-12-10')
  })

  it('leaves a URL without the parameter alone', () => {
    expect(url('/api/health')).toBe('/api/health')
    expect(url('/api/slate?date=2026-12-10')).toBe('/api/slate?date=2026-12-10')
  })

  it('never produces a protocol-relative or doubled slash path', () => {
    expect(url(`/api?${PATH_PARAM}=//evil.example/x`)).toBe('/api/evil.example/x')
  })
})

describe('V-1 createHandler', () => {
  it('routes rewritten requests to the Express app by their original path', async () => {
    const seen = []
    const app = express()
    app.use((req, res) => { seen.push(req.originalUrl); res.json({ path: req.path, query: req.query }) })
    const handler = createHandler({ env: {}, log: quiet, build: () => partial({ app, errors: [], warnings: [] }) })
    const res = await request(handler).get(`/api?${PATH_PARAM}=dates&x=1`)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ path: '/api/dates', query: { x: '1' } })
    expect(seen).toEqual(['/api/dates?x=1'])
  })

  it('answers 503 config_invalid for invalid settings, logs why once, and echoes no value', async () => {
    const logs = []
    const log = (level, msg, extra) => logs.push([level, msg, extra])
    const handler = createHandler({ env: { NODE_ENV: 'production', MFA_KEY: 'not-a-key-secret-value' }, log: partial(log) })
    const res = await request(handler).get('/api/health')
    expect(res.status).toBe(503)
    expect(res.headers['content-type']).toBe('application/problem+json')
    expect(res.body).toEqual({ type: 'urn:betpredict:problem:config_invalid', title: 'Service Unavailable', status: 503, error: 'config_invalid' })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(logs.filter(([, m]) => m === 'config_invalid')).toHaveLength(1)
    expect(JSON.stringify(logs)).not.toContain('not-a-key-secret-value')
  })
})

describe('V-1 building for Vercel starts nothing', () => {
  it('no work timers, no signal handlers, no refresher or auto-updater, and no front end served', async () => {
    const sigterm = process.listenerCount('SIGTERM')
    const sigint = process.listenerCount('SIGINT')
    const { result: built, timers } = await timersDuring(() => buildApp({ env: {}, root: '/nonexistent', runtime: 'vercel', log: quiet }))
    expect(built.errors).toEqual([])
    expect(built.refresher).toBeNull()
    expect(built.autoUpdater).toBeNull()
    expect(onlyRateLimitCleanup(timers)).toBe(true)
    expect(process.listenerCount('SIGTERM')).toBe(sigterm)
    expect(process.listenerCount('SIGINT')).toBe(sigint)
    // Vercel's CDN serves dist/: the function must not answer the SPA itself.
    const res = await request(built.app).get('/accumulators')
    expect(res.status).toBe(404)
  })

  it('V-2: no auto-updater on Vercel even when AUTO_UPDATE_MINUTES asks for one', async () => {
    for (const minutes of ['60', '15', undefined]) {
      const env = minutes === undefined ? {} : { AUTO_UPDATE_MINUTES: minutes }
      const { result: built, timers } = await timersDuring(() => buildApp({ env, root: '/nonexistent', runtime: 'vercel', log: quiet }))
      expect(built.errors).toEqual([])
      expect(built.autoUpdater).toBeNull()
      expect(onlyRateLimitCleanup(timers)).toBe(true)
    }
  })

  it('the server build keeps its refresher and auto-updater, and does not start the updater', async () => {
    const { result: built, timers } = await timersDuring(() => buildApp({ env: { AUTO_UPDATE_MINUTES: '60' }, root: '/nonexistent', runtime: 'server', log: quiet }))
    expect(built.refresher).not.toBeNull()
    expect(built.autoUpdater).not.toBeNull()
    expect(onlyRateLimitCleanup(timers)).toBe(true)
    expect(built.autoUpdater.status().nextAt ?? null).toBeNull()
  })

  it('importing api/index.mjs gives a handler and starts no work timer', async () => {
    const sigterm = process.listenerCount('SIGTERM')
    const { result: mod, timers } = await timersDuring(() => import('../../api/index.mjs'))
    expect(typeof mod.default).toBe('function')
    expect(timers.length).toBeGreaterThan(0) // the check above really saw the build
    expect(onlyRateLimitCleanup(timers)).toBe(true)
    expect(process.listenerCount('SIGTERM')).toBe(sigterm)
  })
})

describe('V-1 buildApp wiring', () => {
  it('a finished refresh clears the API cache (server route)', () => {
    /** @type {() => void} */
    let onDone = () => {}
    const makeRefresher = partial((opts) => { onDone = opts.onDone; return { run: () => {}, status: () => ({}) } })
    const built = buildApp({ env: {}, root: '/nonexistent', runtime: 'server', log: quiet, makeRefresher })
    const clear = vi.spyOn(built.app.locals, 'clearCache')
    onDone()
    expect(clear).toHaveBeenCalledTimes(1)
  })

  it('returns no app and the reasons when settings are invalid', () => {
    const built = buildApp({ env: { RATE_LIMIT_PER_MIN: 'lots' }, root: '/nonexistent', runtime: 'vercel', log: quiet })
    expect(built.app).toBeNull()
    expect(built.errors.join(' ')).toMatch(/RATE_LIMIT_PER_MIN/)
  })

  it('defaultLog writes one JSON line, errors to stderr', () => {
    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    defaultLog('info', 'hello', { a: 1 })
    defaultLog('error', 'boom')
    expect(JSON.parse(out.mock.calls[0][0])).toMatchObject({ level: 'info', msg: 'hello', a: 1 })
    expect(JSON.parse(err.mock.calls[0][0])).toMatchObject({ level: 'error', msg: 'boom' })
  })
})
