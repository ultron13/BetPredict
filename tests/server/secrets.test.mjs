// SEC-03: no secret reaches an API response or the built frontend.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createApp } from '../../server/app.mjs'
import { assistantFromEnv } from '../../server/assistant.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'

const SECRET_KEYS = ['OPENROUTER_API_KEY', 'THE_ODDS_API_KEY', 'THESPORTSDB_KEY', 'ADMIN_PASSWORD']
const ROOT = join(import.meta.dirname, '..', '..')

const files = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? files(p) : [p]
})

describe('SEC-03 secrets', () => {
  it('API responses never contain the configured keys', async () => {
    const env = { OPENROUTER_API_KEY: 'sk-or-v1-SENTINELSECRET0123456789', OPENROUTER_MODEL: 'm/free' }
    const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
    const app = createApp({ store, db: createDb(memoryKv()), assistant: assistantFromEnv(env, { log: () => {} }), log: () => {} })
    const bodies = []
    for (const path of ['/api/health', '/api/assistant', '/api/auth/me', '/api/dates', '/api/stats', '/api/nope']) {
      const res = await request(app).get(path)
      bodies.push(JSON.stringify(res.headers) + res.text)
    }
    expect(bodies.join('\n').includes('SENTINELSECRET')).toBe(false)
  })

  it('the frontend source never reads a secret, and the build (when present) holds no configured key', () => {
    for (const f of files(join(ROOT, 'src'))) {
      const text = readFileSync(f, 'utf8')
      for (const k of SECRET_KEYS) expect(text.includes(k), `${f} mentions ${k}`).toBe(false)
      expect(/import\.meta\.env\.(?!DEV\b|PROD\b|MODE\b|BASE_URL\b)/.test(text), `${f} reads a custom import.meta.env value`).toBe(false)
    }
    const dist = join(ROOT, 'dist')
    if (!existsSync(dist)) return
    // Values configured in .env (if any) must not appear in any built file. Only a
    // boolean is asserted, so a failure never prints the secret itself.
    const envFile = join(ROOT, '.env')
    const values = existsSync(envFile)
      ? readFileSync(envFile, 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/)).filter(Boolean)
        .filter(([, k, v]) => SECRET_KEYS.includes(k) && v.length >= 8).map(([, k, v]) => [k, v.replace(/^['"]|['"]$/g, '')])
      : []
    for (const f of files(dist)) {
      const text = readFileSync(f, 'latin1')
      for (const [k, v] of values) expect(text.includes(v), `${f} contains the value of ${k}`).toBe(false)
      expect(/sk-or-v1-[A-Za-z0-9]{20,}/.test(text), `${f} contains an OpenRouter key`).toBe(false)
    }
  })
})
