// Browser crash reports (iteration 68): send an error the app caught to POST /api/client-errors
// (server/client-errors.mjs), so crashes reach the server log. At most MAX_REPORTS a page load,
// each distinct error once; sending never throws and never retries.

/** Reports sent per page load at most. */
export const MAX_REPORTS = 5
/** @type {Set<string>} */
const sent = new Set()

/** The main script's file name ("index-AbC123.js"): which deploy the browser runs. */
const release = () => {
  const src = typeof document !== 'undefined' ? document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src') : null
  return src ? src.split('/').pop() ?? null : null
}

/** A thrown value as name, message and stack (anything can be thrown). @param {unknown} error */
export function describeError(error) {
  if (error instanceof Error) return { name: error.name, message: error.message || error.name, stack: error.stack ?? null }
  const message = typeof error === 'string' ? error : (() => { try { return JSON.stringify(error) } catch { return String(error) } })()
  return { name: null, message: message || 'Unknown error', stack: null }
}

/**
 * Report one caught error. Resolves once sent or skipped.
 * @param {import('../../server/client-errors.mjs').ClientErrorKind} kind
 * @param {unknown} error
 * @param {{ componentStack?: string | null }} [extra]
 */
export async function reportClientError(kind, error, extra = {}) {
  const e = describeError(error)
  const key = `${kind}\u0000${e.name}\u0000${e.message}`
  if (sent.has(key) || sent.size >= MAX_REPORTS) return
  sent.add(key)
  try {
    await fetch('/api/client-errors', {
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict' },
      body: JSON.stringify({
        kind, ...e, componentStack: extra.componentStack ?? null,
        page: typeof window !== 'undefined' ? window.location.pathname : null, release: release(),
      }),
    })
  } catch { /* offline or blocked: nothing to do */ }
}

/** Forget what was sent (tests). */
export const resetClientErrors = () => sent.clear()

/**
 * Report uncaught errors and unhandled promise rejections from now on. Returns a function that
 * stops it.
 */
export function watchClientErrors() {
  /** @param {ErrorEvent} ev */
  const onError = (ev) => { void reportClientError('error', ev.error ?? ev.message) }
  /** @param {PromiseRejectionEvent} ev */
  const onRejection = (ev) => { void reportClientError('rejection', ev.reason) }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
