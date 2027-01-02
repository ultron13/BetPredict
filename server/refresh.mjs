// Data refresh from the API process: the admin console's "Refresh now" (ADM-04) and the
// automatic updater (server/auto-update.mjs). In the container route each step runs as a child
// process, so its Redis connection and its shutdown never touch the API's. On Vercel, which
// cannot spawn processes, the steps run in process instead (IN_PROCESS_STEPS). One run at a
// time per process; the admin route adds a rate limit on top.
//
// A run is a list of steps, by default fetch then settle: a fetch alone never grades
// anything, so before 2026-12-07 a manual refresh left every finished match pending.
import { spawn as nodeSpawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { logger } from '../shared/logger.mjs'

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts')
/** @type {Record<string, Step>} */
export const STEPS = {
  fetch: [join(SCRIPTS, 'fetch-predictions.mjs')],
  settle: [join(SCRIPTS, 'settle.mjs')],
  // Small enough for this process, and it had no step here at all until iteration 212.
  accounts: () => IN_PROCESS_STEPS.accounts(),
}
export const FULL_RUN = ['fetch', 'settle']

// The same steps called in this process, for Vercel, where a function cannot spawn the
// scripts (V-3) and the filesystem is read-only, so they write no snapshot files (V-7). The Redis client is shared with the API, so neither step may close it, and a
// fetch whose slate was not saved fails instead of passing. The scripts are imported on first
// use, so the API does not load the pipeline until a run needs it.
const keepOpen = async () => {}
export const IN_PROCESS_STEPS = {
  fetch: async () => {
    const { run } = await import('../scripts/fetch-predictions.mjs')
    await run({ out: null, close: keepOpen, requireSave: true, deferSummaries: true })
  },
  // V-5: the AI summaries the fetch deferred, in batches that fit the time limit.
  summaries: async () => {
    const { fillSummaries } = await import('../scripts/fetch-predictions.mjs')
    await fillSummaries()
  },
  // V-12: the daily off-site copy of Redis into the private Blob store.
  backup: async () => {
    const [{ runBackup }, store] = await Promise.all([import('./backup.mjs'), import('../scripts/lib/store.mjs')])
    const { suspect } = await runBackup({ getClient: store.getClient, log: logger })
    return { suspect }
  },
  // Iteration 138: accounts nobody uses (off until the owner chooses the period).
  accounts: async () => {
    const [{ runUnusedAccounts }, { getDb }] = await Promise.all([import('./unused-accounts.mjs'), import('../scripts/lib/db.mjs')])
    await runUnusedAccounts({ getDb })
  },
  settle: async () => {
    const [{ run }, store, { getDb }] = await Promise.all([import('../scripts/settle.mjs'), import('../scripts/lib/store.mjs'), import('../scripts/lib/db.mjs')])
    // Iteration 72: the run records its own `settle` job, with its validation totals.
    await run({ dataDir: null, db: getDb, store: { getClient: store.getClient, getSlate: store.getSlate, listDates: store.listDates, saveSlate: store.saveSlate, saveLedgerDay: store.saveLedgerDay, closeStore: keepOpen } })
  },
}

/**
 * @typedef {string[] | (() => Promise<void | { suspect: boolean }>)} Step a child process's arguments, or a function run in this process
 * @typedef {{ exitCode: number, error?: string, suspect?: boolean }} StepOutcome `suspect`: a backup that lacks most accounts
 * @typedef {{ startedAt: string, endedAt: string, by: string | null, exitCode: number,
 *   steps: Array<{ name: string } & StepOutcome>, error?: string }} LastRun
 * @typedef {{ startedAt: string, by: string | null, pid: number | null, steps: string[], step?: string,
 *   done?: Promise<LastRun> }} CurrentRun
 * @typedef {{ pid?: number, on(event: string, listener: (value: unknown) => void): unknown }} Child
 * @typedef {(command: string, args: string[], options: { stdio: 'ignore', env: NodeJS.ProcessEnv }) => Child} SpawnFn
 * @typedef {ReturnType<typeof createRefresher>} Refresher
 */

/**
 * @param {{ spawn?: SpawnFn, command?: string, args?: string[] | null, steps?: Record<string, Step>,
 *   log?: import('../shared/logger.mjs').LogFn, now?: () => Date, onDone?: (last: LastRun) => void }} [options]
 */
export function createRefresher({
  spawn = nodeSpawn, command = process.execPath, args = null,
  steps = /** @type {Record<string, Step>} */ (STEPS),
  log = () => {}, now = () => new Date(), onDone = () => {},
} = {}) {
  /** @type {CurrentRun | null} */
  let current = null
  /** @type {LastRun | null} */
  let last = null

  // Left out without a word, such a step looked done: the daily account job on our own server did (iteration 212).
  /** @param {string} name @returns {Step} */
  const missing = (name) => () => Promise.reject(Object.assign(new Error(`this server has no step "${name}"`), { exitCode: -1 }))

  // One step: a function runs in this process (IN_PROCESS_STEPS), anything else is the
  // arguments of a child process. Resolves to { exitCode, error? }; never rejects.
  /** @type {(step: Step) => Promise<StepOutcome>} */
  const runStep = (step) => typeof step === 'function' ? runInProcess(step) : spawnStep(step)
  /** @type {(fn: () => Promise<void | { suspect: boolean }>) => Promise<StepOutcome>} */
  const runInProcess = async (fn) => {
    try {
      const out = (await fn()) || null
      return { exitCode: 0, ...(out?.suspect ? { suspect: true } : {}) }
    } catch (e) {
      return { exitCode: Number(/** @type {{ exitCode?: unknown } | null} */ (e)?.exitCode) || 1, error: e instanceof Error ? e.message : String(e) }
    }
  }
  /** @type {(stepArgs: string[]) => Promise<StepOutcome>} */
  const spawnStep = (stepArgs) => new Promise((resolve) => {
    /** @type {Child} */
    let child
    try {
      child = spawn(command, stepArgs, { stdio: 'ignore', env: process.env })
    } catch (e) {
      resolve({ exitCode: -1, error: /** @type {Error} */ (e).message })
      return
    }
    if (current) current.pid = child.pid ?? null
    let settled = false
    const done = (/** @type {number} */ exitCode, /** @type {string} */ error = '') => { if (!settled) { settled = true; resolve({ exitCode, ...(error ? { error } : {}) }) } }
    child.on('exit', (code) => done(/** @type {number | null} */ (code) ?? -1))
    child.on('error', (e) => done(-1, /** @type {Error} */ (e).message))
  })

  return {
    /** The run in progress, or null. */
    running: () => current,
    /** The last finished run: { startedAt, endedAt, exitCode, steps, by, error? }. */
    last: () => last,
    /**
     * Starts a run of `names` (default fetch then settle, or the single `args` command when
     * one was configured). Returns the run, or null when one is already running. The run
     * stops at the first failed step. `done` (on the returned run) resolves with `last`.
     * @param {string | null | undefined} by
     * @param {string[]} [names]
     * @returns {CurrentRun | null}
     */
    start(by, names = FULL_RUN) {
      if (current) return null
      /** @type {Array<[string, Step]>} */
      const plan = args ? [['custom', args]] : names.map((n) => [n, steps[n] ?? missing(n)])
      const startedAt = now().toISOString()
      current = { startedAt, by: by ?? null, pid: null, steps: plan.map(([n]) => n) }
      const run = current
      log('info', 'refresh_started', { by, steps: run.steps })
      const finished = (async () => {
        /** @type {LastRun['steps']} */
        const results = []
        /** @type {StepOutcome} */
        let outcome = { exitCode: 0 }
        for (const [name, stepArgs] of plan) {
          run.step = name
          outcome = await runStep(stepArgs)
          results.push({ name, ...outcome })
          if (outcome.exitCode !== 0) break
        }
        last = { startedAt, endedAt: now().toISOString(), by: by ?? null, exitCode: outcome.exitCode, steps: results, ...(outcome.error ? { error: outcome.error } : {}) }
        current = null
        log(outcome.exitCode === 0 ? 'info' : 'error', 'refresh_finished', { exitCode: outcome.exitCode, error: outcome.error, steps: results.map((r) => `${r.name}:${r.exitCode}`).join(' ') })
        const ended = last
        try { onDone(ended) } catch { /* a listener must not break the refresher */ }
        return ended
      })()
      Object.defineProperty(run, 'done', { value: finished, enumerable: false })
      return run
    },
  }
}
