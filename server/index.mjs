#!/usr/bin/env node
/**
 * Process entry for the BetPredict API (see server/app.mjs for the routes).
 * Env: PORT (3001), REDIS_URL, CORS_ORIGIN (comma-separated; default *),
 *      RATE_LIMIT_PER_MIN (120).
 */
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { createApp } from './app.mjs'
import { close as closeStore } from '../scripts/lib/store.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENV_FILE = join(ROOT, '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const PORT = Number(process.env.PORT) || 3001
const app = createApp({
  distDir: join(ROOT, 'dist'),
  corsOrigin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()) : '*',
  rateLimitPerMin: Number(process.env.RATE_LIMIT_PER_MIN) || 120,
})

const server = app.listen(PORT, () => console.log(`[api] listening on :${PORT}`))
server.requestTimeout = 15_000
server.headersTimeout = 10_000

// Graceful shutdown: stop accepting connections, drain, close Redis, exit.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(`[api] ${sig} received, shutting down`)
    server.close(async () => {
      await closeStore().catch(() => {})
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 5000).unref()
  })
}
