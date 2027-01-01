// The reader's own calls (iteration 207), kept in this browser; what a call is and how it is settled: shared/calls.mjs.
import { callKey, cleanCalls, settleCalls, withCall } from '../../shared/calls.mjs'
import { browserStore } from '../lib/browserStore.js'

/** @typedef {import('../../shared/calls.mjs').Call} Call */
export const CALLS_KEY = 'betpredict.calls'

const store = browserStore(CALLS_KEY, (raw) => cleanCalls(JSON.parse(raw ?? '[]')), /** @type {Call[]} */ ([]), JSON.stringify)
export const useCalls = store.use

/** 'closed' once the match has started; 'visit' when the browser would not store it. @param {Call} call @returns {'kept' | 'visit' | 'closed'} */
export function saveCall(call) {
  const next = withCall(store.get(), call)
  if (next === store.get()) return 'closed'
  return store.set(next) ? 'kept' : 'visit'
}
/** @param {Call} call */
export const removeCall = (call) => store.set(store.get().filter((c) => callKey(c) !== callKey(call)))
export const clearCalls = () => store.set([])

/** Keep the results these days hold. @param {Parameters<typeof settleCalls>[1]} slates */
export function keepResults(slates) {
  const next = settleCalls(store.get(), slates)
  if (next !== store.get()) store.set(next)
}
