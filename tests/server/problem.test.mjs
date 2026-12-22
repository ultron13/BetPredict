// RFC 7807 problem details (server/problem.mjs): every /api error is application/problem+json
// with the standard members, and keeps the legacy `error` / `message` members for old clients.
import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import express from 'express'
import { createApp } from '../../server/app.mjs'
import { toProblem, problemType, problemDetails, PROBLEM_TYPE } from '../../server/problem.mjs'
import { ApiError, apiCall } from '../../src/lib/http.js'
import { readProblem } from '../../shared/problem.mjs'

const store = (over = {}) => ({
  listDates: vi.fn(async () => []),
  getSlate: vi.fn(async () => null),
  getSlates: vi.fn(async () => []),
  ping: vi.fn(async () => true),
  ...over,
})
const silent = () => {}

describe('toProblem', () => {
  it('maps the legacy envelope onto the RFC members and keeps it as extensions', () => {
    expect(toProblem(400, { error: 'invalid_request', message: 'date must be YYYY-MM-DD', field: 'date' }, { instance: '/api/slate', requestId: 'req-12345678' })).toEqual({
      type: 'urn:betpredict:problem:invalid_request',
      title: 'Bad Request',
      status: 400,
      detail: 'date must be YYYY-MM-DD',
      instance: '/api/slate',
      requestId: 'req-12345678',
      error: 'invalid_request',
      message: 'date must be YYYY-MM-DD',
      field: 'date',
    })
  })

  it('never lets an extension replace a standard member', () => {
    const p = toProblem(500, { error: 'cron_failed', status: 'error', type: 'x', title: 'y', instance: 'z' }, { instance: '/api/cron/settle' })
    expect(p).toMatchObject({ status: 500, type: 'urn:betpredict:problem:cron_failed', title: 'Internal Server Error', instance: '/api/cron/settle' })
  })

  it('uses about:blank for a missing or malformed code and a generic title for unknown statuses', () => {
    expect(problemType(undefined)).toBe('about:blank')
    expect(problemType('Not A Code')).toBe('about:blank')
    expect(toProblem(599, { error: 'x' }).title).toBe('Error')
    expect(toProblem(404, { error: 'not_found' })).not.toHaveProperty('detail')
  })
})

describe('problemDetails middleware', () => {
  const app = express()
  app.use(problemDetails)
  app.get('/ok', (_req, res) => res.json({ error: 'not-an-error-status' }))
  app.get('/health', (_req, res) => res.status(503).json({ status: 'degraded', redis: false }))
  app.get('/typed', (_req, res) => res.status(400).json({ error: 'x', type: 'https://example.com/p' }))

  it('leaves successes, status reports without an error code, and typed bodies alone', async () => {
    const ok = await request(app).get('/ok')
    expect(ok.headers['content-type']).toMatch(/^application\/json/)
    expect(ok.body).toEqual({ error: 'not-an-error-status' })
    const health = await request(app).get('/health')
    expect(health.headers['content-type']).toMatch(/^application\/json/)
    expect(health.body).toEqual({ status: 'degraded', redis: false })
    expect((await request(app).get('/typed')).body).toEqual({ error: 'x', type: 'https://example.com/p' })
  })
})

describe('API errors are problem documents', () => {
  it('404 for an unknown route, with the correlation id and the path without its query', async () => {
    const res = await request(createApp({ store: store(), log: silent })).get('/api/nope?secret=1').set('X-Request-Id', 'abcdefgh-1234')
    expect(res.status).toBe(404)
    expect(res.headers['content-type']).toMatch(new RegExp(`^${PROBLEM_TYPE.replace('+', '\\+')}`))
    expect(res.body).toEqual({ type: 'urn:betpredict:problem:not_found', title: 'Not Found', status: 404, instance: '/api/nope', requestId: 'abcdefgh-1234', error: 'not_found' })
  })

  it('400 validation errors carry detail', async () => {
    const res = await request(createApp({ store: store(), log: silent })).get('/api/slate?date=2026-02-30')
    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({ type: 'urn:betpredict:problem:invalid_date', status: 400, detail: 'date must be YYYY-MM-DD', instance: '/api/slate' })
  })

  it('500 hides the cause and keeps the request id', async () => {
    const res = await request(createApp({ store: store({ listDates: vi.fn(async () => { throw new Error('secret internals') }) }), log: silent })).get('/api/dates')
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ type: 'urn:betpredict:problem:internal_error', status: 500, requestId: res.headers['x-request-id'] })
    expect(JSON.stringify(res.body)).not.toContain('secret internals')
  })

  it('malformed JSON and CSRF failures are problems too', async () => {
    const app = createApp({ store: store(), log: silent })
    const csrf = await request(app).post('/api/auth/logout')
    expect(csrf.status).toBe(403)
    expect(csrf.body).toMatchObject({ type: 'urn:betpredict:problem:csrf', status: 403, title: 'Forbidden' })
    const bad = await request(app).post('/api/auth/login').set('X-Requested-With', 'BetPredict').set('Content-Type', 'application/json').send('{nope')
    expect(bad.status).toBe(400)
    expect(bad.body).toMatchObject({ type: 'urn:betpredict:problem:invalid_request', detail: 'body must be valid JSON' })
  })
})

describe('the web client reads problem documents', () => {
  it('turns one into an ApiError with its code and detail', async () => {
    const body = toProblem(409, { error: 'email_taken', message: 'That email is already registered.' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 409, headers: { 'Content-Type': PROBLEM_TYPE } })))
    try {
      const err = await apiCall('POST', '/api/auth/register', {}).catch((e) => e)
      expect(err).toBeInstanceOf(ApiError)
      expect(err).toMatchObject({ status: 409, code: 'email_taken', message: 'That email is already registered.', type: 'urn:betpredict:problem:email_taken' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // Iteration 73: the client reads the standard members first, so once the legacy `error` and
  // `message` are dropped from the server's documents, nothing in the client changes.
  it('needs only the standard members: the code from `type`, the message from `detail`', async () => {
    const { error: _e, message: _m, ...standard } = toProblem(429, { error: 'rate_limited', message: 'Too many attempts. Wait a minute.' }, { requestId: 'req-1' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(standard), { status: 429, headers: { 'Content-Type': PROBLEM_TYPE } })))
    try {
      const err = await apiCall('POST', '/api/auth/login', {}).catch((e) => e)
      expect(err).toMatchObject({ status: 429, code: 'rate_limited', message: 'Too many attempts. Wait a minute.', requestId: 'req-1' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('every code the server writes reads back the same, with or without the legacy members', () => {
    for (const [code, message] of [['not_found', 'No such slate.'], ['csrf', undefined], ['invalid_request', 'body must be valid JSON']]) {
      const doc = toProblem(400, { error: code, ...(message ? { message } : {}) })
      const { error: _e, message: _m, ...standard } = doc
      for (const body of [doc, standard]) expect(readProblem(body)).toMatchObject({ code, message: message ?? null, type: `urn:betpredict:problem:${code}` })
    }
  })
})
