/**
 * The one structured logger for the API, the pipeline library and the browser.
 *
 * Every line is one JSON object, `{ level, msg, time, ...fields }`, so a log search can filter
 * on any field (requestId, userId, source, task). Before this, the server had JSON lines but the
 * pipeline library (sources, odds API, Redis) printed free text with `console.*`, which on Vercel
 * (in-process fetch) landed in the same log as unsearchable prose.
 *
 *   - Levels: debug < info < warn < error. LOG_LEVEL (default info) drops the lower ones.
 *   - LOG_FORMAT=pretty prints `LEVEL msg key=value` for a person at a terminal; it is the
 *     default when stdout is a TTY, and LOG_FORMAT=json forces JSON there (iteration 74).
 *   - Fields whose name looks secret (password, token, secret, authorization, cookie, apiKey,
 *     ...) are written as "[redacted]", at any depth, so a careless field never leaks one.
 *   - An Error anywhere in the fields becomes { name, message, code? } (never its stack in
 *     production, where a stack can carry file paths and data).
 *
 * No Node imports: shared/ is also bundled for the browser.
 */

export const LEVELS = /** @type {const} */ (['debug', 'info', 'warn', 'error'])
/** @typedef {'debug' | 'info' | 'warn' | 'error'} Level */
/** @typedef {(level: Level | string, msg: string, fields?: Record<string, unknown>) => void} LogFn */

// Matched at the end of the name: `csrfToken`, `apiKey` and `password` are secret; counters such
// as `tokens` or `promptTokens`, and lists such as `keys`, are not.
const SECRET_KEY = /(pass(word|wd)?|secret|token|authori[sz]ation|cookies?|credentials?|api[-_]?key|private[-_]?key|mfa[-_]?key|session[-_]?id)$/i
export const REDACTED = '[redacted]'
const MAX_DEPTH = 6

/** A field name that should never be written as is. */
export const isSecretKey = (/** @type {string} */ key) => SECRET_KEY.test(key)

/**
 * A copy of `value` safe to log: secrets redacted, Errors flattened, cycles and deep nesting cut.
 * @param {unknown} value
 * @param {{ stack?: boolean }} [opts]
 * @returns {unknown}
 */
export function sanitize(value, { stack = false } = {}) {
  const seen = new WeakSet()
  /** @type {(v: unknown, depth: number) => unknown} */
  const walk = (v, depth) => {
    if (v instanceof Error) {
      const code = /** @type {{ code?: unknown }} */ (v).code
      return { name: v.name, message: v.message, ...(code !== undefined ? { code } : {}), ...(stack && v.stack ? { stack: v.stack } : {}) }
    }
    if (typeof v === 'bigint') return v.toString()
    if (v == null || typeof v !== 'object') return v
    if (seen.has(v)) return '[circular]'
    if (depth >= MAX_DEPTH) return '[truncated]'
    seen.add(v)
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1))
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const [k, x] of Object.entries(v)) out[k] = isSecretKey(k) ? REDACTED : walk(x, depth + 1)
    return out
  }
  return walk(value, 0)
}

/**
 * The line's object: the envelope first, then the fields, minus any field named like the
 * envelope, so a field called level, msg or time cannot forge it.
 * @param {Level} level @param {string} msg @param {string} time @param {Record<string, unknown>} fields
 */
const envelope = (level, msg, time, fields) => {
  const { level: _l, msg: _m, time: _t, ...rest } = fields
  return { level, msg, time, ...rest }
}

/** @param {unknown} v */
const pretty = (v) => (typeof v === 'string' ? (/\s/.test(v) ? JSON.stringify(v) : v) : JSON.stringify(v))

/**
 * @param {{
 *   level?: string,
 *   format?: 'json' | 'pretty',
 *   bindings?: Record<string, unknown>,
 *   stack?: boolean,
 *   write?: (level: Level, line: string) => void,
 *   now?: () => Date,
 * }} [options]
 *   `write` gets each finished line; the default sends errors to stderr (console.error) and
 *   everything else to stdout (console.log), as the server always has.
 * @returns {LogFn & { child: (bindings: Record<string, unknown>) => LogFn, level: Level }}
 */
export function createLogger({
  level = 'info',
  format = 'json',
  bindings = {},
  stack = false,
  // eslint-disable-next-line no-console -- the logger's sink is the console
  write = (lvl, line) => (lvl === 'error' ? console.error(line) : console.log(line)),
  now = () => new Date(),
} = {}) {
  const min = Math.max(0, LEVELS.indexOf(/** @type {Level} */ (String(level).toLowerCase())))
  const threshold = LEVELS[min]
  /** @param {Record<string, unknown>} bound */
  const make = (bound) => {
    /** @type {LogFn} */
    const log = (lvl, msg, fields = {}) => {
      const i = LEVELS.indexOf(/** @type {Level} */ (lvl))
      const l = i < 0 ? 'info' : LEVELS[i]
      if (LEVELS.indexOf(l) < min) return
      const safe = /** @type {Record<string, unknown>} */ (sanitize({ ...bound, ...fields }, { stack }))
      const line = format === 'pretty'
        ? [l.toUpperCase().padEnd(5), msg, ...Object.entries(safe).map(([k, v]) => `${k}=${pretty(v)}`)].join(' ')
        : JSON.stringify(envelope(l, msg, now().toISOString(), safe))
      write(l, line)
    }
    return log
  }
  const root = /** @type {LogFn & { child: (b: Record<string, unknown>) => LogFn, level: Level }} */ (make(bindings))
  root.child = (b) => make({ ...bindings, ...b })
  root.level = threshold
  return root
}

/**
 * The process-wide logger, configured from the environment (LOG_LEVEL, LOG_FORMAT, NODE_ENV).
 * In the browser `process` does not exist and the defaults apply.
 */
const env = typeof process !== 'undefined' && process.env ? process.env : {}
/**
 * The line format: LOG_FORMAT when set ('pretty' or 'json'); otherwise pretty for a person at a
 * terminal (stdout is a TTY: a script run by hand) and JSON everywhere else (servers, CI, Vercel,
 * pipes), so a log collector always gets JSON (iteration 74).
 * @param {Record<string, string | undefined>} e @param {boolean} tty
 * @returns {'json' | 'pretty'}
 */
export const logFormat = (e, tty) => {
  const f = String(e.LOG_FORMAT ?? '').trim()
  return f === 'pretty' || f === 'json' ? f : tty ? 'pretty' : 'json'
}
const tty = typeof process !== 'undefined' && Boolean(process.stdout?.isTTY)
export const logger = createLogger({
  level: env.LOG_LEVEL || 'info',
  format: logFormat(env, tty),
  stack: env.NODE_ENV !== 'production',
})
