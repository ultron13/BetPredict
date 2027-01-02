// Client for the signed-in user's saved accumulators (server/accumulators.mjs).

import { ApiError, apiCall as call, idempotencyKey } from './http.js'
import { sanitizeSlip, isValidCashOut } from '../../shared/slip-fields.mjs'

export { ApiError as SyncError }

/**
 * A saved accumulator as the app keeps it (useSlip.js) and as the server sends it.
 * @typedef {{ id?: string, name?: string | null, legs?: unknown[], stake?: number | null, totalOdds?: number | null, currency?: string | null,
 *   placedAt?: string | null, cashOut?: unknown, results?: Record<string, unknown>, source?: string | null,
 *   rev?: unknown, updatedAt?: string | null, createdAt?: string | null }} SavedAcca
 */

/** Fields the server stores; results are graded on the server and never sent. @param {SavedAcca} s */
export const syncFields = (s) => ({ name: s.name ?? '', legs: s.legs ?? [], stake: s.stake ?? null, totalOdds: s.totalOdds ?? null, currency: s.currency ?? '', placedAt: s.placedAt ?? null, cashOut: s.cashOut ?? null })

/**
 * A server accumulator in the shape the app keeps saved accumulators in. Its legs, stake and
 * currency pass the same check as those read from local storage (`sanitizeSlip`), as do its
 * placed date and cash-out amount, and only text grades are kept from its results.
 */
export const fromServer = (/** @type {SavedAcca} */ a) => ({
  ...syncFields(a), totalOdds: null, ...sanitizeSlip(a), id: String(a.id), name: a.name || 'Untitled', savedAt: a.updatedAt ?? a.createdAt ?? null,
  placedAt: typeof a.placedAt === 'string' ? a.placedAt : null, cashOut: isValidCashOut(a.cashOut) ? a.cashOut : null,
  results: /** @type {Record<string, string>} */ (Object.fromEntries(Object.entries(a.results ?? {}).filter(([, v]) => typeof v === 'string'))),
  source: a.source ?? 'custom', rev: typeof a.rev === 'number' && Number.isInteger(a.rev) ? a.rev : null,
})

export const remoteAccumulators = {
  list: async () => /** @type {SavedAcca[]} */ (await call('GET', '/api/accumulators')).map(fromServer),
  // Keyed by the local id: if the answer is lost and the call retried, the server returns the
  // accumulator it already made instead of saving a duplicate (server/idempotency.mjs).
  create: async (/** @type {SavedAcca} */ s) => fromServer(await call('POST', '/api/accumulators', { ...syncFields(s), ...(s.source ? { source: s.source } : {}) }, { idempotencyKey: s.id ? idempotencyKey('acca-create', s.id) : null })),
  /** `ifRev`: the revision this edit is based on; a stale one is refused with 409 'conflict' (B-04). */
  update: async (/** @type {string} */ id, /** @type {SavedAcca} */ s, /** @type {unknown} */ ifRev) => fromServer(await call('PUT', `/api/accumulators/${encodeURIComponent(id)}`, { ...syncFields(s), ...(Number.isInteger(ifRev) ? { ifRev } : {}) })),
  remove: (/** @type {string} */ id) => call('DELETE', `/api/accumulators/${encodeURIComponent(id)}`),
  importItems: (/** @type {SavedAcca[]} */ items) => call('POST', '/api/accumulators/import', { items: items.map((s) => ({ ...syncFields(s), id: s.id, ...(s.source ? { source: s.source } : {}) })) }),
}
