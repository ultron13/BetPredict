/**
 * RFC 7807 / RFC 9457 "Problem Details for HTTP APIs" for every /api error.
 *
 * Every error the API sends was already `{ error: '<code>', message?, ...extras }`. Instead of
 * rewriting ~80 call sites, one middleware (`problemDetails`) turns any JSON error body (one with
 * an `error` code) sent with a 4xx/5xx status into a problem document, `application/problem+json`:
 *
 *   { type: 'urn:betpredict:problem:<code>', title: <HTTP reason>, status: <number>,
 *     detail: <message>, instance: <request path>, requestId, error: <code>, message, ...extras }
 *
 * The legacy members (`error`, `message`, `field`, `current`, ...) stay as RFC extension
 * members, so any script that checks them keeps working. The web client reads the standard
 * members first (shared/problem.mjs readProblem: `type`, then `detail`) and falls back to the
 * legacy ones (iteration 73). A body that already carries a `type` is left alone.
 */
import { STATUS_CODES } from 'node:http'
import { PROBLEM_URN, problemType } from '../shared/problem.mjs'

export const PROBLEM_TYPE = 'application/problem+json'
// The URN and the code -> type mapping live in shared/ (iteration 73), so the web client reads
// `type` against the same prefix the server writes.
export { PROBLEM_URN, problemType }

/**
 * The problem document for an error body.
 * @param {number} status
 * @param {Record<string, unknown>} body the route's `{ error, message?, ... }`
 * @param {{ instance?: string, requestId?: string }} [ctx]
 * @returns {Record<string, unknown>}
 */
export function toProblem(status, body, { instance, requestId } = {}) {
  // The standard members are reserved: an extra named like one (e.g. a job's `status: 'error'`)
  // must not replace the HTTP status, so they are written last.
  const { error, message, type: _t, title: _ti, status: _s, detail: _d, instance: _i, ...extras } = body
  return {
    ...(requestId ? { requestId } : {}),
    ...extras,
    // RFC extension members kept for existing clients.
    ...(error !== undefined ? { error } : {}),
    ...(message !== undefined ? { message } : {}),
    type: problemType(error),
    title: STATUS_CODES[status] ?? 'Error',
    status,
    ...(typeof message === 'string' && message ? { detail: message } : {}),
    ...(instance ? { instance } : {}),
  }
}

/** True for a plain JSON object (not an array, not null). */
const isPlainObject = (/** @type {unknown} */ v) => v != null && typeof v === 'object' && !Array.isArray(v)

/**
 * Express middleware: error bodies sent with res.json become problem documents.
 * Mount it before any route (it only wraps res.json for this request).
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function problemDetails(req, res, next) {
  const json = res.json.bind(res)
  res.json = (body) => {
    // Only error envelopes (a string `error` code): a 503 health report ({ status: 'degraded' })
    // is a status document that monitors read as is, not a problem.
    if (res.statusCode >= 400 && isPlainObject(body) && typeof body.error === 'string' && body.type === undefined) {
      res.type(PROBLEM_TYPE)
      // `req.id` is the correlation id set by the request-id middleware (server/app.mjs).
      const requestId = req.id
      return json(toProblem(res.statusCode, body, { instance: req.originalUrl.split('?')[0], requestId }))
    }
    return json(body)
  }
  next()
}
