import { useCallback, useEffect, useRef, useState } from 'react'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { loadHealth, loadWithFallback, slateUrls } from '../lib/api.js'
import { slateToday } from '../lib/format.js'
import { addDays } from '../../shared/dates.mjs'

/**
 * The shapes the API and the snapshots send (the pipeline's own types), as the checks below accept them.
 * @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate
 * @typedef {ReturnType<typeof import('../../scripts/lib/stats.mjs').computeStats>} Stats
 * @typedef {Array<ReturnType<typeof import('../../scripts/lib/stats.mjs').summariseSlate>>} DateList
 */
/** @param {unknown} d @returns {d is DateList} */
const isArray = (d) => Array.isArray(d)
/** @param {unknown} d @returns {d is Stats} */
const isStats = (d) => Boolean(d) && typeof d === 'object' && 'overall' in /** @type {object} */ (d)
/** @param {unknown} d @returns {d is Slate} */
const isSlate = (d) => {
  const s = /** @type {{ sports?: unknown, slateDate?: unknown } | null} */ (d)
  return Boolean(s) && typeof s === 'object' && Array.isArray(s?.sports) && typeof s?.slateDate === 'string'
}

/**
 * What the "Tomorrow" section needs to know of tomorrow's slate (I-20): null when there is none.
 * @param {(Partial<Slate> & { ticketCount?: number }) | null | undefined} s
 * @returns {Upcoming | null}
 */
export function upcomingSummary(s) {
  if (!s?.slateDate) return null
  // S-14: the API sends the next days without their tickets, with `ticketCount`; a static file
  // is whole, so count its tickets.
  return { date: s.slateDate, matches: s.totals?.matches ?? 0, tickets: s.ticketCount ?? (s.accumulators || []).filter((/** @type {{ status?: string }} */ a) => a.status === 'built').length }
}

/** The `n` slate dates after today's (in the slates' zone): tomorrow and the day after (I-20, I-21). */
export const daysAhead = (n = 2, now = new Date()) => Array.from({ length: n }, (_, i) => addDays(slateToday(now), i + 1))

/**
 * @typedef {{ date: string, matches: number, tickets: number }} Upcoming
 * @typedef {{ status: 'loading' | 'ready' | 'error', data: Slate | null, origin: string | null, error: unknown }} SlateState
 */

/**
 * Loads the dates index, stats and health once (and on refresh), plus the slate
 * for `date` (cached per date so moving along the date strip never refetches).
 */
/** @param {string | null | undefined} date */
export function useAppData(date) {
  const [meta, setMeta] = useState(/** @type {{ status: string, dates: DateList, stats: Stats | null, health: Awaited<ReturnType<typeof loadHealth>> | null, origins: Record<string, string>, loadedAt?: string }} */ ({ status: 'loading', dates: [], stats: null, health: null, origins: {} }))
  const [slate, setSlate] = useState(/** @type {SlateState} */ ({ status: 'loading', data: null, origin: null, error: null }))
  const [reloadKey, setReloadKey] = useState(0)
  // The next days' slates, saved ahead outside the dated index: [{ date, matches, tickets }]
  // for the day switch, and the slates themselves for mixed tickets' legs on those days.
  const [ahead, setAhead] = useState(/** @type {{ upcoming: Array<Upcoming | null>, slates: Map<string, Slate> }} */ ({ upcoming: [], slates: new Map() }))
  const cache = useRef(/** @type {Map<string, { data: Slate, origin: string }>} */ (new Map()))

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
    const ctrl = new AbortController()
    Promise.allSettled(daysAhead().map((day) => {
      const { api, statics } = slateUrls(day, { ticketCount: true })
      return loadWithFallback(api, statics, { signal: ctrl.signal, accept: /** @returns {d is Slate} */ (d) => isSlate(d) && d.slateDate === day })
    })).then((rs) => {
      if (ctrl.signal.aborted) return
      const found = rs.filter((r) => r.status === 'fulfilled').map((r) => normalizeSlate(r.value.data))
      setAhead({ upcoming: found.map(upcomingSummary), slates: new Map(found.map((s) => [s.slateDate, s])) })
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
    loadWithFallback(api, statics, { signal: ctrl.signal, accept: /** @returns {d is Slate} */ (d) => isSlate(d) && (!date || d.slateDate === date) })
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

  return { ...meta, metaStatus: meta.status, slate, upcoming: ahead.upcoming, aheadSlates: ahead.slates, refresh }
}
