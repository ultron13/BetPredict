// Data access: live API first, static JSON snapshot second. Every result records
// where it came from so the UI can say whether it is showing live or snapshot data.

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`)
    this.status = status
  }
}

/**
 * @param {string} url
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function fetchJson(url, { signal } = {}) {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' }, cache: 'no-store' })
  if (!res.ok) throw new HttpError(res.status, url)
  const type = res.headers.get('content-type') || ''
  // Static hosts answer unknown /api paths with index.html — that is not data.
  if (!type.includes('json')) throw new Error(`Not JSON: ${url}`)
  return res.json()
}

/**
 * Try the live API, then each static URL in order.
 * `accept(data)` can reject a structurally valid but wrong snapshot.
 * Resolves { data, origin: 'live' | 'static' }; rejects if every source fails, with the
 * reasons in `err.details`.
 * @param {string} apiUrl
 * @param {string[]} [staticUrls]
 * @param {{ signal?: AbortSignal, accept?: (data: any) => boolean }} [opts]
 * @returns {Promise<{ data: any, origin: 'live' | 'static' }>}
 */
export async function loadWithFallback(apiUrl, staticUrls = [], { signal, accept = () => true } = {}) {
  const errors = []
  try {
    const data = await fetchJson(apiUrl, { signal })
    if (accept(data)) return { data, origin: 'live' }
    errors.push(`${apiUrl}: unexpected payload`)
  } catch (e) {
    if (e.name === 'AbortError') throw e
    errors.push(e.message)
  }
  for (const url of staticUrls) {
    try {
      const data = await fetchJson(url, { signal })
      if (accept(data)) return { data, origin: 'static' }
      errors.push(`${url}: unexpected payload`)
    } catch (e) {
      if (e.name === 'AbortError') throw e
      errors.push(e.message)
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
  api: date ? `/api/slate?date=${encodeURIComponent(date)}${ticketCount ? '&tickets=count' : ''}` : '/api/slate',
  // upcoming/<date>.json: the next days' slates (I-20, I-21), in no history file yet.
  statics: date ? [`/data/history/${date}.json`, '/data/predictions.json', `/data/upcoming/${date}.json`] : ['/data/predictions.json'],
})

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
