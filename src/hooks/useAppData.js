import { useCallback, useEffect, useRef, useState } from 'react'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { loadHealth, loadWithFallback, slateUrls } from '../lib/api.js'

const isArray = (d) => Array.isArray(d)
const isStats = (d) => d && typeof d === 'object' && 'overall' in d
const isSlate = (d) => d && Array.isArray(d.sports) && typeof d.slateDate === 'string'

/**
 * Loads the dates index, stats and health once (and on refresh), plus the slate
 * for `date` (cached per date so moving along the date strip never refetches).
 */
export function useAppData(date) {
  const [meta, setMeta] = useState({ status: 'loading', dates: [], stats: null, health: null, origins: {} })
  const [slate, setSlate] = useState({ status: 'loading', data: null, origin: null, error: null })
  const [reloadKey, setReloadKey] = useState(0)
  const cache = useRef(new Map())

  useEffect(() => {
    const ctrl = new AbortController()
    const opt = { signal: ctrl.signal }
    Promise.allSettled([
      loadWithFallback('/api/dates', ['/data/dates.json'], { ...opt, accept: isArray }),
      loadWithFallback('/api/stats', ['/data/stats.json'], { ...opt, accept: isStats }),
      loadHealth(opt),
    ]).then(([d, s, h]) => {
      if (ctrl.signal.aborted) return
      setMeta({
        status: 'ready',
        dates: d.status === 'fulfilled' ? d.value.data : [],
        stats: s.status === 'fulfilled' ? s.value.data : null,
        health: h.status === 'fulfilled' ? h.value : null,
        origins: {
          dates: d.status === 'fulfilled' ? d.value.origin : 'unavailable',
          stats: s.status === 'fulfilled' ? s.value.origin : 'unavailable',
        },
        loadedAt: new Date().toISOString(),
      })
    })
    return () => ctrl.abort()
  }, [reloadKey])

  useEffect(() => {
    const key = date || 'latest'
    const hit = cache.current.get(key)
    if (hit) { setSlate({ status: 'ready', ...hit, error: null }); return undefined }
    const ctrl = new AbortController()
    setSlate((s) => ({ ...s, status: 'loading', error: null }))
    const { api, statics } = slateUrls(date)
    loadWithFallback(api, statics, { signal: ctrl.signal, accept: (d) => isSlate(d) && (!date || d.slateDate === date) })
      .then(({ data, origin }) => {
        const entry = { data: normalizeSlate(data), origin }
        cache.current.set(key, entry)
        setSlate({ status: 'ready', ...entry, error: null })
      })
      .catch((e) => {
        if (e.name === 'AbortError') return
        setSlate({ status: 'error', data: null, origin: null, error: e })
      })
    return () => ctrl.abort()
  }, [date, reloadKey])

  const refresh = useCallback(() => {
    cache.current.clear()
    setReloadKey((k) => k + 1)
  }, [])

  return { ...meta, metaStatus: meta.status, slate, refresh }
}
