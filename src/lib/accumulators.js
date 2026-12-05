// Client for the signed-in user's saved accumulators (server/accumulators.mjs).

export class SyncError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function call(method, path, body) {
  let res
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new SyncError(0, 'Could not reach the server.')
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new SyncError(res.status, data?.message || `The server answered ${res.status}.`)
  return data
}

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
