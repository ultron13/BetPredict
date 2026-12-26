import { useCallback, useEffect, useRef, useState } from 'react'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { loadHealth, loadWithFallback, slateUrls } from '../lib/api.js'
import { slateToday } from '../lib/format.js'
import { addDays } from '../../shared/dates.mjs'

/**
 * The shapes the API and the snapshots send (the pipeline's own types), as the checks below accept them.
 * @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate
 * @typedef {ReturnType<typeof import('../../scripts/lib/stats.mjs').computeStats>} Stats
 * @typedef {ReturnType<typeof import('../../scripts/lib/stats.mjs').summariseSlates>} DateList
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
 * What the "Tomorrow" section needs to know of tomorrow's slate (I-20): null when there is none,
 * or none with a match (the API answers an empty one for a day with nothing saved yet).
 * @param {(Partial<Slate> & { ticketCount?: number }) | null | undefined} s
 * @returns {Upcoming | null}
 */
export function upcomingSummary(s) {
  if (!s?.slateDate || !s.totals?.matches) return null
  // S-14: the API sends the next days without their tickets, with `ticketCount`; a static file
  // is whole, so count its tickets.
  return { date: s.slateDate, matches: s.totals.matches, tickets: s.ticketCount ?? (s.accumulators || []).filter((/** @type {{ status?: string }} */ a) => a.status === 'built').length }
}

/** The `n` slate dates after today's (in the slates' zone): tomorrow and the day after (I-20, I-21). */
export const daysAhead = (n = 2, now = new Date()) => Array.from({ length: n }, (_, i) => addDays(slateToday(now), i + 1))

/**
 * @typedef {{ date: string, matches: number, tickets: number }} Upcoming
 * @typedef {{ status: 'loading' | 'ready' | 'error', data: Slate | null, origin: string | null, savedAt?: string, error: unknown }} SlateState
 */

/**
 * Loads the dates index, stats and health once (and on refresh), plus the slate
 * for `date` (cached per date so moving along the date strip never refetches).
 */
/**
 * The day Results opens on (R-1, 2026-12-22: it opened on today, empty until matches finish): the
 * newest day with a graded pick. Null when that is the newest day kept, or when no day has one.
 * @param {Array<{ date: string, won: number, lost: number }>} dates newest first
 */
export function lastSettledDay(dates) {
  const day = dates.find((d) => d.won + d.lost > 0)?.date
  return day && day !== dates[0]?.date ? day : null
}

/**
 * @param {string | null | undefined} date
 * @param {{ settledFirst?: boolean }} [view] settledFirst: with no `date`, open on lastSettledDay
 */
export function useAppData(date, { settledFirst = false } = {}) {
  // undefined until the dates index answers.
  const [settledDay, setSettledDay] = useState(/** @type {string | null | undefined} */ (undefined))
  const autoDay = !date && settledFirst ? settledDay : null
  const wanted = date || autoDay
  const [meta, setMeta] = useState(/** @type {{ status: string, dates: DateList, stats: Stats | null, health: Awaited<ReturnType<typeof loadHealth>> | null, origins: Record<string, string>, loadedAt?: string }} */ ({ status: 'loading', dates: [], stats: null, health: null, origins: {} }))
  const [slate, setSlate] = useState(/** @type {SlateState} */ ({ status: 'loading', data: null, origin: null, error: null }))
  const [reloadKey, setReloadKey] = useState(0)
  // The next days' slates, saved ahead outside the dated index: [{ date, matches, tickets }]
  // for the day switch, and the slates themselves for mixed tickets' legs on those days.
  const [ahead, setAhead] = useState(/** @type {{ upcoming: Array<Upcoming | null>, slates: Map<string, Slate> }} */ ({ upcoming: [], slates: new Map() }))
  const cache = useRef(/** @type {Map<string, { data: Slate, origin: string, savedAt?: string }>} */ (new Map()))

  useEffect(() => {
    const ctrl = new AbortController()
    const opt = { signal: ctrl.signal }
    const index = loadWithFallback('/api/dates', ['/data/dates.json'], { ...opt, accept: isArray })
    // On its own: the statistics can take seconds, and Results waits for this day.
    index.then((d) => lastSettledDay(d.data), () => null).then((day) => { if (!ctrl.signal.aborted) setSettledDay(day) })
    Promise.allSettled([
      index,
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
      const found = rs.filter((r) => r.status === 'fulfilled').map((r) => normalizeSlate(r.value.data)).filter(upcomingSummary)
      setAhead({ upcoming: found.map(upcomingSummary), slates: new Map(found.map((s) => [s.slateDate, s])) })
    })
    return () => ctrl.abort()
  }, [reloadKey])

  useEffect(() => {
    // Results: which day is not known yet, so nothing is asked for (today's slate would be a wasted download).
    if (autoDay === undefined) return undefined
    const key = wanted || 'latest'
    const hit = cache.current.get(key)
    if (hit) { setSlate({ status: 'ready', ...hit, error: null }); return undefined }
    const ctrl = new AbortController()
    setSlate((s) => ({ ...s, status: 'loading', error: null }))
    const { api, statics } = slateUrls(wanted)
    loadWithFallback(api, statics, { signal: ctrl.signal, accept: /** @returns {d is Slate} */ (d) => isSlate(d) && (!wanted || d.slateDate === wanted) })
      .then(({ data, origin, savedAt }) => {
        const entry = { data: normalizeSlate(data), origin, savedAt }
        cache.current.set(key, entry)
        setSlate({ status: 'ready', ...entry, error: null })
      })
      .catch((e) => {
        if (e.name === 'AbortError') return
        setSlate({ status: 'error', data: null, origin: null, error: e })
      })
    return () => ctrl.abort()
  }, [wanted, autoDay, reloadKey])

  const refresh = useCallback(() => {
    cache.current.clear()
    setReloadKey((k) => k + 1)
  }, [])

  // With no date in the address, moving to or from Results changes the day: show the loading state,
  // never another page's day in between.
  const shown = slate.data?.slateDate
  const otherDay = !date && slate.status !== 'error' && shown != null
    && (settledFirst ? autoDay === undefined || (autoDay != null && shown !== autoDay) : shown === settledDay)
  return { ...meta, metaStatus: meta.status, autoDay, slate: otherDay ? /** @type {SlateState} */ ({ status: 'loading', data: null, origin: null, error: null }) : slate, upcoming: ahead.upcoming, aheadSlates: ahead.slates, refresh }
}
