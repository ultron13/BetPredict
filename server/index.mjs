#!/usr/bin/env node
/**
 * Process entry for the BetPredict API (see server/app.mjs for the routes).
 * Env: PORT (3001), REDIS_URL, CORS_ORIGIN (comma-separated; default * in development, none in production),
 *      RATE_LIMIT_PER_MIN (120), TRUST_PROXY (off; 1 behind one reverse proxy),
 *      OPENROUTER_API_KEY, OPENROUTER_MODEL, APP_URL, ASSISTANT_RATE_PER_MIN (10),
 *      AUTO_UPDATE_MINUTES (60; 0 = off: fetch/settle on a schedule, see server/auto-update.mjs).
 * Every value is checked first (server/config.mjs); a bad one stops startup with exit code 1.
 */
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { createApp } from './app.mjs'
import { loadServerConfig } from './config.mjs'
import { assistantFromEnv } from './assistant.mjs'
import { createRefresher } from './refresh.mjs'
import { createAutoUpdater } from './auto-update.mjs'
import * as store from '../scripts/lib/store.mjs'
import { redisRateStore } from './rate-store.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENV_FILE = join(ROOT, '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const log = (level, msg, extra = {}) => console[level === 'error' ? 'error' : 'log'](JSON.stringify({ level, msg, time: new Date().toISOString(), ...extra }))

const { config, errors, warnings } = loadServerConfig(process.env)
for (const w of warnings) log('warn', 'config_warning', { detail: w })
if (errors.length) {
  for (const e of errors) log('error', 'config_invalid', { detail: e })
  process.exit(1)
}
const PORT = config.port
// A finished refresh clears the API's slate cache, so new data shows at once.
let clearCache = () => {}
const refresher = createRefresher({ log, onDone: () => clearCache() })
const autoUpdater = createAutoUpdater({ refresher, store, minutes: config.autoUpdateMinutes, log })
const app = createApp({
  log,
  assistant: assistantFromEnv(process.env, { log }),
  refresher,
  autoUpdater,
  assistantRatePerMin: config.assistantRatePerMin,
  distDir: join(ROOT, 'dist'),
  dataDir: join(ROOT, 'public', 'data'),
  // Production: no cross-origin readers unless CORS_ORIGIN names them (B-17).
  corsOrigin: config.corsOrigin,
  rateLimitPerMin: config.rateLimitPerMin,
  // Limits counted in Redis, shared by every API process on it (B-29); per process if Redis fails.
  rateLimitStore: (name) => redisRateStore({ getClient: store.getClient, prefix: `rl:${name}:`, log }),
  trustProxy: config.trustProxy,
  // Session cookies are Secure in production (HTTPS); plain http on localhost in development.
  secureCookie: config.secureCookie,
  // One JSON line per API request; GET /api/metrics when METRICS_TOKEN is set.
  accessLog: true,
  metricsToken: config.metricsToken,
  // Two-step sign-in for any account, admins first (B-31-b-1); off without MFA_KEY.
  mfaKey: config.mfaKey,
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
