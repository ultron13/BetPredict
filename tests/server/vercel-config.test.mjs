// V-1: vercel.json and .vercelignore. On Vercel the CDN serves the front end, so the security
// headers Helmet adds in the container route must be repeated in vercel.json; this test keeps
// the two identical. It also checks the routing patterns and that secrets are never uploaded.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import express from 'express'
import helmet from 'helmet'
import request from 'supertest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'))
const ignore = readFileSync(join(ROOT, '.vercelignore'), 'utf8').split('\n').map((l) => l.trim())
// Vercel's path patterns; the two used here are plain regular expressions over the path.
const matches = (source, path) => new RegExp(`^${source}$`).test(path)

describe('V-1 vercel.json', () => {
  it('builds into dist/ without the committed data snapshot (V-7)', () => {
    expect(config.buildCommand).toBe('npm run build:vercel')
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    expect(pkg.scripts['build:vercel']).toBe('vite build && node scripts/drop-static-data.mjs')
    expect(config.outputDirectory).toBe('dist')
    expect(existsSync(join(ROOT, 'api', 'index.mjs'))).toBe(true)
  })

  it('sends every /api path to the function with the original path, and nothing else', () => {
    const [api, spa] = config.rewrites
    expect(api).toEqual({ source: '/api/:path*', destination: '/api?__path=:path*' })
    for (const p of ['/', '/accumulators', '/admin', '/history/2026-12-10', '/apiary']) expect(matches(spa.source, p)).toBe(true)
    for (const p of ['/api/health', '/api/auth/login', '/api']) expect(matches(spa.source, p)).toBe(false)
    expect(spa.destination).toBe('/index.html')
  })

  it('gives the front end exactly the security headers Helmet gives it in the container route', async () => {
    const app = express().use(helmet()).get('/', (_req, res) => res.send('ok'))
    const res = await request(app).get('/')
    const helmetNames = Object.keys(res.headers).filter((h) => /^(content-security-policy|cross-origin-|origin-agent-cluster|referrer-policy|strict-transport-security|x-content-type-options|x-dns-prefetch-control|x-download-options|x-frame-options|x-permitted-cross-domain-policies|x-xss-protection)/.test(h))
    const fromHelmet = Object.fromEntries(helmetNames.map((h) => [h, res.headers[h]]))
    const rule = config.headers.find((h) => h.source === config.rewrites[1].source)
    const fromVercel = Object.fromEntries(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]))
    expect(fromVercel).toEqual(fromHelmet)
    expect(Object.keys(fromVercel)).toContain('content-security-policy')
  })

  it('declares no legacy crons (Schedules replace them, V-6) and no unknown top-level keys', () => {
    expect(config.crons).toBeUndefined()
    const known = new Set(['$schema', 'buildCommand', 'outputDirectory', 'rewrites', 'headers', 'functions', 'schedules'])
    expect(Object.keys(config).filter((k) => !known.has(k))).toEqual([])
  })
})

describe('V-1 .vercelignore', () => {
  it('never uploads .env or backups (the CLI only skips .env.local by default)', () => {
    for (const line of ['.env', '.env.*', 'backups', '.claude']) expect(ignore).toContain(line)
    expect(ignore).toContain('!.env.example')
  })
})
