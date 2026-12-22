// Browser crash reports (technical debt, iteration 68): the web app posts an error it caught
// (a page that failed to render, an uncaught error or rejection, a page whose code could not
// load) to POST /api/client-errors, and the server writes one structured `client_error` line,
// so crashes in users' browsers reach the server log. Reports are rate limited per client,
// small, and cut to known fields; URLs keep their path only, so query strings (which can hold
// a search or a token) and anything after # are dropped.

/** The kinds of report the web app sends. */
export const CLIENT_ERROR_KINDS = /** @type {const} */ (['render', 'error', 'rejection', 'chunk'])
/** @typedef {typeof CLIENT_ERROR_KINDS[number]} ClientErrorKind */

const MAX = { message: 500, name: 100, stack: 4000, componentStack: 4000, page: 200, release: 64 }

/** A string field cut to its limit, or null. @param {unknown} v @param {number} max */
const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/**
 * Query strings and fragments out of every URL in a text (stack frames name script URLs).
 * @param {string} s
 */
export const stripQueries = (s) => s.replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, '$1')

/**
 * A report as logged, or { error } naming the first bad field.
 * @param {unknown} body
 * @returns {{ report: { kind: ClientErrorKind, message: string, name: string | null, stack: string | null,
 *   componentStack: string | null, page: string | null, release: string | null } } | { error: string }}
 */
export function checkClientError(body) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? /** @type {Record<string, unknown>} */ (body) : null
  if (!b) return { error: 'the body must be a JSON object' }
  const kind = CLIENT_ERROR_KINDS.find((k) => k === b.kind)
  if (!kind) return { error: `kind must be one of ${CLIENT_ERROR_KINDS.join(', ')}` }
  const message = text(b.message, MAX.message)
  if (!message) return { error: 'message is required' }
  const page = text(b.page, MAX.page)
  return {
    report: {
      kind,
      message: stripQueries(message),
      name: text(b.name, MAX.name),
      stack: (() => { const s = text(b.stack, MAX.stack); return s && stripQueries(s) })(),
      componentStack: text(b.componentStack, MAX.componentStack),
      // A path only: "/predictions", never "?q=…" or "#…".
      page: page && page.startsWith('/') ? page.split(/[?#]/)[0] ?? null : null,
      release: text(b.release, MAX.release),
    },
  }
}
