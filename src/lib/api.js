// Data access: live API first, static JSON snapshot second. Every result records
// where it came from so the UI can say whether it is showing live or snapshot data.
import { readProblem } from '../../shared/problem.mjs'

export class HttpError extends Error {
  /**
   * `code`: the API's own error code ("not_found", "invalid_date") when it answered in JSON.
   * @param {number} status @param {string} url @param {string | null} [code]
   */
  constructor(status, url, code = null) {
    super(`HTTP ${status} for ${url}`)
    this.status = status
    /** @type {string | null} */
    this.code = code
  }
}

/** @param {unknown} e */
const isAbort = (e) => Boolean(e) && typeof e === 'object' && /** @type {{ name?: unknown }} */ (e).name === 'AbortError'
/** Sent to the window when the API refuses a request for a break: the tab may not know of it yet (hooks/useAuth.js). */
export const BREAK_EVENT = 'betpredict:break'
/** Whether the API refused because this account or browser is on a break. @param {unknown} e */
export const isBreak = (e) => e instanceof HttpError && e.code === 'self_excluded'
/** @param {unknown} e */
const messageOf = (e) => (e instanceof Error ? e.message : String(e))

/**
 * @param {string} url
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<unknown>} the parsed body, unchecked: callers check its shape
 */
export async function fetchJson(url, opts) {
  return (await fetchWithTime(url, opts)).data
}

/**
 * `savedAt`: when the offline worker saved this answer (scripts/lib/service-worker.mjs); null when it is from the network.
 * @param {string} url
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<{ data: unknown, savedAt: string | null }>}
 */
async function fetchWithTime(url, { signal } = {}) {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' }, cache: 'no-store' })
  if (!res.ok) {
    /** @type {unknown} */
    let code = null
    if ((res.headers.get('content-type') || '').includes('json')) {
      // The problem's code, from `type` or the legacy `error` (shared/problem.mjs, iteration 73).
      try { code = readProblem(await res.json()).code } catch { /* not the API's JSON */ }
    }
    const error = new HttpError(res.status, url, typeof code === 'string' ? code : null)
    if (isBreak(error)) window.dispatchEvent(new Event(BREAK_EVENT))
    throw error
  }
  const type = res.headers.get('content-type') || ''
  // Static hosts answer unknown /api paths with index.html — that is not data.
  if (!type.includes('json')) throw new Error(`Not JSON: ${url}`)
  return { data: await res.json(), savedAt: res.headers.get('X-BetPredict-Saved') }
}

/**
 * Try the live API, then each static URL in order.
 * `accept(data)` can reject a structurally valid but wrong snapshot.
 * Resolves { data, origin: 'live' | 'static' }, or origin 'saved' with `savedAt` when there is no
 * connection and the offline worker answered; rejects if every source fails, with the
 * reasons in `err.details`. `accept` is a type guard, so `data` has the shape it checked.
 * @template T
 * @param {string} apiUrl
 * @param {string[]} [staticUrls]
 * @param {{ signal?: AbortSignal, accept?: (data: unknown) => data is T }} [opts] without `accept`, any JSON is taken
 * @returns {Promise<{ data: T, origin: 'live' | 'static' | 'saved', savedAt?: string }>}
 */
export async function loadWithFallback(apiUrl, staticUrls = [], { signal, accept = /** @type {(data: unknown) => data is T} */ (/** @type {unknown} */ (() => true)) } = {}) {
  /** @type {string[]} */
  const errors = []
  try {
    const { data, savedAt } = await fetchWithTime(apiUrl, { signal })
    if (accept(data)) return savedAt ? { data, origin: 'saved', savedAt } : { data, origin: 'live' }
    errors.push(`${apiUrl}: unexpected answer`)
  } catch (e) {
    if (isAbort(e)) throw e
    // The API answered that it has no such slate, or that the date is not one: the snapshots
    // cannot know better, and saying none "responded" was not true (live 2026-12-14: a link
    // to 1 Nov read "Neither the live API nor the static snapshot responded (4 attempts)").
    // Nor may a snapshot stand in for what a break closes (iteration 190).
    if (e instanceof HttpError && ((e.code && (e.status === 404 || e.status === 400)) || isBreak(e))) throw e
    errors.push(messageOf(e))
  }
  for (const url of staticUrls) {
    try {
      const data = await fetchJson(url, { signal })
      if (accept(data)) return { data, origin: 'static' }
      errors.push(`${url}: unexpected answer`)
    } catch (e) {
      if (isAbort(e)) throw e
      errors.push(messageOf(e))
    }
  }
  const err = /** @type {Error & { details?: string[] }} */ (new Error('No data source responded'))
  err.details = errors
  throw err
}

/**
 * ticketCount (S-14): the slate without its tickets, with `ticketCount`, for the next days.
 * @param {string | null} [date]
 * @param {{ ticketCount?: boolean }} [opts]
 */
export const slateUrls = (date, { ticketCount = false } = {}) => ({
  // legs=packed: the full slate's ticket legs with their match details sent once (normalizeSlate unpacks).
  // mixed=apart: without the mixed accumulators, which their own view asks for (mixedUrl).
  api: `/api/slate?${date ? `date=${encodeURIComponent(date)}&` : ''}${ticketCount ? 'tickets=count' : 'legs=packed&mixed=apart'}`,
  // upcoming/<date>.json: the next days' slates (I-20, I-21), in no history file yet.
  statics: date ? [`/data/history/${date}.json`, '/data/predictions.json', `/data/upcoming/${date}.json`] : ['/data/predictions.json'],
})

/** A day's mixed accumulators on their own (src/hooks/useMixed.js). @param {string | null} [date] */
export const mixedUrl = (date) => `/api/slate?${date ? `date=${encodeURIComponent(date)}&` : ''}legs=packed&mixed=only`

/**
 * Health check: never throws.
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function loadHealth({ signal } = {}) {
  try {
    const res = await fetch('/api/health', { signal, cache: 'no-store' })
    const type = res.headers.get('content-type') || ''
    if (!type.includes('json')) return { reachable: false, checkedAt: new Date().toISOString() }
    return { reachable: true, httpStatus: res.status, ...(await res.json()), checkedAt: new Date().toISOString() }
  } catch {
    return { reachable: false, checkedAt: new Date().toISOString() }
  }
}

/** Whether a slate load failed because the API answered that the date has no slate or is not a date. @param {unknown} error */
export const isMissingSlate = (error) => {
  const e = /** @type {{ code?: unknown, status?: unknown } | null} */ (error && typeof error === 'object' ? error : null)
  return Boolean(e?.code) && (e?.status === 404 || e?.status === 400)
}
