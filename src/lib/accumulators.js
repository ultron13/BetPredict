// Client for the signed-in user's saved accumulators (server/accumulators.mjs).

import { ApiError, apiCall as call } from './http.js'

export { ApiError as SyncError }

/** Fields the server stores; results are graded on the server and never sent. */
export const syncFields = (s) => ({ name: s.name ?? '', legs: s.legs ?? [], stake: s.stake ?? null, currency: s.currency ?? '', placedAt: s.placedAt ?? null, cashOut: s.cashOut ?? null })

/** A server accumulator in the shape the app keeps saved accumulators in. */
export const fromServer = (a) => ({
  ...syncFields(a), id: a.id, name: a.name || 'Untitled', savedAt: a.updatedAt ?? a.createdAt ?? null,
  results: a.results ?? {}, source: a.source ?? 'custom',
})

export const remoteAccumulators = {
  list: async () => (await call('GET', '/api/accumulators')).map(fromServer),
  create: async (s) => fromServer(await call('POST', '/api/accumulators', { ...syncFields(s), ...(s.source ? { source: s.source } : {}) })),
  update: async (id, s) => fromServer(await call('PUT', `/api/accumulators/${encodeURIComponent(id)}`, syncFields(s))),
  remove: (id) => call('DELETE', `/api/accumulators/${encodeURIComponent(id)}`),
  importItems: (items) => call('POST', '/api/accumulators/import', { items: items.map((s) => ({ ...syncFields(s), id: s.id, results: s.results ?? {} })) }),
}
