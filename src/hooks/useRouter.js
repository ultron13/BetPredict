import { useCallback, useEffect, useState } from 'react'

const read = () => ({ path: window.location.pathname, params: new URLSearchParams(window.location.search) })

/**
 * Minimal History-API router. Views live in the path, filters in the query string,
 * so every filtered view can be bookmarked or shared.
 */
export function useRouter() {
  const [loc, setLoc] = useState(read)

  useEffect(() => {
    const onPop = () => setLoc(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  /** Go to `path` with `params` (object; empty/default values dropped). */
  const navigate = useCallback((path, params = {}, { replace = false } = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') qs.set(k, v)
    const url = `${path}${qs.toString() ? `?${qs}` : ''}`
    window.history[replace ? 'replaceState' : 'pushState'](null, '', url)
    setLoc(read())
    if (!replace) window.scrollTo?.(0, 0)
  }, [])

  /** Merge param changes into the current URL (replaceState; no history spam). */
  const setParams = useCallback((patch, defaults = {}) => {
    const qs = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '' || v === defaults[k]) qs.delete(k)
      else qs.set(k, v)
    }
    const s = qs.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`)
    setLoc(read())
  }, [])

  return { ...loc, navigate, setParams }
}
