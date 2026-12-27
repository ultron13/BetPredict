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
import { buildApp, defaultLog as log } from './build.mjs'
import * as store from '../scripts/lib/store.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENV_FILE = join(ROOT, '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

// Every setting is checked first (server/config.mjs); a bad one stops startup with exit code 1.
const { app, config, errors, warnings, autoUpdater } = buildApp({ env: process.env, root: ROOT, runtime: 'server', log, store })
for (const w of warnings) log('warn', 'config_warning', { detail: w })
if (errors.length || !app) {
  for (const e of errors) log('error', 'config_invalid', { detail: e })
  process.exit(1)
}
const PORT = config.port

const server = app.listen(PORT, () => {
  log('info', 'server_listening', { port: PORT })
  autoUpdater?.start() // always built for runtime 'server'
  // Notices to phones, which Vercel's schedule sends there (iteration 151); not where updates run elsewhere.
  if (config.autoUpdateMinutes > 0) setInterval(() => { app.locals.sendNotices().catch((/** @type {Error} */ e) => log('error', 'push_notices_failed', { error: e.message })) }, 15 * 60_000).unref()
})
server.requestTimeout = 15_000
server.headersTimeout = 10_000

// Graceful shutdown: stop accepting connections, drain, close Redis, exit.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    log('info', 'server_shutdown', { signal: sig })
    autoUpdater?.stop()
    server.close(async () => {
      await store.close().catch(() => {})
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 5000).unref()
  })
}
