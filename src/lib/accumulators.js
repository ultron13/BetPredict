// Client for the signed-in user's saved accumulators (server/accumulators.mjs).

import { ApiError, apiCall as call, idempotencyKey } from './http.js'

export { ApiError as SyncError }

/** Fields the server stores; results are graded on the server and never sent. */
export const syncFields = (s) => ({ name: s.name ?? '', legs: s.legs ?? [], stake: s.stake ?? null, currency: s.currency ?? '', placedAt: s.placedAt ?? null, cashOut: s.cashOut ?? null })

/** A server accumulator in the shape the app keeps saved accumulators in. */
export const fromServer = (a) => ({
  ...syncFields(a), id: a.id, name: a.name || 'Untitled', savedAt: a.updatedAt ?? a.createdAt ?? null,
  results: a.results ?? {}, source: a.source ?? 'custom', rev: Number.isInteger(a.rev) ? a.rev : null,
})

export const remoteAccumulators = {
  list: async () => (await call('GET', '/api/accumulators')).map(fromServer),
  // Keyed by the local id: if the answer is lost and the call retried, the server returns the
  // accumulator it already made instead of saving a duplicate (server/idempotency.mjs).
  create: async (s) => fromServer(await call('POST', '/api/accumulators', { ...syncFields(s), ...(s.source ? { source: s.source } : {}) }, s.id ? { idempotencyKey: idempotencyKey('acca-create', s.id) } : {})),
  /** `ifRev`: the revision this edit is based on; a stale one is refused with 409 'conflict' (B-04). */
  update: async (id, s, ifRev) => fromServer(await call('PUT', `/api/accumulators/${encodeURIComponent(id)}`, { ...syncFields(s), ...(Number.isInteger(ifRev) ? { ifRev } : {}) })),
  remove: (id) => call('DELETE', `/api/accumulators/${encodeURIComponent(id)}`),
  importItems: (items) => call('POST', '/api/accumulators/import', { items: items.map((s) => ({ ...syncFields(s), id: s.id, results: s.results ?? {}, ...(s.source ? { source: s.source } : {}) })) }),
}
