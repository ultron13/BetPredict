import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadServerConfig } from '../../server/config.mjs'

const ENTRY = fileURLToPath(new URL('../../server/index.mjs', import.meta.url))

describe('loadServerConfig', () => {
  it('B-31-b-1: MFA_KEY is optional and must be 32 bytes in base64 or hex', () => {
    expect(loadServerConfig({}).config.mfaKey).toBeNull()
    expect(loadServerConfig({}).warnings.join(' ')).toMatch(/MFA_KEY is not set/)
    const b64 = Buffer.alloc(32, 7).toString('base64')
    expect(loadServerConfig({ MFA_KEY: b64 }).config.mfaKey).toEqual(Buffer.alloc(32, 7))
    expect(loadServerConfig({ MFA_KEY: 'ab'.repeat(32) }).config.mfaKey).toEqual(Buffer.alloc(32, 0xab))
    for (const bad of ['short', Buffer.alloc(16).toString('base64'), 'zz'.repeat(32)]) {
      const r = loadServerConfig({ MFA_KEY: bad })
      expect(r.errors.join(' ')).toMatch(/MFA_KEY must be 32 bytes/)
      expect(r.errors.join(' ')).not.toContain(bad) // never echo a secret
    }
  })
  it('admin two-step requirement: off unless ADMIN_REQUIRE_MFA=1, which needs MFA_KEY', () => {
    expect(loadServerConfig({}).config.adminRequireMfa).toBe(false)
    expect(loadServerConfig({ ADMIN_REQUIRE_MFA: '0' }).config.adminRequireMfa).toBe(false)
    const key = Buffer.alloc(32, 7).toString('base64')
    const on = loadServerConfig({ ADMIN_REQUIRE_MFA: '1', MFA_KEY: key })
    expect([on.config.adminRequireMfa, on.errors]).toEqual([true, []])
    // Without MFA_KEY no admin could ever turn two-step sign-in on: every admin locked out.
    expect(loadServerConfig({ ADMIN_REQUIRE_MFA: '1' }).errors.join(' ')).toMatch(/ADMIN_REQUIRE_MFA=1 needs MFA_KEY/)
    expect(loadServerConfig({ ADMIN_REQUIRE_MFA: 'yes', MFA_KEY: key }).errors.join(' ')).toMatch(/ADMIN_REQUIRE_MFA must be 1 or 0/)
  })
  it('takes the documented defaults when nothing is set', () => {
    const { config, errors } = loadServerConfig({})
    expect(errors).toEqual([])
    expect(config).toMatchObject({
      port: 3001, rateLimitPerMin: 120, assistantRatePerMin: 10, autoUpdateMinutes: 60,
      redisUrl: 'redis://127.0.0.1:6379', trustProxy: false, corsOrigin: '*', secureCookie: false, production: false,
    })
  })

  it('reports every malformed number instead of quietly using the default', () => {
    const { errors } = loadServerConfig({ PORT: '30O1', RATE_LIMIT_PER_MIN: '0', ASSISTANT_RATE_PER_MIN: '-1', AUTO_UPDATE_MINUTES: '1.5' })
    expect(errors).toHaveLength(4)
    expect(errors.join('\n')).toMatch(/PORT.*30O1/)
    expect(errors.join('\n')).toMatch(/RATE_LIMIT_PER_MIN/)
    expect(loadServerConfig({ PORT: '70000' }).errors[0]).toMatch(/PORT/)
  })

  it('checks LOG_LEVEL and LOG_FORMAT (any case for the level)', () => {
    expect(loadServerConfig({ LOG_LEVEL: 'verbose' }).errors[0]).toMatch(/LOG_LEVEL must be one of debug, info, warn, error/)
    expect(loadServerConfig({ LOG_FORMAT: 'xml' }).errors[0]).toMatch(/LOG_FORMAT must be json or pretty/)
    expect(loadServerConfig({ LOG_LEVEL: 'WARN', LOG_FORMAT: 'pretty' }).errors).toEqual([])
  })

  it('accepts 0 to switch the automatic update off', () => {
    expect(loadServerConfig({ AUTO_UPDATE_MINUTES: '0' }).config.autoUpdateMinutes).toBe(0)
  })

  it('checks REDIS_URL, TRUST_PROXY, APP_URL and SLATE_TZ', () => {
    expect(loadServerConfig({ REDIS_URL: 'http://x' }).errors[0]).toMatch(/REDIS_URL/)
    expect(loadServerConfig({ REDIS_URL: 'rediss://cache.example:6380' }).errors).toEqual([])
    expect(loadServerConfig({ TRUST_PROXY: '10.0.0.0/8, loopback' }).errors).toEqual([])
    expect(loadServerConfig({ TRUST_PROXY: 'yes please' }).errors[0]).toMatch(/TRUST_PROXY/)
    expect(loadServerConfig({ TRUST_PROXY: '10.0.0.0/33' }).errors[0]).toMatch(/TRUST_PROXY/)
    expect(loadServerConfig({ TRUST_PROXY: '1' }).config.trustProxy).toBe(1)
    expect(loadServerConfig({ APP_URL: 'not a url' }).errors[0]).toMatch(/APP_URL/)
    expect(loadServerConfig({ SLATE_TZ: 'Mars/Olympus' }).errors[0]).toMatch(/SLATE_TZ/)
    expect(loadServerConfig({ SLATE_TZ: 'Europe/London' }).errors).toEqual([])
  })

  describe('CORS (B-17)', () => {
    it('allows no cross-origin readers in production unless named', () => {
      expect(loadServerConfig({ NODE_ENV: 'production' }).config.corsOrigin).toBe(false)
    })
    it('keeps * in development', () => {
      expect(loadServerConfig({}).config.corsOrigin).toBe('*')
    })
    it('takes a list of origins and rejects paths and trailing slashes', () => {
      expect(loadServerConfig({ CORS_ORIGIN: 'https://a.example, http://localhost:5173' }).config.corsOrigin)
        .toEqual(['https://a.example', 'http://localhost:5173'])
      expect(loadServerConfig({ CORS_ORIGIN: 'https://a.example/' }).errors[0]).toMatch(/CORS_ORIGIN/)
      expect(loadServerConfig({ CORS_ORIGIN: 'a.example' }).errors[0]).toMatch(/CORS_ORIGIN/)
    })
    it('warns about an explicit * in production', () => {
      const { config, warnings } = loadServerConfig({ NODE_ENV: 'production', CORS_ORIGIN: '*' })
      expect(config.corsOrigin).toBe('*')
      expect(warnings.join('\n')).toMatch(/CORS_ORIGIN=\*/)
    })
  })

  it('makes cookies Secure in production and warns when they are not', () => {
    expect(loadServerConfig({ NODE_ENV: 'production' }).config.secureCookie).toBe(true)
    expect(loadServerConfig({ SECURE_COOKIES: '1' }).config.secureCookie).toBe(true)
    expect(loadServerConfig({}).warnings.join('\n')).toMatch(/plain HTTP/)
  })

  it('warns about plain redis:// to a public host in production only', () => {
    const warns = (/** @type {string} */ url, /** @type {Record<string, string>} */ env = { NODE_ENV: 'production' }) => loadServerConfig({ ...env, REDIS_URL: url }).warnings.join('\n')
    expect(warns('redis://cache.example.com:6379')).toMatch(/rediss/)
    expect(warns('redis://8.8.8.8:6379')).toMatch(/rediss/)
    expect(warns('redis://cache.example.com:6379', {})).not.toMatch(/rediss/)
    for (const url of ['redis://redis:6379', 'redis://10.1.2.3', 'redis://172.20.0.2', 'redis://192.168.1.5', 'redis://127.0.0.1', 'redis://[::1]:6379', 'rediss://cache.example.com']) {
      expect(warns(url), url).not.toMatch(/rediss/)
    }
  })
})

describe('server startup', () => {
  it('refuses to start with a bad setting and says which one', () => {
    const run = spawnSync(process.execPath, [ENTRY], {
      env: { PATH: process.env.PATH, PORT: 'abc', REDIS_URL: 'redis://127.0.0.1:6399', AUTO_UPDATE_MINUTES: '0' },
      encoding: 'utf8', timeout: 15_000,
    })
    expect(run.status).toBe(1)
    expect(run.stderr).toMatch(/config_invalid/)
    expect(run.stderr).toMatch(/PORT/)
  })
})

describe('V-17 REDIS_URL on Vercel and in production', () => {
  const base = { NODE_ENV: 'production', TRUST_PROXY: '1' }
  it('on Vercel a missing REDIS_URL is an error that names it (localhost Redis cannot exist there)', () => {
    const { errors } = loadServerConfig({ ...base, VERCEL: '1' })
    expect(errors).toContainEqual(expect.stringMatching(/^REDIS_URL is not set/))
  })
  it('on Vercel a set REDIS_URL is fine', () => {
    const { errors } = loadServerConfig({ ...base, VERCEL: '1', REDIS_URL: 'rediss://default:pw@example.upstash.io:6379' })
    expect(errors.filter((e) => e.startsWith('REDIS_URL'))).toEqual([])
  })
  it('in production elsewhere a missing REDIS_URL is a warning, and the local default still applies', () => {
    const { errors, warnings, config } = loadServerConfig(base)
    expect(errors.filter((e) => e.startsWith('REDIS_URL'))).toEqual([])
    expect(warnings).toContainEqual(expect.stringMatching(/^REDIS_URL is not set/))
    expect(config.redisUrl).toBe('redis://127.0.0.1:6379')
  })
  it('in development a missing REDIS_URL stays silent', () => {
    const { warnings } = loadServerConfig({})
    expect(warnings.filter((w) => w.startsWith('REDIS_URL'))).toEqual([])
  })
})
