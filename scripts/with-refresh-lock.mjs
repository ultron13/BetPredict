#!/usr/bin/env node
// Runs a command while holding the shared `lock:refresh` (iteration 84, code review F9), so the
// host cron script (scripts/daily-update.sh) never builds or settles slates beside the API's
// automatic updater, a scheduled run or an admin refresh: each saves a slate whole, and the
// later write dropped the other's results or tips.
//
//   node scripts/with-refresh-lock.mjs -- <command> [args...]
//
// While another process holds the lock it waits (REFRESH_LOCK_WAIT_MIN minutes, default 20),
// then gives up with exit code 75 (EX_TEMPFAIL) and runs nothing. The lock lasts as long as the
// API's (server/auto-update.mjs REFRESH_LOCK_TTL_MS) and is released when the command exits.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const LOCK_NAME = 'refresh'
export const LOCK_TTL_MS = 30 * 60_000
export const POLL_MS = 15_000
export const EXIT_LOCKED = 75

/**
 * @param {{ acquire: (owner: string) => Promise<boolean>, release: (owner: string) => Promise<unknown>,
 *   run: () => Promise<number>, waitMs?: number, pollMs?: number, sleep?: (ms: number) => Promise<unknown>,
 *   now?: () => number, log?: (msg: string) => void }} deps
 * @returns {Promise<number>} the command's exit code, or EXIT_LOCKED when the lock never came free
 */
export async function withRefreshLock({ acquire, release, run, waitMs = 20 * 60_000, pollMs = POLL_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, log = () => {} }) {
  const owner = randomUUID()
  const until = now() + waitMs
  let waited = false
  for (;;) {
    let got
    try {
      got = await acquire(owner)
    } catch (e) {
      // Redis unreachable: no other process can be saving slates to it either, and the steps
      // still write their local snapshot files (fetch-predictions.mjs logs a failed save), as
      // the cron script did before the lock. Run without it.
      log(`[lock] could not reach Redis for lock:${LOCK_NAME} (${/** @type {Error} */ (e).message}); running without the lock`)
      return run()
    }
    if (got) break
    if (now() >= until) {
      log(`[lock] another refresh still holds lock:${LOCK_NAME}; gave up after ${Math.round(waitMs / 60_000)} min, nothing run`)
      return EXIT_LOCKED
    }
    if (!waited) log(`[lock] another refresh holds lock:${LOCK_NAME}; waiting for it`)
    waited = true
    await sleep(pollMs)
  }
  try {
    return await run()
  } finally {
    await release(owner).catch((/** @type {Error} */ e) => log(`[lock] could not release lock:${LOCK_NAME}: ${e.message}`))
  }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const envFile = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
  if (existsSync(envFile)) process.loadEnvFile(envFile)
  const sep = process.argv.indexOf('--')
  const [cmd, ...args] = sep >= 0 ? process.argv.slice(sep + 1) : []
  if (!cmd) { console.error('usage: node scripts/with-refresh-lock.mjs -- <command> [args...]'); process.exit(2) }
  const store = await import('./lib/store.mjs')
  const waitMin = Number(process.env.REFRESH_LOCK_WAIT_MIN ?? 20)
  const code = await withRefreshLock({
    acquire: (owner) => store.acquireLock(LOCK_NAME, owner, LOCK_TTL_MS),
    release: (owner) => store.releaseLock(LOCK_NAME, owner),
    run: () => new Promise((resolve) => {
      const child = spawn(cmd, args, { stdio: 'inherit' })
      child.on('error', (e) => { console.error(`[lock] ${cmd}: ${e.message}`); resolve(127) })
      child.on('exit', (c, signal) => resolve(c ?? (signal ? 128 : 1)))
    }),
    waitMs: Number.isFinite(waitMin) && waitMin >= 0 ? waitMin * 60_000 : 20 * 60_000,
    log: (m) => console.log(m),
  })
  await store.close()
  process.exit(code)
}
/* v8 ignore stop */
