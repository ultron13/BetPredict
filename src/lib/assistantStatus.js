// Whether the server has an assistant configured (GET /api/assistant). Split from
// src/lib/assistant.js so the main chunk does not load the assistant's client code.

/**
 * Whether the server has an assistant configured. Never throws.
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function assistantStatus({ signal } = {}) {
  try {
    const res = await fetch('/api/assistant', { signal, cache: 'no-store', headers: { Accept: 'application/json' } })
    const type = res.headers.get('content-type') || ''
    if (!res.ok || !type.includes('json')) return { configured: false }
    return await res.json()
  } catch {
    return { configured: false }
  }
}
