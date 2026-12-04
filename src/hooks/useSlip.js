// The user's accumulator ("slip") and saved accumulators, kept in this browser
// (localStorage). There are no accounts, so nothing leaves the device except the
// current slip, which is sent to the assistant when the user asks it something.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { sanitizeSlip, MAX_LEGS, isValidOdds, isValidStake, CURRENCIES } from '../../shared/slip.mjs'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { loadWithFallback, slateUrls } from '../lib/api.js'

export const SLIP_KEY = 'betpredict.slip.v1'
export const SAVED_KEY = 'betpredict.saved.v1'
export const MAX_SAVED = 50
const UNDO_DEPTH = 20

export const SlipContext = createContext(null)
export const useSlipContext = () => useContext(SlipContext)

function read(key) {
  try {
    return JSON.parse(window.localStorage.getItem(key))
  } catch {
    return null
  }
}
function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch { /* storage full or blocked: the slip still works for this visit */ }
}

const cleanName = (n) => (typeof n === 'string' ? n.trim().slice(0, 60) : '')
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** A slip with its edit identity: which saved accumulator (if any) it came from. */
function fromStorage(raw) {
  return { ...sanitizeSlip(raw), id: typeof raw?.id === 'string' ? raw.id : null, name: cleanName(raw?.name) }
}
function savedFromStorage(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_SAVED).flatMap((s) => {
    if (!s || typeof s.id !== 'string') return []
    return [{ ...sanitizeSlip(s), id: s.id, name: cleanName(s.name) || 'Untitled', savedAt: typeof s.savedAt === 'string' ? s.savedAt : null }]
  })
}

export const EMPTY_SLIP = { legs: [], stake: null, currency: '', id: null, name: '' }

/** State and actions for the slip. Provide the result through SlipContext. */
export function useSlipState() {
  const [slip, setSlip] = useState(() => fromStorage(read(SLIP_KEY)))
  const [saved, setSaved] = useState(() => savedFromStorage(read(SAVED_KEY)))
  const [undoCount, setUndoCount] = useState(0)
  const history = useRef([])
  const slipRef = useRef(slip)
  useEffect(() => { slipRef.current = slip }, [slip])

  useEffect(() => write(SLIP_KEY, slip), [slip])
  useEffect(() => write(SAVED_KEY, saved), [saved])

  /** Replace the slip, remembering the previous one for Undo. */
  const commit = useCallback((next) => {
    history.current = [...history.current.slice(-(UNDO_DEPTH - 1)), slipRef.current]
    setUndoCount(history.current.length)
    slipRef.current = next
    setSlip(next)
  }, [])

  const update = useCallback((fn) => commit(fn(slipRef.current)), [commit])

  const add = useCallback((option) => update((s) => (
    s.legs.some((l) => l.key === option.key) || s.legs.length >= MAX_LEGS ? s : { ...s, legs: [...s.legs, { ...option, userOdds: null }] }
  )), [update])
  const remove = useCallback((key) => update((s) => ({ ...s, legs: s.legs.filter((l) => l.key !== key) })), [update])
  const toggle = useCallback((option) => {
    if (slipRef.current.legs.some((l) => l.key === option.key)) remove(option.key)
    else add(option)
  }, [add, remove])
  /** Swap a leg for another selection (e.g. a different market on the same match). */
  const replace = useCallback((key, option) => update((s) => ({
    ...s, legs: s.legs.map((l) => (l.key === key ? { ...option, userOdds: null } : l)),
  })), [update])
  const setUserOdds = useCallback((key, value) => setSlip((s) => ({
    ...s, legs: s.legs.map((l) => (l.key === key ? { ...l, userOdds: isValidOdds(value) ? value : null } : l)),
  })), [])
  const setStake = useCallback((value) => setSlip((s) => ({ ...s, stake: isValidStake(value) ? value : null })), [])
  const setCurrency = useCallback((c) => setSlip((s) => ({ ...s, currency: CURRENCIES.includes(c) ? c : '' })), [])
  const setName = useCallback((n) => setSlip((s) => ({ ...s, name: typeof n === 'string' ? n.slice(0, 60) : '' })), [])
  const clear = useCallback(() => commit({ ...EMPTY_SLIP }), [commit])
  /** Replace legs/stake with a slip the assistant built; keeps the edit identity. */
  const applySlip = useCallback((next) => update((s) => ({ ...s, ...sanitizeSlip(next) })), [update])
  /** Load legs from elsewhere (e.g. a BetPredict accumulator) as a new, unsaved slip. */
  const loadLegs = useCallback((legs, name = '') => commit({ ...EMPTY_SLIP, ...sanitizeSlip({ legs }), name: cleanName(name) }), [commit])

  const undo = useCallback(() => {
    const prev = history.current.at(-1)
    if (!prev) return
    history.current = history.current.slice(0, -1)
    setUndoCount(history.current.length)
    slipRef.current = prev
    setSlip(prev)
  }, [])

  /** Save the slip: updates the saved accumulator it came from, or creates one. */
  const save = useCallback(({ asNew = false } = {}) => {
    const s = slipRef.current
    if (!s.legs.length) return null
    const id = !asNew && s.id && saved.some((x) => x.id === s.id) ? s.id : newId()
    const name = cleanName(s.name) || `${s.legs.length}-selection accumulator`
    const entry = { ...sanitizeSlip(s), id, name, savedAt: new Date().toISOString() }
    setSaved((list) => [entry, ...list.filter((x) => x.id !== id)].slice(0, MAX_SAVED))
    setSlip({ ...s, id, name })
    return id
  }, [saved])

  const open = useCallback((id) => {
    const s = saved.find((x) => x.id === id)
    if (s) commit({ ...sanitizeSlip(s), id: s.id, name: s.name })
  }, [saved, commit])
  const duplicate = useCallback((id) => {
    const s = saved.find((x) => x.id === id)
    if (!s) return
    const copy = { ...s, id: newId(), name: `${s.name} (copy)`.slice(0, 60), savedAt: new Date().toISOString() }
    setSaved((list) => [copy, ...list].slice(0, MAX_SAVED))
  }, [saved])
  const removeSaved = useCallback((id) => {
    setSaved((list) => list.filter((x) => x.id !== id))
    setSlip((s) => (s.id === id ? { ...s, id: null } : s))
  }, [])

  return useMemo(() => ({
    slip, saved, canUndo: undoCount > 0,
    add, remove, toggle, replace, setUserOdds, setStake, setCurrency, setName, clear, applySlip, loadLegs, undo,
    save, open, duplicate, removeSaved,
    has: (key) => slip.legs.some((l) => l.key === key),
  }), [slip, saved, undoCount, add, remove, toggle, replace, setUserOdds, setStake, setCurrency, setName, clear, applySlip, loadLegs, undo, save, open, duplicate, removeSaved])
}

const isSlateFor = (date) => (d) => d && Array.isArray(d.sports) && d.slateDate === date

/**
 * Slates for the given dates, for grading legs (the current slate is passed in so
 * it is never refetched). Returns a Map date → slate of the ones that loaded.
 */
export function useSlates(dates, current) {
  const [loaded, setLoaded] = useState(() => new Map())
  const key = [...new Set(dates)].filter((d) => d && d !== current?.slateDate).sort().join(',')

  useEffect(() => {
    if (!key) return undefined
    const ctrl = new AbortController()
    for (const date of key.split(',')) {
      const { api, statics } = slateUrls(date)
      loadWithFallback(api, statics.slice(0, 1), { signal: ctrl.signal, accept: isSlateFor(date) })
        .then((r) => { if (!ctrl.signal.aborted) setLoaded((m) => new Map(m).set(date, normalizeSlate(r.data))) })
        .catch(() => { /* not retained: those legs stay ungraded */ })
    }
    return () => ctrl.abort()
  }, [key])

  return useMemo(() => {
    const m = new Map(loaded)
    if (current) m.set(current.slateDate, current)
    return m
  }, [loaded, current])
}
