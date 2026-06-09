#!/usr/bin/env node
/**
 * BetPredict API — serves prediction slates, history and accuracy stats live from
 * Redis, plus the built frontend (SPA). Designed to sit behind a load balancer.
 *
 *   GET /api/health        liveness + Redis connectivity
 *   GET /api/dates         retained dates (last ~31d) with W/L counts
 *   GET /api/slate?date=   slate for a date (defaults to the most recent)
 *   GET /api/stats         accuracy aggregates (overall / per-source / per-sport)
 *   GET /api/sports?date=  lightweight sport list + counts for a date
 *
 * Env: PORT (3001), REDIS_URL, CORS_ORIGIN (comma-separated; default *).
 */
import express from 'express'
import helmet from 'helmet'
import compression from 'compression'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { getClient, getSlate, listDates } from '../scripts/lib/store.mjs'
import { computeStats } from '../scripts/lib/stats.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const DIST = join(ROOT, 'dist')
const ENV_FILE = join(ROOT, '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const PORT = Number(process.env.PORT) || 3001
const CORS_ORIGIN = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : '*'

// ---- tiny in-process cache so bursts of traffic don't re-scan Redis ----
const CACHE_TTL = 15_000
const cache = new Map()
async function cached(key, fn) {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.t < CACHE_TTL) return hit.v
  const v = await fn()
  cache.set(key, { v, t: Date.now() })
  return v
}

// Load every retained slate once (cached) for dates/stats endpoints.
async function loadRetained() {
  return cached('retained', async () => {
    const dates = await listDates()
    const slates = []
    for (const d of dates) {
      const s = await getSlate(d)
      if (s) slates.push(s)
    }
    return { dates, slates }
  })
}

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1) // correct client IPs behind a proxy/LB
app.use(helmet())
app.use(compression())
app.use(cors({ origin: CORS_ORIGIN }))
app.use('/api', rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false }))

const asyncRoute = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error('[api]', req.path, e.message)
  res.status(500).json({ error: 'internal_error' })
})

app.get('/api/health', asyncRoute(async (_req, res) => {
  let redis = false
  try { redis = (await (await getClient()).ping()) === 'PONG' } catch { /* down */ }
  res.status(redis ? 200 : 503).json({ status: redis ? 'ok' : 'degraded', redis, time: new Date().toISOString() })
}))

app.get('/api/dates', asyncRoute(async (_req, res) => {
  const { slates } = await loadRetained()
  const index = slates.map((slate) => {
    const ms = slate.sports.flatMap((s) => s.matches)
    const won = ms.filter((m) => m.result?.status === 'won').length
    const lost = ms.filter((m) => m.result?.status === 'lost').length
    return { date: slate.slateDate, total: ms.length, settled: won + lost, won, lost }
  }).sort((a, b) => b.date.localeCompare(a.date))
  res.set('Cache-Control', 'public, max-age=30').json(index)
}))

app.get('/api/slate', asyncRoute(async (req, res) => {
  const dates = await listDates()
  const date = req.query.date || dates[0]
  if (!date) return res.status(404).json({ error: 'no_slates' })
  const slate = await getSlate(date)
  if (!slate) return res.status(404).json({ error: 'not_found', date })
  res.set('Cache-Control', 'public, max-age=30').json(slate)
}))

app.get('/api/sports', asyncRoute(async (req, res) => {
  const dates = await listDates()
  const date = req.query.date || dates[0]
  const slate = date && (await getSlate(date))
  if (!slate) return res.status(404).json({ error: 'not_found' })
  res.json(slate.sports.map((s) => ({ key: s.key, name: s.name, icon: s.icon, count: s.count })))
}))

app.get('/api/stats', asyncRoute(async (_req, res) => {
  const { slates } = await loadRetained()
  res.set('Cache-Control', 'public, max-age=30').json(computeStats(slates))
}))

// ---- serve the built SPA (if present) ----
if (existsSync(DIST)) {
  app.use(express.static(DIST))
  // SPA fallback for non-API GETs (Express 5 dropped the bare '*' route).
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) return res.sendFile(join(DIST, 'index.html'))
    next()
  })
}

const server = app.listen(PORT, () => console.log(`[api] listening on :${PORT}`))

// graceful shutdown
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(`[api] ${sig} received, shutting down`)
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(1), 5000).unref()
  })
}
