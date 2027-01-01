// The reader's own calls (iteration 207): in this browser while signed out, in the account while signed in
// (iteration 210, server/calls.mjs). What a call is and how it is settled: shared/calls.mjs.
import { useEffect, useSyncExternalStore } from 'react'
import { callKey, cleanCalls, settleCalls, withCall } from '../../shared/calls.mjs'
import { apiCall } from '../lib/http.js'
import { browserStore } from '../lib/browserStore.js'
import { useAuth } from './useAuth.js'

/** @typedef {import('../../shared/calls.mjs').Call} Call */
export const CALLS_KEY = 'betpredict.calls'
/** How long the account's list is shown without asking for it again. */
const FRESH_MS = 60_000

const store = browserStore(CALLS_KEY, (raw) => cleanCalls(JSON.parse(raw ?? '[]')), /** @type {Call[]} */ ([]), JSON.stringify)

/** @typedef {{ userId: string | null, calls: Call[] | null, error: string, at: number }} Account `calls`: null until they have come */
/** @type {Account} */
const NONE = { userId: null, calls: null, error: '', at: 0 }
let account = NONE
/** @type {Set<() => void>} */
const listeners = new Set()
const show = (/** @type {Account} */ next) => { account = next; listeners.forEach((l) => l()) }
const subscribe = (/** @type {() => void} */ l) => { listeners.add(l); return () => { listeners.delete(l) } }

// One request at a time: each answer is the whole list, and one that left before a change would undo it on screen.
/** @type {Promise<unknown>} */
let last = Promise.resolve()
/** @param {string} userId @param {string} method @param {string} [path] @param {unknown} [body] @returns {Promise<void>} */
function ask(userId, method, path = '', body = undefined) {
  const run = last.then(async () => {
    // Not sent, so nobody may take it for done: calls being moved would be gone from both places (iteration 212).
    if (account.userId !== userId) throw new Error('you are no longer signed in.')
    const calls = cleanCalls((await apiCall(method, `/api/calls${path}`, body))?.calls)
    if (account.userId === userId) show({ userId, calls, error: '', at: Date.now() })
  })
  last = run.catch(() => {})
  return run
}
const load = (/** @type {string} */ userId) => {
  show({ ...account, error: '', at: Date.now() })
  ask(userId, 'GET').catch((/** @type {Error} */ e) => { if (account.userId === userId) show({ ...account, error: e.message, at: 0 }) })
}

/**
 * The calls, where they are kept, and what can be done with them. A change to the account's rejects when it
 * was not saved.
 * `status`: 'loading' while it is not known who is signed in, or their calls have not come yet
 */
export function useCalls() {
  const auth = useAuth()
  const local = store.use()
  const mine = useSyncExternalStore(subscribe, () => account, () => NONE)
  const userId = auth?.user?.id ?? null
  useEffect(() => {
    if (account.userId !== userId) show({ ...NONE, userId })
    if (userId && Date.now() - account.at > FRESH_MS) load(userId)
  }, [userId])

  if (userId) {
    const own = mine.userId === userId ? mine : NONE
    return {
      kept: /** @type {const} */ ('account'),
      calls: own.calls ?? [],
      status: own.calls ? 'ready' : own.error ? 'error' : 'loading',
      error: own.error,
      retry: () => load(userId),
      /** @param {Call} call @returns {Promise<'kept' | 'visit' | 'closed'>} */
      save: async (call) => {
        if (!(Date.parse(call.kickoffUtc) > Date.now())) return 'closed'
        try { await ask(userId, 'POST', '', { call }) } catch (e) {
          if (/** @type {{ code?: unknown }} */ (e).code === 'started') return 'closed'
          throw e
        }
        return 'kept'
      },
      /** @param {Call} c */
      remove: (c) => ask(userId, 'DELETE', `/${[c.date, c.sport, c.matchId].map(encodeURIComponent).join('/')}`),
      clear: () => ask(userId, 'DELETE'),
      /** Made in this browser while signed out, and not in the account. */
      waiting: own.calls ? local.length : 0,
      /** Moved, not copied: somebody else may use this browser next. Gone from here only once the account has them. */
      moveIn: async () => {
        await ask(userId, 'POST', '/import', { calls: local })
        // One made in another tab meanwhile was not sent, so it stays.
        const sent = new Set(local.map((c) => `${callKey(c)}|${c.at}`))
        store.set(store.get().filter((c) => !sent.has(`${callKey(c)}|${c.at}`)))
      },
    }
  }
  return {
    kept: /** @type {const} */ ('browser'),
    calls: local,
    status: auth?.status === 'loading' ? 'loading' : 'ready',
    error: '',
    retry: () => {},
    /** 'closed' once the match has started; 'visit' when the browser would not store it. @param {Call} call @returns {Promise<'kept' | 'visit' | 'closed'>} */
    save: async (call) => {
      const next = withCall(store.get(), call)
      if (next === store.get()) return 'closed'
      return store.set(next) ? 'kept' : 'visit'
    },
    /** @param {Call} call */
    remove: async (call) => { store.set(store.get().filter((c) => callKey(c) !== callKey(call))) },
    clear: async () => { store.set([]) },
    waiting: 0,
    moveIn: async () => {},
  }
}

/** Keep the results these days hold, for the calls in this browser. @param {Parameters<typeof settleCalls>[1]} slates */
export function keepResults(slates) {
  const next = settleCalls(store.get(), slates)
  if (next !== store.get()) store.set(next)
}
