// The user's accumulator ("slip") and saved accumulators. Signed out, saved
// accumulators live in this browser (localStorage). Signed in, they live on the server
// (/api/accumulators): the list is loaded from it, and every local change is diffed
// against what the server holds and sent as create / update / delete. The browser copy
// is left untouched while signed in, so signing out restores it, and it can be imported.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { sanitizeSlip, cleanResults, isValidCashOut, MAX_LEGS, isValidOdds, isValidTotalOdds, isValidStake, CURRENCIES } from '../../shared/slip.mjs'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { loadWithFallback, slateUrls } from '../lib/api.js'
import { remoteAccumulators, syncFields } from '../lib/accumulators.js'

/**
 * The slip being edited and the saved accumulators, as `sanitizeSlip` leaves them.
 * @typedef {import('../../shared/slip.mjs').SlipLeg} SlipLeg
 * @typedef {ReturnType<typeof sanitizeSlip>} CleanSlip legs, stake and currency, checked
 * @typedef {CleanSlip['legs'][number]} Leg
 * @typedef {{ legs: SlipLeg[], stake: number | null, totalOdds?: number | null, currency: string, id: string | null, name: string }} Slip the slip being edited
 * @typedef {CleanSlip & { id: string, name: string, savedAt: string | null, placedAt: string | null,
 *   results: Record<string, string>, cashOut: number | null, totalOdds?: number | null, source?: string, rev?: number | null }} Saved a saved accumulator
 * @typedef {SlipLeg & { key: string }} Option a selection to add
 * @typedef {typeof remoteAccumulators} Remote
 * @typedef {ReturnType<typeof useSlipState>} SlipState
 */

export const SLIP_KEY = 'betpredict.slip.v1'
export const SAVED_KEY = 'betpredict.saved.v1'
// The browser's list holds as many as an account (it was 50: someone tracking the six daily
// tickets filled it in about eight days, and each new bet then deleted the oldest one).
// A bet of 6 legs is about 1.5 KB, so 200 stay well within the browser's storage.
export const MAX_SAVED = 200
/** The server keeps up to 200 per account (scripts/lib/db.mjs MAX_SAVED_PER_USER). */
export const MAX_SAVED_ACCOUNT = 200
/** localStorage flag: this user's browser items were imported or the offer dismissed. */
export const importedKey = (/** @type {string} */ userId) => `betpredict.imported.${userId}`
const UNDO_DEPTH = 20

export const SlipContext = createContext(/** @type {SlipState | null} */ (null))
/** The slip state the app provides (App.jsx renders every page inside SlipContext). */
export const useSlipContext = () => /** @type {SlipState} */ (useContext(SlipContext))

/** Whether two slips hold the same selections, in the same order. @param {SlipLeg[]} a @param {SlipLeg[]} b */
const sameLegs = (a, b) => a.map((l) => l.key).join() === b.map((l) => l.key).join()

const parse = (/** @type {string | null} */ text) => {
  try {
    return text == null ? null : JSON.parse(text)
  } catch {
    return null
  }
}
/** @param {string} key @returns {unknown} */
function read(key) {
  try {
    return parse(window.localStorage.getItem(key))
  } catch {
    return null
  }
}
/** Store a value unless it is already stored as is (so tabs do not echo each other). */
/** @param {string} key @param {unknown} value */
function write(key, value) {
  try {
    const text = JSON.stringify(value)
    if (window.localStorage.getItem(key) !== text) window.localStorage.setItem(key, text)
  } catch { /* storage full or blocked: the slip still works for this visit */ }
}

const cleanName = (/** @type {unknown} */ n) => (typeof n === 'string' ? n.trim().slice(0, 60) : '')
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/**
 * A slip with its edit identity: which saved accumulator (if any) it came from.
 * @param {unknown} raw @returns {Slip}
 */
function fromStorage(raw) {
  const r = /** @type {{ id?: unknown, name?: unknown } | null} */ (raw && typeof raw === 'object' ? raw : null)
  return { ...sanitizeSlip(raw), id: typeof r?.id === 'string' ? r.id : null, name: cleanName(r?.name) }
}
/** A placed bet still running: not cashed out, and a leg without a final result. */
const isOpenBet = (/** @type {{ placedAt?: string | null, cashOut?: unknown, legs?: Array<{ key?: string }>, results?: Record<string, string> }} */ x) => Boolean(x.placedAt) && x.cashOut == null && (x.legs ?? []).some((l) => !x.results?.[l.key ?? ''])

/**
 * At most `cap` saved accumulators (the list is newest first). Over the cap, the oldest
 * drafts (never placed) go first, then the oldest settled bets; a bet still running is
 * removed only when nothing else is left. The order of what stays is unchanged.
 * @template {{ placedAt?: string | null, cashOut?: unknown, legs?: Array<{ key?: string }>, results?: Record<string, string> }} T
 * @param {T[]} list @param {number} cap
 * @returns {T[]}
 */
export function capSaved(list, cap) {
  const over = list.length - cap
  if (over <= 0) return list
  const rank = (/** @type {T} */ x) => (!x.placedAt ? 0 : isOpenBet(x) ? 2 : 1)
  const drop = new Set(list
    .map((x, i) => ({ i, r: rank(x) }))
    .sort((a, b) => a.r - b.r || b.i - a.i)
    .slice(0, over)
    .map((c) => c.i))
  return list.filter((_, i) => !drop.has(i))
}

/** @param {unknown} raw @returns {Saved[]} */
function savedFromStorage(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_SAVED).flatMap((/** @type {Record<string, unknown> | null} */ s) => {
    if (!s || typeof s.id !== 'string') return []
    return [{
      ...sanitizeSlip(s), id: s.id, name: cleanName(s.name) || 'Untitled', savedAt: typeof s.savedAt === 'string' ? s.savedAt : null,
      placedAt: typeof s.placedAt === 'string' ? s.placedAt : null,
      results: cleanResults(s.results, sanitizeSlip(s).legs),
      cashOut: isValidCashOut(s.cashOut) ? s.cashOut : null,
      // Tracked straight from a BetPredict ticket: the Tracker files it "From BetPredict".
      ...(s.source === 'betpredict' ? { source: 'betpredict' } : {}),
    }]
  })
}

/** @type {Slip} */
export const EMPTY_SLIP = { legs: [], stake: null, currency: '', id: null, name: '' }

export const BACKUP_APP = 'betpredict'
export const BACKUP_VERSION = 1
export const MAX_BACKUP_BYTES = 1_000_000

/** A downloadable backup of the saved accumulators (including tracked bets). @param {Saved[]} saved */
export function backupJson(saved, now = new Date()) {
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), saved }, null, 2)
}

/**
 * Read a backup file's text. Every entry is validated the same way as stored data;
 * anything malformed is dropped. Throws an Error with a user-facing message.
 * @param {unknown} text
 */
export function parseBackup(text) {
  if (typeof text !== 'string' || text.length > MAX_BACKUP_BYTES) throw new Error('The file is too large to be a BetPredict backup.')
  let data
  try { data = JSON.parse(text.replace(/^\ufeff/, '')) } catch { throw new Error('The file is not valid JSON.') }
  if (data?.app !== BACKUP_APP || !Array.isArray(data.saved)) throw new Error('The file is not a BetPredict backup.')
  if (data.version !== BACKUP_VERSION) throw new Error(`Backup version ${data.version} is not supported.`)
  // `beyond`: entries past the first MAX_SAVED, which are not read (the message says so).
  return { entries: savedFromStorage(data.saved), skipped: Math.max(0, Math.min(data.saved.length, MAX_SAVED) - savedFromStorage(data.saved).length), beyond: Math.max(0, data.saved.length - MAX_SAVED) }
}

/**
 * State and actions for the slip. Provide the result through SlipContext.
 * @param {{ user?: { id: string } | null, remote?: Remote }} [options]
 */
export function useSlipState({ user = null, remote = remoteAccumulators } = {}) {
  const [slip, setSlip] = useState(() => fromStorage(read(SLIP_KEY)))
  const [saved, setSaved] = useState(/** @returns {Saved[]} */ () => (user ? [] : savedFromStorage(read(SAVED_KEY))))
  const [undoCount, setUndoCount] = useState(0)
  // Counts the times another slip took this one's place, so the builder's boxes drop what was typed for the old one.
  const [loads, setLoads] = useState(0)
  // Signed in: 'loading' until the server list arrives, then 'ready'; 'error' if it failed.
  const [sync, setSync] = useState(/** @type {{ status: string, error: string | null, offer: number }} */ ({ status: user ? 'loading' : 'local', error: null, offer: 0 }))
  /** @type {import('react').MutableRefObject<Slip[]>} */
  const history = useRef(/** @type {Slip[]} */ ([]))
  const slipRef = useRef(slip)
  useEffect(() => { slipRef.current = slip }, [slip])
  const userId = user?.id ?? null
  const userRef = useRef(userId)
  useEffect(() => { userRef.current = userId }, [userId])
  // Switching account (or signing out) swaps the list at once, during render, so the
  // previous list is never shown or pushed under the new account.
  const [listOwner, setListOwner] = useState(userId)
  if (listOwner !== userId) {
    setListOwner(userId)
    setSaved(userId ? [] : savedFromStorage(read(SAVED_KEY)))
    setSync({ status: userId ? 'loading' : 'local', error: null, offer: 0 })
  }
  // What the server holds: id → JSON of its synced fields; null while not loaded.
  const server = useRef(/** @type {Map<string, string> | null} */ (null))
  const creating = useRef(/** @type {Set<string>} */ (new Set()))
  // B-04: the server revision each accumulator is at, and the edit queue per accumulator.
  // Edits to one accumulator go one at a time, each with the revision the previous one
  // produced, so quick edits in this tab never conflict with each other.
  const revs = useRef(/** @type {Map<string, number | null | undefined>} */ (new Map()))
  const queues = useRef(/** @type {Map<string, Promise<unknown>>} */ (new Map()))
  // A conflict's message, kept across the reload it triggers (which otherwise clears errors).
  const conflictNote = useRef(/** @type {string | null} */ (null))
  // Bumped to load the account list again (e.g. after the assistant saved to it).
  const [reloads, setReloads] = useState(0)
  const reloadSaved = useCallback(() => setReloads((n) => n + 1), [])
  // List cap: only the browser's list is trimmed here. An account's list is never trimmed in
  // the browser: whatever left the list was then deleted on the server, so a full account
  // silently lost a bet to each new one. The server refuses the new one instead ("at most
  // 200 … Delete some first."), and the sync notice says so.
  const cap = useRef(user ? Infinity : MAX_SAVED)
  useEffect(() => { cap.current = userId ? Infinity : MAX_SAVED }, [userId])

  useEffect(() => write(SLIP_KEY, slip), [slip])
  useEffect(() => { if (!userId) write(SAVED_KEY, saved) }, [saved, userId])

  // Sign-in / sign-out: load the server list, or go back to this browser's list.
  useEffect(() => {
    server.current = null
    creating.current = new Set()
    revs.current = new Map()
    queues.current = new Map()
    if (!userId) return undefined
    let live = true
    remote.list().then((items) => {
      if (!live) return
      server.current = new Map(items.map((a) => [a.id, JSON.stringify(syncFields(a))]))
      revs.current = new Map(items.map((a) => [a.id, a.rev]))
      setSaved(items)
      let flagged = false
      try { flagged = window.localStorage.getItem(importedKey(userId)) != null } catch { /* treat as not flagged */ }
      const offer = flagged ? 0 : savedFromStorage(read(SAVED_KEY)).filter((s) => s.legs.length).length
      setSync({ status: 'ready', error: conflictNote.current, offer })
      conflictNote.current = null
    }, (/** @type {Error} */ e) => { if (live) setSync({ status: 'error', error: e.message, offer: 0 }) })
    return () => { live = false }
  }, [userId, remote, reloads])

  // Push local changes to the server.
  useEffect(() => {
    const known = server.current
    if (!userId || !known) return
    const fail = (/** @type {Error} */ e) => { if (userRef.current === userId) setSync((s) => ({ ...s, error: e.message })) }
    const ids = new Set(saved.map((s) => s.id))
    for (const s of saved) {
      const fields = JSON.stringify(syncFields(s))
      if (known.has(s.id)) {
        if (known.get(s.id) === fields) continue
        known.set(s.id, fields)
        const id = s.id
        const queue = queues.current
        const run = (queue.get(id) ?? Promise.resolve()).then(() => remote.update(id, s, revs.current.get(id) ?? undefined)).then(
          (a) => { if (userRef.current === userId) revs.current.set(id, a.rev) },
          (/** @type {import('../lib/http.js').ApiError} */ e) => {
            if (e.code !== 'conflict') return fail(e)
            // Changed on another device since this tab loaded it: take the server's version.
            if (userRef.current !== userId) return
            conflictNote.current = e.message
            setSync((st) => ({ ...st, error: e.message }))
            setReloads((n) => n + 1)
          },
        )
        queue.set(id, run)
        run.then(() => { if (queue.get(id) === run) queue.delete(id) })
      } else if (!creating.current.has(s.id)) {
        creating.current.add(s.id)
        const localId = s.id
        remote.create(s).then((a) => {
          creating.current.delete(localId)
          if (userRef.current !== userId) return
          known.set(a.id, JSON.stringify(syncFields(a)))
          revs.current.set(a.id, a.rev)
          // Take the server's id, keeping anything edited meanwhile.
          setSaved((list) => list.map((x) => (x.id === localId ? { ...x, id: a.id } : x)))
          setSlip((cur) => (cur.id === localId ? { ...cur, id: a.id } : cur))
        }, (/** @type {Error} */ e) => {
          creating.current.delete(localId)
          if (userRef.current !== userId) return
          setSaved((list) => list.filter((x) => x.id !== localId))
          fail(e)
        })
      }
    }
    for (const id of [...known.keys()]) {
      if (ids.has(id)) continue
      known.delete(id)
      remote.remove(id).catch((/** @type {import('../lib/http.js').ApiError} */ e) => { if (e.status !== 404) fail(e) })
    }
  }, [saved, userId, remote])

  /** Copy this browser's saved accumulators to the account (each once), then reload. */
  const importLocal = useCallback(async () => {
    const id = userRef.current
    if (!id) return null
    const items = savedFromStorage(read(SAVED_KEY)).filter((s) => s.legs.length)
    const result = await remote.importItems(items)
    try { window.localStorage.setItem(importedKey(id), new Date().toISOString()) } catch { /* offer may show again */ }
    const list = await remote.list()
    if (userRef.current !== id) return result
    server.current = new Map(list.map((a) => [a.id, JSON.stringify(syncFields(a))]))
    revs.current = new Map(list.map((a) => [a.id, a.rev]))
    setSaved(list)
    setSync((s) => ({ ...s, offer: 0 }))
    return result
  }, [remote])
  const dismissImport = useCallback(() => {
    if (userRef.current) try { window.localStorage.setItem(importedKey(userRef.current), 'dismissed') } catch { /* offer may show again */ }
    setSync((s) => ({ ...s, offer: 0 }))
  }, [])

  // Another tab changed the slip or the saved list: take its version, so this tab
  // never writes an older list back over it (a bet tracked there would be lost).
  useEffect(() => {
    const onStorage = (/** @type {StorageEvent} */ e) => {
      if (e.storageArea && e.storageArea !== window.localStorage) return
      if ((e.key === SAVED_KEY || e.key === null) && !userRef.current) setSaved(savedFromStorage(e.key === null ? read(SAVED_KEY) : parse(e.newValue)))
      if (e.key === SLIP_KEY || e.key === null) {
        const next = fromStorage(e.key === null ? read(SLIP_KEY) : parse(e.newValue))
        // This tab's undo steps predate the other tab's change.
        history.current = []
        setUndoCount(0)
        if (next.id !== slipRef.current.id || !sameLegs(next.legs, slipRef.current.legs)) setLoads((n) => n + 1)
        slipRef.current = next
        setSlip(next)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  /** Replace the slip, remembering the previous one for Undo. */
  const commit = useCallback((/** @type {Slip} */ next) => {
    history.current = [...history.current.slice(-(UNDO_DEPTH - 1)), slipRef.current]
    setUndoCount(history.current.length)
    slipRef.current = next
    setSlip(next)
  }, [])

  /** Put another slip in this one's place. */
  const load = useCallback((/** @type {Slip} */ next) => { setLoads((n) => n + 1); commit(next) }, [commit])

  const update = useCallback((/** @type {(s: Slip) => Slip} */ fn) => commit(fn(slipRef.current)), [commit])

  // A price for the whole bet (`totalOdds`) belongs to its exact selections: changing them, or
  // pricing one, drops it.
  const add = useCallback((/** @type {Option} */ option) => update((s) => (
    s.legs.some((l) => l.key === option.key) || s.legs.length >= MAX_LEGS ? s : { ...s, totalOdds: null, legs: [...s.legs, { ...option, userOdds: null }] }
  )), [update])
  const remove = useCallback((/** @type {string} */ key) => update((s) => ({ ...s, totalOdds: null, legs: s.legs.filter((l) => l.key !== key) })), [update])
  const toggle = useCallback((/** @type {Option} */ option) => {
    if (slipRef.current.legs.some((l) => l.key === option.key)) remove(option.key)
    else add(option)
  }, [add, remove])
  /** Swap a leg for another selection (e.g. a different market on the same match). */
  const replace = useCallback((/** @type {string} */ key, /** @type {Option} */ option) => update((s) => ({
    ...s, totalOdds: null, legs: s.legs.map((l) => (l.key === key ? { ...option, userOdds: null } : l)),
  })), [update])
  const setUserOdds = useCallback((/** @type {string} */ key, /** @type {unknown} */ value) => setSlip((s) => ({
    ...s, totalOdds: null, legs: s.legs.map((l) => (l.key === key ? { ...l, userOdds: isValidOdds(value) ? value : null } : l)),
  })), [])
  const setStake = useCallback((/** @type {unknown} */ value) => setSlip((s) => ({ ...s, stake: isValidStake(value) ? value : null })), [])
  /** The bookmaker's one price for the whole slip; the legs' prices are then not used. */
  const setSlipOdds = useCallback((/** @type {unknown} */ value) => setSlip((s) => ({ ...s, totalOdds: isValidTotalOdds(value) ? value : null })), [])
  const setCurrency = useCallback((/** @type {string} */ c) => setSlip((s) => ({ ...s, currency: CURRENCIES.includes(c) ? c : '' })), [])
  const setName = useCallback((/** @type {unknown} */ n) => setSlip((s) => ({ ...s, name: typeof n === 'string' ? n.slice(0, 60) : '' })), [])
  const clear = useCallback(() => load({ ...EMPTY_SLIP }), [load])
  /** Replace legs/stake with a slip the assistant built; keeps the edit identity. */
  const applySlip = useCallback((/** @type {unknown} */ next) => update((s) => {
    const clean = sanitizeSlip(next)
    const same = sameLegs(clean.legs, s.legs)
    if (!same) setLoads((n) => n + 1)
    return { ...s, totalOdds: same ? s.totalOdds ?? null : null, ...clean }
  }), [update])
  /** Load legs from elsewhere (e.g. a BetPredict accumulator) as a new, unsaved slip. */
  const loadLegs = useCallback((/** @type {unknown[]} */ legs, name = '') => load({ ...EMPTY_SLIP, ...sanitizeSlip({ legs }), name: cleanName(name) }), [load])

  const undo = useCallback(() => {
    const prev = history.current.at(-1)
    if (!prev) return
    history.current = history.current.slice(0, -1)
    setUndoCount(history.current.length)
    setLoads((n) => n + 1)
    slipRef.current = prev
    setSlip(prev)
  }, [])

  /** Save the slip: updates the saved accumulator it came from, or creates one. */
  const save = useCallback(/** @param {{ asNew?: boolean }} [opts] */ ({ asNew = false } = {}) => {
    const s = slipRef.current
    if (!s.legs.length) return null
    const id = !asNew && s.id && saved.some((x) => x.id === s.id) ? s.id : newId()
    const name = cleanName(s.name) || `${s.legs.length}-selection accumulator`
    setSaved((list) => {
      const prev = list.find((x) => x.id === id)
      const clean = sanitizeSlip(s)
      // Re-saving keeps the bet's settled leg results for legs it still has.
      const entry = { ...clean, id, name, savedAt: new Date().toISOString(), placedAt: prev?.placedAt ?? null, results: cleanResults(prev?.results, clean.legs), cashOut: prev?.cashOut ?? null }
      return capSaved([entry, ...list.filter((x) => x.id !== id)], cap.current)
    })
    setSlip({ ...s, id, name })
    return id
  }, [saved])

  const open = useCallback((/** @type {string} */ id) => {
    const s = saved.find((x) => x.id === id)
    if (s) load({ ...sanitizeSlip(s), id: s.id, name: s.name })
  }, [saved, load])
  const duplicate = useCallback((/** @type {string} */ id) => {
    const s = saved.find((x) => x.id === id)
    if (!s) return
    const copy = { ...s, id: newId(), name: `${s.name} (copy)`.slice(0, 60), savedAt: new Date().toISOString(), placedAt: null, results: {}, cashOut: null }
    setSaved((list) => capSaved([copy, ...list], cap.current))
  }, [saved])
  /** Track a saved accumulator as a bet the user placed (or stop tracking it). */
  const setPlaced = useCallback((/** @type {string} */ id, /** @type {boolean} */ placed) => {
    setSaved((list) => list.map((x) => (x.id === id ? { ...x, placedAt: placed ? new Date().toISOString() : null } : x)))
  }, [])
  /**
   * Save an accumulator straight to the saved list as a placed bet, without touching
   * the slip being edited. Returns its id (null when it has no legs).
   */
  // `source: 'betpredict'` for a ticket tracked as published (live 2026-12-14: no tracked
  // bet was ever "From BetPredict", as nothing set it, so tickets were filed "Your own").
  const track = useCallback(/** @param {unknown[]} legs @param {string} name @param {{ stake?: number | null, currency?: string, source?: string | null }} [opts] */ (legs, name, { stake = null, currency = '', source = null } = {}) => {
    const clean = sanitizeSlip({ legs, stake, currency })
    if (!clean.legs.length) return null
    const id = newId()
    const now = new Date().toISOString()
    const entry = { ...clean, id, name: cleanName(name) || `${clean.legs.length}-selection accumulator`, savedAt: now, placedAt: now, results: {}, cashOut: null, ...(source === 'betpredict' ? { source } : {}) }
    setSaved((list) => capSaved([entry, ...list], cap.current))
    return id
  }, [])
  /** Set the stake (and currency) of a saved accumulator; false when the stake is invalid. */
  const setSavedStake = useCallback((/** @type {string} */ id, /** @type {number} */ stake, /** @type {string} */ currency) => {
    const value = Math.round(stake * 100) / 100
    if (!isValidStake(value)) return false
    const cur = CURRENCIES.includes(currency) ? currency : ''
    setSaved((list) => list.map((x) => (x.id === id ? { ...x, stake: value, currency: cur } : x)))
    // Also on the slip when this bet is open in the builder: saving it there must not undo this.
    setSlip((s) => (s.id === id ? { ...s, stake: value, currency: cur } : s))
    return true
  }, [])
  /** Set the bookmaker's one price for a whole saved bet (null clears it); false when invalid. */
  const setTotalOdds = useCallback((/** @type {string} */ id, /** @type {number | null} */ odds) => {
    if (odds != null && !isValidTotalOdds(odds)) return false
    setSaved((list) => list.map((x) => (x.id === id ? { ...x, totalOdds: odds } : x)))
    const bet = saved.find((x) => x.id === id)
    // Open in the builder with the same selections: the price goes there too, or saving would remove it.
    setSlip((s) => (s.id === id && bet && sameLegs(s.legs, bet.legs) ? { ...s, totalOdds: odds } : s))
    return true
  }, [saved])
  /** Record what the bookmaker paid when a bet was cashed out (null clears it). */
  const setCashOut = useCallback((/** @type {string} */ id, /** @type {number | null} */ amount) => {
    const value = amount == null ? null : Math.round(amount * 100) / 100
    if (value != null && !isValidCashOut(value)) return false
    setSaved((list) => list.map((x) => (x.id === id ? { ...x, cashOut: value } : x)))
    return true
  }, [])
  /** Store settled leg results on saved bets: `updates` maps id → results. */
  const recordResults = useCallback((/** @type {Map<string, Record<string, string>>} */ updates) => {
    if (!updates?.size) return
    setSaved((list) => list.map((x) => (updates.has(x.id) ? { ...x, results: cleanResults(updates.get(x.id), x.legs) } : x)))
  }, [])
  /** Merge restored entries: an entry with the same id is replaced; newest first; capped. */
  const importSaved = useCallback((/** @type {Saved[]} */ entries) => {
    setSaved((list) => {
      const incoming = new Map(entries.map((e) => [e.id, e]))
      const kept = list.filter((x) => !incoming.has(x.id))
      return capSaved([...incoming.values(), ...kept]
        .sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? ''))), cap.current)
    })
  }, [])
  const removeSaved = useCallback((/** @type {string} */ id) => {
    setSaved((list) => list.filter((x) => x.id !== id))
    setSlip((s) => (s.id === id ? { ...s, id: null } : s))
  }, [])

  return useMemo(() => ({
    slip, saved, canUndo: undoCount > 0, sync, importLocal, dismissImport, reloadSaved,
    add, remove, toggle, replace, setUserOdds, setStake, setCurrency, setName, clear, applySlip, loadLegs, undo,
    save, open, duplicate, removeSaved, setPlaced, importSaved, recordResults, setCashOut, track, setSavedStake, setTotalOdds, setSlipOdds, loads,
    has: (/** @type {string} */ key) => slip.legs.some((l) => l.key === key),
  }), [slip, saved, undoCount, sync, importLocal, dismissImport, reloadSaved, add, remove, toggle, replace, setUserOdds, setStake, setCurrency, setName, clear, applySlip, loadLegs, undo, save, open, duplicate, removeSaved, setPlaced, importSaved, recordResults, setCashOut, track, setSavedStake, setTotalOdds, setSlipOdds, loads])
}

/** @param {string} date */
const isSlateFor = (date) =>
  /** @param {unknown} d @returns {d is import('../../scripts/lib/slate.mjs').SlSlate} */
  (d) => {
    const s = /** @type {{ sports?: unknown, slateDate?: unknown } | null} */ (d)
    return Boolean(s) && typeof s === 'object' && Array.isArray(s?.sports) && s?.slateDate === date
  }

/**
 * Slates for the given dates, for grading legs (the current slate is passed in so
 * it is never refetched). Returns a Map date → slate of the ones that loaded.
 * @template {{ slateDate: string }} S
 * @param {Array<string | null | undefined>} dates @param {S | null | undefined} current
 * @returns {Map<string, S | import('../../scripts/lib/slate.mjs').SlSlate>}
 */
export function useSlates(dates, current) {
  const [loaded, setLoaded] = useState(() => /** @type {Map<string, import('../../scripts/lib/slate.mjs').SlSlate>} */ (new Map()))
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
    /** @type {Map<string, S | import('../../scripts/lib/slate.mjs').SlSlate>} */
    const m = new Map(loaded)
    if (current) m.set(current.slateDate, current)
    return m
  }, [loaded, current])
}
