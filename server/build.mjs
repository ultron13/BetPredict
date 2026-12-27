// Builds the API app from environment settings, for both ways BetPredict runs (V-1):
//   - 'server': the long-running process (server/index.mjs: Docker, docker-compose, local).
//     It serves the built front end, spawns refresh steps and runs the hourly auto-updater.
//   - 'vercel': one Vercel Function (api/index.mjs). Vercel serves the front end from dist/,
//     so the app serves only /api. No timers, child processes or listeners start here: the
//     scheduled work moves to protected endpoints (docs/vercel/PLAN.md V-2 to V-6).
// Building never listens, never registers signal handlers and never starts a timer: the
// caller decides (server/index.mjs listens and starts the updater after this returns).
import { LEGAL_PUBLISHED, TERMS_VERSION } from '../shared/pages.mjs'
import { join } from 'node:path'
import { createApp } from './app.mjs'
import { loadServerConfig } from './config.mjs'
import { assistantFromEnv } from './assistant.mjs'
import { createRefresher, IN_PROCESS_STEPS } from './refresh.mjs'
import { stepRunner, CRON_TASKS, CRON_TASKS_DEFERRED } from './cron.mjs'
import { createAutoUpdater } from './auto-update.mjs'
import * as defaultStore from '../scripts/lib/store.mjs'
import { redisRateStore } from './rate-store.mjs'
import { redisIdempotencyStore } from './idempotency.mjs'
import { logger } from '../shared/logger.mjs'

// The process-wide structured logger (shared/logger.mjs): JSON lines, LOG_LEVEL, secrets redacted.
export const defaultLog = logger

/**
 * @param {{ env: Record<string, string | undefined>, root: string, runtime: 'server' | 'vercel',
 *   log?: typeof defaultLog, store?: typeof defaultStore, makeRefresher?: typeof createRefresher }} options
 * @returns {{ app: ReturnType<typeof createApp> | null, config: ReturnType<typeof loadServerConfig>['config'],
 *   errors: string[], warnings: string[], refresher: ReturnType<typeof createRefresher> | null,
 *   autoUpdater: ReturnType<typeof createAutoUpdater> | null }}
 *   `app` is null when the settings are invalid; `errors` then says why.
 */
export function buildApp({ env, root, runtime, log = defaultLog, store = defaultStore, makeRefresher = createRefresher }) {
  const { config, errors, warnings } = loadServerConfig(env)
  if (errors.length) return { app: null, config, errors, warnings, refresher: null, autoUpdater: null }

  const server = runtime === 'server'
  // A finished refresh clears the API's slate cache, so new data shows at once.
  let clearCache = () => {}
  const refresher = server ? makeRefresher({ log, onDone: () => clearCache() }) : null
  // The scheduled endpoints' runner (V-4). The container route spawns the steps, as the admin
  // refresh does. On Vercel they run in this process (V-3); that refresher is not given to the
  // admin console, whose "Refresh now" would outlive the response there.
  const cronRefresher = refresher ?? makeRefresher({ log, steps: IN_PROCESS_STEPS, onDone: () => clearCache() })
  const autoUpdater = refresher ? createAutoUpdater({ refresher, store, minutes: config.autoUpdateMinutes, log }) : null
  const app = createApp({
    log,
    assistant: assistantFromEnv(env, { log }),
    refresher,
    autoUpdater,
    assistantRatePerMin: config.assistantRatePerMin,
    // On Vercel the CDN serves dist/ (express.static is ignored there, FACTS.md).
    ...(server ? { distDir: join(root, 'dist'), dataDir: join(root, 'public', 'data') } : {}),
    // Production: no cross-origin readers unless CORS_ORIGIN names them (B-17).
    corsOrigin: config.corsOrigin,
    rateLimitPerMin: config.rateLimitPerMin,
    // Bot protection on the public prediction reads (BOT_GUARD, BOT_BURST_LIMIT; server/bot-guard.mjs).
    botGuardMode: config.botGuardMode,
    burstLimit: config.burstLimit,
    // Limits counted in Redis, shared by every API process or function instance (B-29).
    rateLimitStore: (name) => redisRateStore({ getClient: store.getClient, prefix: `rl:${name}:`, log }),
    // Idempotency-Key records shared by every instance (server/idempotency.mjs).
    idempotencyStore: redisIdempotencyStore({ getClient: store.getClient, log }),
    trustProxy: config.trustProxy,
    // Session cookies are Secure in production (HTTPS); plain http on localhost in development.
    secureCookie: config.secureCookie,
    // One JSON line per API request; GET /api/metrics when METRICS_TOKEN is set.
    accessLog: true,
    metricsToken: config.metricsToken,
    // Two-step sign-in for any account, admins first (B-31-b-1); off without MFA_KEY.
    mfaKey: config.mfaKey,
    // Admins must have it on to use /api/admin (ADMIN_REQUIRE_MFA=1); off for now (owner, 2026-12-12).
    adminRequireMfa: config.adminRequireMfa,
    // Nobody is asked to accept the terms until they are published (docs/LEGAL_PAGES.md).
    termsVersion: LEGAL_PUBLISHED ? TERMS_VERSION : null,
    pushNotices: config.pushNotices,
    ...(config.siteUrl ? { siteUrl: config.siteUrl } : {}),
    // /api/cron/* with CRON_SECRET; without a secret the routes answer 503.
    cron: { secret: config.cronSecret, runStep: stepRunner(cronRefresher), tasks: server ? CRON_TASKS : CRON_TASKS_DEFERRED },
  })
  clearCache = () => app.locals.clearCache()
  return { app, config, errors, warnings, refresher, autoUpdater }
}
