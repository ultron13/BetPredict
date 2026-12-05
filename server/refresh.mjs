// Manual "Refresh now" from the admin console (ADM-04): runs the daily fetch as a child
// process, so its Redis connection and its shutdown never touch the API's. One run at a
// time; the admin route adds a rate limit on top.
import { spawn as nodeSpawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'fetch-predictions.mjs')

export function createRefresher({ spawn = nodeSpawn, command = process.execPath, args = [SCRIPT], log = () => {}, now = () => new Date() } = {}) {
  let current = null
  let last = null
  return {
    /** The run in progress, or null. */
    running: () => current,
    /** The last finished run: { startedAt, endedAt, exitCode }. */
    last: () => last,
    /** Starts a run; returns it, or null when one is already running. */
    start(by) {
      if (current) return null
      const startedAt = now().toISOString()
      const child = spawn(command, args, { stdio: 'ignore', env: process.env })
      current = { startedAt, by: by ?? null, pid: child.pid ?? null }
      log('info', 'refresh_started', { by, pid: child.pid })
      const done = (exitCode, error) => {
        if (!current) return
        last = { startedAt, endedAt: now().toISOString(), exitCode, ...(error ? { error } : {}) }
        current = null
        log(exitCode === 0 ? 'info' : 'error', 'refresh_finished', { exitCode, error })
      }
      child.on('exit', (code) => done(code ?? -1))
      child.on('error', (e) => done(-1, e.message))
      return current
    },
  }
}
