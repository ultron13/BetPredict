// V-1: vercel.json and .vercelignore. On Vercel the CDN serves the front end, so the security
// headers Helmet adds in the container route must be repeated in vercel.json; this test keeps
// the two identical. It also checks the routing patterns and that secrets are never uploaded.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import express from 'express'
import helmet from 'helmet'
import { permissionsPolicy, PERMISSIONS_POLICY, HELMET_OPTIONS } from '../../server/security-headers.mjs'
import request from 'supertest'
import { CRON_TASKS_DEFERRED, CRON_DAILY, CRON_DIRECT } from '../../server/cron.mjs'
import { BREAK_COOKIE } from '../../server/auth.mjs'
import { PAGE_PATHS } from '../../shared/pages.mjs'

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
    for (const p of ['/accumulators', '/admin', '/results']) expect(matches(spa.source, p)).toBe(true)
    for (const p of ['/api/health', '/api/auth/login', '/api']) expect(matches(spa.source, p)).toBe(false)
    expect(spa.destination).toBe('/index.html')
  })

  it('sends a share link to the function with its values (iteration 156)', async () => {
    const { restoreApiPath } = await import('../../server/vercel.mjs')
    expect(config.rewrites.find((/** @type {{ source: string }} */ r) => r.source === '/share')).toEqual({ source: '/share', destination: '/api?__path=share' })
    const req = { url: '/api?__path=share&date=2026-12-27&size=6' }
    restoreApiPath(req)
    expect(req.url).toBe('/api/share?date=2026-12-27&size=6')
  })

  // Code review F10, confirmed live on 2026-12-28: the CDN answered a browser on a break from its
  // cache, without the function that refuses it. Vercel applies redirects before its cache.
  it('turns a browser on a break away from every address the CDN caches (iteration 164)', () => {
    expect(config.redirects).toHaveLength(1)
    const [rule] = config.redirects
    expect(rule).toMatchObject({ has: [{ type: 'cookie', key: BREAK_COOKIE }], destination: '/api/on-break', permanent: false })
    const app = readFileSync(join(ROOT, 'server', 'app.mjs'), 'utf8')
    const cached = app.split(/\n {2}app\.(?=get\()/).slice(1).filter((r) => r.includes('PUBLIC_CACHE')).map((r) => /^get\('([^']+)'/.exec(r)?.[1] ?? '')
    expect(cached.length).toBeGreaterThanOrEqual(7)
    for (const p of cached) expect(matches(rule.source, p), p).toBe(true)
    // Live 2026-12-28 (iteration 165): the cache also answered these spellings of the same addresses,
    // so the rule refuses everything but what a break leaves open, not a list of addresses.
    for (const p of ['/api', '/api/', '/api/index', '/api/index.mjs', '/api/Slate', '/api/slate/', '/api/slate%2F', '/api/accumulators%2Fhistory', '/api/accumulators', '/api/healthy', '/api/authors']) {
      expect(matches(rule.source, p), p).toBe(true)
    }
    // Open: signing in or out, the admin console, the schedules, and what the server's own check lets through.
    const open = [...(/EXCLUSION_OPEN = new Set\(\[([^\]]+)\]/.exec(app)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1])
    expect(open).toContain('/api/health')
    for (const p of [...open, '/api/on-break', '/api/share', '/api/auth/session', '/api/auth/logout', '/api/admin/users', '/api/cron/settle']) expect(matches(rule.source, p), p).toBe(false)
    for (const p of ['/', '/share', '/apiary', '/predictions', '/assets/api.js']) expect(matches(rule.source, p), p).toBe(false)
  })

  // 2026-12-13: on production a missing /assets file (an old bundle name after a deploy) was
  // answered with index.html, status 200 and the one-year immutable cache header of /assets;
  // /robots.txt and /favicon.ico were index.html too. As in the container route, only page
  // paths fall back to the app; a missing file is the platform's 404.
  it('never answers a missing file with the app page', () => {
    const [, spa] = config.rewrites
    for (const p of ['/assets/index-OLDHASH.js', '/assets/Results-x.css', '/data/slate.json', '/robots.txt', '/favicon.ico', '/sitemap.xml', '/apple-touch-icon.png']) {
      expect(matches(spa.source, p)).toBe(false)
    }
    // Every page but "/" (served as the index.html file itself) is rewritten to the app.
    for (const r of PAGE_PATHS.filter((p) => p !== '/')) expect(matches(spa.source, r)).toBe(true)
  })

  // Live 2026-12-14: every unknown path (/nope, /predictions/extra) was the app with status 200,
  // a soft 404 that crawlers index and monitors miss. Only pages are rewritten; anything else
  // falls to dist/404.html, the same shell, which Vercel serves with 404 (vercel.com/docs/routing/custom-404-pages).
  it('rewrites only the page paths, so any other path is a real 404 with the app shell', () => {
    const [, spa] = config.rewrites
    for (const p of ['/nope', '/predictions/extra', '/history/2026-12-10', '/apiary', '/Predictions', '/admin/x']) expect(matches(spa.source, p)).toBe(false)
    expect(config.rewrites.filter((r) => r.destination === '/index.html')).toHaveLength(1) // no catch-all behind it
    const vite = readFileSync(join(ROOT, 'vite.config.js'), 'utf8')
    expect(vite).toMatch(/copyFileSync\(join\(outDir, 'index\.html'\), join\(outDir, '404\.html'\)\)/)
  })

  // B-44 (2026-12-14): the /assets header rule made a missing bundle's 404 "immutable" for a
  // year. Rewrites apply only when no file exists, and a function's Cache-Control wins over
  // vercel.json (vercel.com/docs/caching/cache-control-headers), so missing assets go to the function.
  it('sends a missing /assets file to the function, which answers 404 with no-store', async () => {
    const rule = config.rewrites.find((r) => r.source === '/assets/:path*')
    expect(rule).toEqual({ source: '/assets/:path*', destination: '/api?__path=missing-asset' })
    expect(config.rewrites.indexOf(rule)).toBe(config.rewrites.length - 1)
    const { restoreApiPath } = await import('../../server/vercel.mjs')
    const req = { url: '/api?__path=missing-asset' }
    restoreApiPath(req)
    expect(req.url).toBe('/api/missing-asset')
  })

  it('gives the front end exactly the security headers Helmet gives it in the container route', async () => {
    const app = express().use(helmet(HELMET_OPTIONS)).use(permissionsPolicy).get('/', (_req, res) => res.send('ok'))
    const res = await request(app).get('/')
    const helmetNames = Object.keys(res.headers).filter((h) => /^(content-security-policy|cross-origin-|origin-agent-cluster|referrer-policy|strict-transport-security|x-content-type-options|x-dns-prefetch-control|x-download-options|x-frame-options|x-permitted-cross-domain-policies|x-xss-protection|permissions-policy)/.test(h))
    const fromHelmet = Object.fromEntries(helmetNames.map((h) => [h, res.headers[h]]))
    const rule = config.headers.find((h) => h.source === '/((?!api/|api$).*)') // every front-end response, files included
    const fromVercel = Object.fromEntries(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]))
    expect(fromVercel).toEqual(fromHelmet)
    expect(Object.keys(fromVercel)).toContain('content-security-policy')
    // S12-1: and the Permissions-Policy, which Helmet does not send
    expect(fromVercel['permissions-policy']).toBe(PERMISSIONS_POLICY)
  })

  it('declares no legacy crons (Schedules replace them, V-6) and no unknown top-level keys', () => {
    expect(config.crons).toBeUndefined()
    const known = new Set(['$schema', 'buildCommand', 'outputDirectory', 'redirects', 'rewrites', 'headers', 'functions', 'schedules', 'git'])
    expect(Object.keys(config).filter((k) => !known.has(k))).toEqual([])
  })

  it('Git deploys only main (production); other branches make no preview (owner, 2026-12-10)', () => {
    // Any matching rule that is true wins (Vercel docs), and unlisted branches default to
    // true, so the catch-all must be false and main must be listed as true.
    expect(config.git).toEqual({ deploymentEnabled: { '**': false, main: true } })
  })
})

describe('V-1 .vercelignore', () => {
  it('never uploads .env or backups (the CLI only skips .env.local by default)', () => {
    for (const line of ['.env', '.env.*', 'backups', '.claude']) expect(ignore).toContain(line)
    expect(ignore).toContain('!.env.example')
  })
})

// A minimal reader for the five-field cron syntax used here: numbers, '*', '*/n', 'a-b' and lists.
function fieldMatches(field, value) {
  return field.split(',').some((part) => {
    const [range, step = '1'] = part.split('/')
    const [lo, hi] = range === '*' ? [-Infinity, Infinity] : range.includes('-') ? range.split('-').map(Number) : [Number(range), Number(range)]
    const base = range === '*' ? 0 : lo
    return value >= lo && value <= hi && (value - base) % Number(step) === 0
  })
}
/** Minutes of one 31-day month (local time) on which `expr` fires, as minute offsets. */
function firings(expr) {
  const [min, hour, dom, month, dow] = expr.split(' ')
  expect([dom, month, dow]).toEqual(['*', '*', '*'])
  const out = []
  for (let m = 0; m < 31 * 24 * 60; m++) if (fieldMatches(min, m % 60) && fieldMatches(hour, Math.floor(m / 60) % 24)) out.push(m)
  return out
}

describe('V-6 schedules (Vercel Schedules, Hobby plan)', () => {
  const entries = Object.entries(config.schedules ?? {})
  const paths = [...CRON_TASKS_DEFERRED, ...CRON_DIRECT, ...CRON_DAILY.map((t) => `${t}-missed`)].map((t) => `/api/cron/${t}`)

  it('call only existing cron endpoints, in the slate time zone, with the defaults Hobby allows', () => {
    expect(entries.length).toBe(9)
    for (const [, s] of entries) {
      expect(Object.keys(s).sort()).toEqual(['path', 'schedule', 'timezone'])
      expect(s.timezone).toBe('Africa/Johannesburg')
      expect(paths).toContain(s.path)
      expect(s.schedule.split(' ')).toHaveLength(5)
    }
    expect(new Set(entries.map(([, s]) => s.path))).toEqual(new Set(paths))
  })

  it('fetch runs hourly including 00:01 local (the midnight ticket build); settle hourly between fetches', () => {
    const fetch = firings(config.schedules['fetch-hourly'].schedule)
    expect(fetch.length).toBe(31 * 24)
    expect(fetch[0]).toBe(1) // 00:01 on day 1
    const settle = firings(config.schedules['settle-hourly'].schedule)
    expect(settle.length).toBe(31 * 24)
    expect(settle[0] % 60).toBe(31)
  })

  it('no schedule fires more often than every 15 minutes (the Hobby minimum)', () => {
    for (const [, s] of entries) {
      const f = firings(s.schedule)
      const gaps = f.slice(1).map((m, i) => m - f[i])
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(15)
    }
  })

  it('summaries run every 15 minutes in the hours after the midnight build', () => {
    const f = firings(config.schedules['summaries-overnight'].schedule)
    expect(new Set(f.map((m) => Math.floor(m / 60) % 24))).toEqual(new Set([0, 1, 2, 3]))
  })

  it('summaries also retry hourly through the day, so tickets rebuilt after 04:00 get theirs (2026-12-12)', () => {
    const f = firings(config.schedules['summaries-daytime'].schedule)
    expect(f).toHaveLength(31 * 20)
    expect(new Set(f.map((m) => Math.floor(m / 60) % 24))).toEqual(new Set(Array.from({ length: 20 }, (_, i) => i + 4)))
    // :46, clear of the fetch at :01 and the settle at :31 (each with up to 15 min of jitter)
    expect(f.every((m) => m % 60 === 46)).toBe(true)
    expect(config.schedules['summaries-daytime'].path).toBe('/api/cron/summaries')
  })

  it('the daily backup runs once a day at 04:15 local, after the summaries window and away from the 00:01 build', () => {
    const f = firings(config.schedules['backup-daily'].schedule)
    expect(f).toHaveLength(31)
    expect(f.every((m) => m % 1440 === 4 * 60 + 15)).toBe(true)
  })

  it('unused accounts are checked once a day, half an hour after the backup, more than either can drift', () => {
    const f = firings(config.schedules['accounts-daily'].schedule)
    expect(f).toHaveLength(31)
    expect(f.every((m) => m % 1440 === 4 * 60 + 45)).toBe(true)
  })

  it('a daily job that did not run is tried again hourly, five times the same morning (iteration 178)', () => {
    for (const task of CRON_DAILY) {
      const [first] = firings(config.schedules[`${task}-daily`].schedule)
      const f = firings(config.schedules[`${task}-missed`].schedule)
      expect(f.filter((m) => m < 1440)).toEqual([1, 2, 3, 4, 5].map((h) => first + h * 60))
      expect(f).toHaveLength(31 * 5)
    }
  })

  it('notices to phones run twice an hour, so every match has a run in the hour before it, jitter included', () => {
    const f = firings(config.schedules['notices-half-hourly'].schedule)
    expect(Math.max(...f.slice(1).map((m, i) => m - f[i]))).toBe(30)
  })

  it('all runs in a 31-day month stay under the 5,000 runs per billing period', () => {
    const total = entries.reduce((n, [, s]) => n + firings(s.schedule).length, 0)
    expect(total).toBe(744 + 744 + 496 + 620 + 31 + 31 + 310 + 1488)
    expect(total).toBeLessThan(5000)
  })
})

describe('V-6 GitHub Actions fallback', () => {
  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'schedule.yml'), 'utf8')
  const active = wf.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')

  it('is switched off: manual runs only, no active schedule', () => {
    expect(active).toMatch(/workflow_dispatch:/)
    expect(active).not.toMatch(/^\s*schedule:/m)
  })

  it('keeps the secret out of command lines and logs, and has no permissions', () => {
    expect(active).toMatch(/permissions: \{\}/)
    expect(active).toMatch(/CRON_SECRET: \$\{\{ secrets\.CRON_SECRET \}\}/)
    expect(active).toMatch(/-H @"\$RUNNER_TEMP\/auth"/)
    expect(active).not.toMatch(/(echo|cat)[^\n]*\$\{?CRON_SECRET/) // naming it in a message is fine; printing it is not
    expect(active).not.toMatch(/Bearer \$\{\{/)
  })
})

describe('V-14 Node.js version', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  // Majors Vercel offers (FACTS.md, 2026-12-10). It picks the latest one the range allows.
  const VERCEL_MAJORS = [26, 24, 22]
  /** Does `major`.x satisfy a range made of `>=a.b` and `<c` comparators? */
  const allows = (range, major) => range.trim().split(/\s+/).every((c) => {
    const m = /^(>=|<)(\d+)(?:\.(\d+))?$/.exec(c)
    if (!m) throw new Error(`unsupported comparator ${c}`)
    return m[1] === '<' ? major < Number(m[2]) : major >= Number(m[2])
  })

  it('resolves to Node 22 on Vercel, the major CI and the Docker image use', () => {
    const range = pkg.engines.node
    expect(VERCEL_MAJORS.find((m) => allows(range, m))).toBe(22)
    const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
    expect([...ci.matchAll(/node-version: (\d+)/g)].map((x) => x[1])).toEqual(['22', '22'])
    expect(readFileSync(join(ROOT, 'Dockerfile'), 'utf8').match(/^FROM node:(\d+)/gm)).toEqual(['FROM node:22', 'FROM node:22'])
  })

  it('still accepts the Node 20.12+ the README promises for local development', () => {
    expect(pkg.engines.node).toMatch(/^>=20\.12 /)
  })
})

describe('robots.txt (live 2026-12-14: /robots.txt was 404)', () => {
  it('is served from public/ (the SPA rewrite skips paths with a dot) and keeps crawlers off the API', () => {
    const robots = readFileSync(new URL('../../public/robots.txt', import.meta.url), 'utf8')
    expect(robots).toMatch(/^User-agent: \*$/m)
    expect(robots).toMatch(/^Disallow: \/api\/$/m)
    expect(robots).toMatch(/^Disallow: \/data\/$/m)
    expect(robots).not.toMatch(/^Disallow: \/$/m) // the pages stay indexable
    const spa = config.rewrites.find((r) => r.destination === '/index.html')
    expect(new RegExp(`^${spa.source.replace(/\(\?!/g, '(?!')}$`).test('/robots.txt')).toBe(false)
  })
})
