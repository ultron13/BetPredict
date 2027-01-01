// The mixed accumulators of the day shown (iteration 194). They are more than half of the day's data and only the
// Mixed view shows them, so the day says how many batches there are and this asks for them when that view opens.
import { useCallback, useEffect, useState } from 'react'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { fetchJson, mixedUrl } from '../lib/api.js'

/** @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate */
/** @typedef {NonNullable<NonNullable<Slate['mixed']>['batches']>} Batches */
/** @typedef {{ status: 'loading' | 'ready' | 'error', batches: Batches, error?: unknown, retry: () => void }} Mixed */

/**
 * @param {Slate} slate
 * @param {{ wanted: boolean, dated: boolean }} view `wanted`: the Mixed view is open; `dated`: the address names a day
 * @returns {Mixed}
 */
export function useMixed(slate, { wanted, dated }) {
  // A saved day's file, and a server from before, carry the batches themselves.
  const own = slate.mixed?.batches
  const ask = wanted && !own && Boolean(slate.mixedBatches)
  const [got, setGot] = useState(/** @type {{ of: Slate | null, batches: Batches, error?: unknown }} */ ({ of: null, batches: [] }))
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!ask) return undefined
    const ctrl = new AbortController()
    fetchJson(mixedUrl(dated ? slate.slateDate : null), { signal: ctrl.signal })
      .then((raw) => {
        const day = normalizeSlate(/** @type {Slate | null} */ (raw))
        // The copy kept for offline use can be another day's.
        if (day?.slateDate !== slate.slateDate || !Array.isArray(day.mixed?.batches)) throw new Error('The mixed accumulators of this day did not arrive.')
        if (!ctrl.signal.aborted) setGot({ of: slate, batches: day.mixed.batches })
      })
      .catch((/** @type {unknown} */ error) => { if (!ctrl.signal.aborted) setGot((g) => ({ of: slate, batches: g.of?.slateDate === slate.slateDate ? g.batches : [], error })) })
    return () => ctrl.abort()
  }, [ask, dated, slate, attempt])
  const retry = useCallback(() => { setGot({ of: null, batches: [] }); setAttempt((n) => n + 1) }, [])
  if (!ask) return { status: 'ready', batches: own ?? [], retry }
  // While a refreshed day loads its batches again, or when that fails, those of the same day stay.
  if (got.of?.slateDate === slate.slateDate && got.batches.length) return { status: 'ready', batches: got.batches, retry }
  return got.of === slate && got.error !== undefined ? { status: 'error', batches: [], error: got.error, retry } : { status: 'loading', batches: [], retry }
}
