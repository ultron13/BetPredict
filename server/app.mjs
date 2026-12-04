/**
 * BetPredict API — serves prediction slates, history and accuracy stats live from
 * Redis, plus the built frontend (SPA). Stateless; designed to sit behind a LB.
 *
 *   GET /api/health        liveness + Redis connectivity (503 when Redis is down)
 *   GET /api/dates         retained dates (last ~31d) with W/L/void/pending counts
 *   GET /api/slate?date=   slate for a date (defaults to the most recent)
 *   GET /api/stats         accuracy aggregates (match level + prediction level)
 *   GET /api/sports?date=  lightweight sport list + counts for a date
 *   GET  /api/assistant    whether the AI assistant is configured (and which model)
 *   POST /api/assistant    { messages, date?, focusId?, slip? } → grounded reply via OpenRouter;
 *                          the assistant may change the slip with tools and return it
 */
import express from 'express'
import helmet from 'helmet'
import compression from 'compression'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import * as defaultStore from '../scripts/lib/store.mjs'
import { computeStats, summariseSlate } from '../scripts/lib/stats.mjs'
import { createAssistant, validateConversation, AssistantError } from './assistant.mjs'

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Validate an optional ?date= query value. Returns { date } or { error }. */
export function parseDateParam(raw) {
  if (raw === undefined) return { date: undefined }
  if (typeof raw !== 'string' || !DATE_RE.test(raw)) return { error: 'invalid_date' }
  const d = new Date(`${raw}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw) return { error: 'invalid_date' }
  return { date: raw }
}

/** Reject a promise that takes longer than `ms`. */
export const withTimeout = (p, ms, label = 'timeout') =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(label)), ms).unref?.())])

export function createApp({
  store = defaultStore,
  distDir,
  corsOrigin = '*',
  cacheTtlMs = 15_000,
  rateLimitPerMin = 120,
  healthTimeoutMs = 2000,
  assistant = createAssistant(),
  assistantRatePerMin = 10,
  log = (level, msg, extra = {}) => console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, msg, time: new Date().toISOString(), ...extra })),
} = {}) {
  // Tiny in-process cache so bursts of traffic don't re-read Redis.
  const cache = new Map()
  async function cached(key, fn) {
    const hit = cache.get(key)
    if (hit && Date.now() - hit.t < cacheTtlMs) return hit.v
    const v = await fn()
    cache.set(key, { v, t: Date.now() })
    return v
  }
  const loadRetained = () =>
    cached('retained', async () => {
      const dates = await store.listDates()
      const slates = store.getSlates ? await store.getSlates(dates) : (await Promise.all(dates.map((d) => store.getSlate(d)))).filter(Boolean)
      return { dates, slates }
    })
  const resolveDate = async (req, res) => {
    const { date, error } = parseDateParam(req.query.date)
    if (error) { res.status(400).json({ error, message: 'date must be YYYY-MM-DD' }); return null }
    if (date) return date
    const dates = await cached('dates', () => store.listDates())
    if (!dates[0]) { res.status(404).json({ error: 'no_slates' }); return null }
    return dates[0]
  }

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1) // correct client IPs behind a proxy/LB
  app.use(helmet())
  app.use(compression())
  app.use(cors({ origin: corsOrigin, methods: ['GET', 'HEAD', 'OPTIONS'] }))
  app.use('/api', rateLimit({ windowMs: 60_000, limit: rateLimitPerMin, standardHeaders: 'draft-7', legacyHeaders: false }))

  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)

  app.get('/api/health', route(async (_req, res) => {
    let redis = false
    try { redis = await withTimeout(store.ping(), healthTimeoutMs, 'redis ping timeout') } catch { /* down */ }
    res.set('Cache-Control', 'no-store')
      .status(redis ? 200 : 503)
      .json({ status: redis ? 'ok' : 'degraded', redis, time: new Date().toISOString() })
  }))

  app.get('/api/dates', route(async (_req, res) => {
    const { slates } = await loadRetained()
    const index = slates.map(summariseSlate).sort((a, b) => b.date.localeCompare(a.date))
    res.set('Cache-Control', 'public, max-age=30').json(index)
  }))

  app.get('/api/slate', route(async (req, res) => {
    const date = await resolveDate(req, res)
    if (!date) return
    const slate = await cached(`slate:${date}`, () => store.getSlate(date))
    if (!slate) return res.status(404).json({ error: 'not_found', date })
    res.set('Cache-Control', 'public, max-age=30').json(slate)
  }))

  app.get('/api/sports', route(async (req, res) => {
    const date = await resolveDate(req, res)
    if (!date) return
    const slate = await cached(`slate:${date}`, () => store.getSlate(date))
    if (!slate) return res.status(404).json({ error: 'not_found', date })
    res.set('Cache-Control', 'public, max-age=30')
      .json(slate.sports.map((s) => ({ key: s.key, name: s.name, icon: s.icon, count: s.count })))
  }))

  app.get('/api/stats', route(async (_req, res) => {
    const { slates } = await loadRetained()
    res.set('Cache-Control', 'public, max-age=30').json(computeStats(slates))
  }))

  app.get('/api/assistant', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ configured: assistant.configured, model: assistant.configured ? assistant.model : null })
  })

  // Model calls are slow and metered: a tighter per-IP limit and a small JSON body.
  const assistantLimit = rateLimit({
    windowMs: 60_000, limit: assistantRatePerMin, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many questions. Wait a minute and try again.' }),
  })
  app.post('/api/assistant', assistantLimit, express.json({ limit: '64kb' }), route(async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const { messages, error } = validateConversation(req.body?.messages)
    if (error) return res.status(400).json({ error: 'invalid_request', message: error })
    const { date, error: dateError } = parseDateParam(req.body?.date ?? undefined)
    if (dateError) return res.status(400).json({ error: 'invalid_request', message: 'date must be YYYY-MM-DD' })
    const focusId = typeof req.body?.focusId === 'string' && req.body.focusId.length <= 200 ? req.body.focusId : undefined
    if (!assistant.configured) return res.status(503).json({ error: 'assistant_not_configured' })

    const { dates, slates } = await loadRetained()
    const day = date ?? dates[0]
    const slate = day ? slates.find((s) => s.slateDate === day) ?? null : null
    try {
      const out = await assistant.reply({ messages, slate, stats: computeStats(slates), focusId, slip: req.body?.slip })
      res.json({ ...out, slateDate: slate?.slateDate ?? null })
    } catch (e) {
      if (!(e instanceof AssistantError)) throw e
      res.status(e.status).json({ error: e.code })
    }
  }))

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }))

  if (distDir && existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: '1h', index: false }))
    // SPA fallback for non-API GETs (Express 5 dropped the bare '*' route).
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) return res.sendFile(join(distDir, 'index.html'))
      next()
    })
  }

  // Central error handler: log the detail, return a stable shape.
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_request', message: 'body must be valid JSON' })
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'payload_too_large' })
    log('error', 'request_failed', { path: req.path, error: err.message })
    res.status(500).json({ error: 'internal_error' })
  })

  app.locals.clearCache = () => cache.clear()
  return app
}
