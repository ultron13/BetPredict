// Structured logs for the pipeline steps (iteration 74). fetch-predictions.mjs and settle.mjs
// also run inside the API on Vercel (server/refresh.mjs IN_PROCESS_STEPS), where their free-text
// `console` lines landed among the API's JSON lines and could not be searched by field.
//
// `stepLog(step)` keeps the console-like calls the scripts make (`log`, `warn`, `error`, text
// first) and writes each as one line of the shared logger (shared/logger.mjs): `msg` is the
// text without its "[step] " prefix, `step` names the step, and an optional fields object
// carries the values a search or an alert needs (`settled`, `matches`, `source`, ...). In a
// terminal the logger prints them readably (LOG_FORMAT=pretty, the default on a TTY).
import { logger } from '../../shared/logger.mjs'

/**
 * @typedef {{ log(text: string, fields?: Record<string, unknown>): void,
 *   warn(text: string, fields?: Record<string, unknown>): void,
 *   error(text: string, fields?: Record<string, unknown>): void }} StepLog
 */

/**
 * @param {string} step the pipeline step, e.g. 'fetch' or 'settle'
 * @param {import('../../shared/logger.mjs').LogFn} [log]
 * @returns {StepLog}
 */
export function stepLog(step, log = logger) {
  /** @param {string} level */
  const write = (level) => (/** @type {string} */ text, /** @type {Record<string, unknown>} */ fields = {}) => {
    // "[fetch] wrote x" -> msg "wrote x", step "fetch". A line tagged with another step
    // ("[model] ..." inside fetch) keeps that tag as its step.
    const m = /^\[([a-z][\w-]*)\]\s*/i.exec(String(text))
    log(level, m ? String(text).slice(m[0].length) : String(text), { step: m ? m[1] : step, ...fields })
  }
  return { log: write('info'), warn: write('warn'), error: write('error') }
}
