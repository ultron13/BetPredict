// JSON requests to BetPredict's own API, with one error type for every failure.

export class ApiError extends Error {
  /** @param {number} status 0 when the server could not be reached @param {string} message @param {string | null} [code] the API's error code */
  constructor(status, message, code = null) {
    super(message)
    this.status = status
    /** @type {string | null} */
    this.code = code
  }
}

/** Milliseconds before the one retry of a keyed request whose answer was lost. */
export const RETRY_DELAY_MS = 600

/** A key the server accepts (server/idempotency.mjs): 8–128 of [A-Za-z0-9._:-]. */
export const idempotencyKey = (/** @type {Array<string | number>} */ ...parts) => parts.join(':').replace(/[^A-Za-z0-9._:-]/g, '-').padEnd(8, '-').slice(0, 128)

/**
 * Send a request; state changes carry the CSRF header. Resolves to the JSON body (null for 204).
 * With `idempotencyKey` the request carries Idempotency-Key, so the server answers a repeat with
 * the first outcome instead of acting twice; such a request is retried once when the network
 * fails (the answer may have been lost after the server acted).
 * @param {string} method @param {string} path @param {unknown} [body]
 * @param {{ idempotencyKey?: string | null, retryDelayMs?: number }} [options]
 */
export async function apiCall(method, path, body, { idempotencyKey: key = null, retryDelayMs = RETRY_DELAY_MS } = {}) {
  const send = () => fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict' }),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let res
  try {
    res = await send()
  } catch {
    if (!key) throw new ApiError(0, 'Could not reach the server.')
    await new Promise((r) => setTimeout(r, retryDelayMs))
    try { res = await send() } catch { throw new ApiError(0, 'Could not reach the server.') }
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.message || `The server answered ${res.status}.`, data?.error ?? null)
  return data
}
