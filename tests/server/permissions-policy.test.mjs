// S-12: Permissions-Policy turns off browser features BetPredict never uses (OWASP HTTP
// Headers Cheat Sheet, read 2026-12-11). TEST.md S12-1.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { PERMISSIONS_POLICY } from '../../server/security-headers.mjs'

describe('Permissions-Policy (S12-1)', () => {
  it('disables camera, microphone, geolocation, payment and USB', () => {
    expect(PERMISSIONS_POLICY).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  })
  it('is sent on API responses, errors included', async () => {
    const store = { ping: async () => true, listDates: async () => [], getSlate: async () => null }
    const app = createApp({ store, distDir: '/nonexistent', log: () => {}, loadModel: async () => null })
    for (const path of ['/api/health', '/api/live', '/api/no-such-route']) {
      const res = await request(app).get(path)
      expect(res.headers['permissions-policy'], path).toBe(PERMISSIONS_POLICY)
    }
  })
})
