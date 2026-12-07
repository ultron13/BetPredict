#!/usr/bin/env node
/**
 * Process entry for the BetPredict API (see server/app.mjs for the routes).
 * Env: PORT (3001), REDIS_URL, CORS_ORIGIN (comma-separated; default *),
 *      RATE_LIMIT_PER_MIN (120), TRUST_PROXY (off; 1 behind one reverse proxy),
 *      OPENROUTER_API_KEY, OPENROUTER_MODEL, APP_URL, ASSISTANT_RATE_PER_MIN (10),
 *      AUTO_UPDATE_MINUTES (60; 0 = off: fetch/settle on a schedule, see server/auto-update.mjs).
 */
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { createApp, parseTrustProxy } from './app.mjs'
import { assistantFromEnv } from './assistant.mjs'
import { createRefresher } from './refresh.mjs'
import { createAutoUpdater, autoUpdateMinutes } from './auto-update.mjs'
import * as store from '../scripts/lib/store.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENV_FILE = join(ROOT, '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const PORT = Number(process.env.PORT) || 3001
const log = (level, msg, extra = {}) => console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, msg, time: new Date().toISOString(), ...extra }))
// A finished refresh clears the API's slate cache, so new data shows at once.
let clearCache = () => {}
const refresher = createRefresher({ log, onDone: () => clearCache() })
const autoUpdater = createAutoUpdater({ refresher, store, minutes: autoUpdateMinutes(process.env), log })
const app = createApp({
  log,
  assistant: assistantFromEnv(process.env, { log }),
  refresher,
  autoUpdater,
  assistantRatePerMin: Number(process.env.ASSISTANT_RATE_PER_MIN) || 10,
  distDir: join(ROOT, 'dist'),
  corsOrigin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()) : '*',
  rateLimitPerMin: Number(process.env.RATE_LIMIT_PER_MIN) || 120,
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  // Session cookies are Secure in production (HTTPS); plain http on localhost in development.
  secureCookie: process.env.NODE_ENV === 'production' || process.env.SECURE_COOKIES === '1',
})

clearCache = () => app.locals.clearCache()

const server = app.listen(PORT, () => {
  console.log(`[api] listening on :${PORT}`)
  autoUpdater.start()
})
server.requestTimeout = 15_000
server.headersTimeout = 10_000

// Graceful shutdown: stop accepting connections, drain, close Redis, exit.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(`[api] ${sig} received, shutting down`)
    autoUpdater.stop()
    server.close(async () => {
      await store.close().catch(() => {})
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 5000).unref()
  })
}
