// RFC 7807 / RFC 9457 problem documents, the parts both sides need (iteration 73). The server
// (server/problem.mjs) turns every /api error into one; the web client reads one here.
//
// A problem from this API carries the standard members (`type`, `title`, `status`, `detail`,
// `instance`) and, as extension members, the legacy `error` (the code) and `message`, plus
// `requestId`. Clients read the standard members first: `type` names the error and `detail`
// is the readable message. The legacy members are the fallback, so a body from before problem
// documents (or from a proxy that sends `{ error }`) still reads the same.

/** The prefix of a problem `type` that names one of this API's error codes. */
export const PROBLEM_URN = 'urn:betpredict:problem:'

/** A problem's `type` URI for an error code ('about:blank' when there is none, as RFC 9457 §4.2.1). */
export const problemType = (/** @type {unknown} */ code) =>
  typeof code === 'string' && /^[a-z0-9_]+$/.test(code) ? `${PROBLEM_URN}${code}` : 'about:blank'

/**
 * @typedef {{ code: string | null, message: string | null, type: string | null, requestId: string | null }} Problem
 */

/** @param {unknown} v */
const text = (v) => (typeof v === 'string' && v.trim() ? v : null)

/**
 * What an error body says: its code (from `type`, else `error`), its readable message (`detail`,
 * else `message`), its `type` and the request id. Every member is null when the body does not
 * carry it, and for a body that is not an object.
 * @param {unknown} body
 * @returns {Problem}
 */
export function readProblem(body) {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return { code: null, message: null, type: null, requestId: null }
  const b = /** @type {Record<string, unknown>} */ (body)
  const type = text(b.type)
  const fromType = type && type.startsWith(PROBLEM_URN) ? type.slice(PROBLEM_URN.length) : null
  return {
    code: fromType || text(b.error),
    message: text(b.detail) ?? text(b.message),
    type,
    requestId: text(b.requestId),
  }
}
