// 2026-12-14: after express-rate-limit 8.7 (PR #155) every production run logged
// "WRN_ERL_DEPRECATED_DEFAULT_EXPORT": app.mjs and admin.mjs used its default export.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'

describe('the server uses no deprecated library API', () => {
  it('building the app and answering a request emits no deprecation warning', async () => {
    const warnings = []
    const onWarning = (w) => warnings.push(`${w.name}: ${w.code ?? ''} ${w.message}`)
    process.on('warning', onWarning)
    try {
      const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
      const app = createApp({ store, log: () => {} })
      await request(app).get('/api/dates')
      await new Promise((r) => setImmediate(r)) // warnings are emitted on the next tick
    } finally {
      process.off('warning', onWarning)
    }
    expect(warnings.filter((w) => /deprecat/i.test(w))).toEqual([])
  })
})
