// Iteration 136: publishing the legal pages is what makes the real server ask for the terms.
import { it, expect, vi, afterEach } from 'vitest'
import request from 'supertest'
import { problemType } from '../../shared/problem.mjs'

afterEach(() => { vi.doUnmock('../../shared/pages.mjs'); vi.resetModules() })

it.each([[true], [false]])('LEGAL_PUBLISHED %s', async (published) => {
  vi.resetModules()
  vi.doMock('../../shared/pages.mjs', async (load) => ({ .../** @type {object} */ (await load()), LEGAL_PUBLISHED: published }))
  const { buildApp } = await import('../../server/build.mjs')
  // No database: a sign-up refused for its terms never gets that far.
  const { app } = buildApp({ env: { REDIS_URL: 'redis://127.0.0.1:1' }, root: '/nonexistent', runtime: 'vercel', log: /** @type {typeof import('../../server/build.mjs').defaultLog} */ (/** @type {unknown} */ (() => {})), store: /** @type {typeof import('../../scripts/lib/store.mjs')} */ (/** @type {unknown} */ ({ getClient: async () => { throw new Error('down') } })) })
  const res = await request(/** @type {import('express').Express} */ (app)).post('/api/auth/register').set('X-Requested-With', 'BetPredict').send({ email: 'ann@example.com', password: 'correct horse battery', acceptTerms: '2000-01-01' })
  if (published) expect([res.status, res.body.type]).toEqual([409, problemType('terms_changed')])
  else expect(res.status).toBeGreaterThanOrEqual(500) // the terms are not asked for: only the missing database stops it
}, 20_000)
