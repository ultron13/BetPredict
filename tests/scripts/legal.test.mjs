// Iteration 134: the legal pages say what the code really stores, and cannot be published half done.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DETAILS, BROWSER_ITEMS, SERVER_RECORDS, NOT_PERSONAL_KEYS, missingDetails, LEGAL_UPDATED } from '../../shared/legal.mjs'
import { LEGAL_PUBLISHED, LEGAL_PATHS, PAGE_PATHS, TERMS_VERSION } from '../../shared/pages.mjs'
import { SESSION_TTL_SECONDS } from '../../scripts/lib/db.mjs'
import { BACKUP_KEEP } from '../../server/backup.mjs'
import { DONE_TTL_MS } from '../../server/idempotency.mjs'
import { SESSION_COOKIE, BREAK_COOKIE } from '../../server/auth.mjs'

const root = resolve(import.meta.dirname, '../..')
const read = (/** @type {string} */ p) => readFileSync(join(root, p), 'utf8')
const files = (/** @type {string} */ dir) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(?:mjs|js|jsx)$/.test(f)).map((f) => join(dir, f))
const names = (/** @type {'cookie' | 'storage'} */ kind) => BROWSER_ITEMS.filter((i) => i.kind === kind).map((i) => i.name).sort()

describe('the cookies page', () => {
  it('lists every key the site keeps in the browser, and no other', () => {
    const code = [...files('src'), ...files('shared').filter((f) => !f.endsWith('legal.mjs')), 'public/preload-slate.js', 'public/theme.js'].map(read)
    const keys = code.flatMap((t) => [...t.matchAll(/['"`]((?:bp|betpredict)\.[a-z][a-z0-9.]*)(\$\{[^}]*\})?['"`]/gi)].map((m) => `${m[1]}${m[2] ? '*' : ''}`))
    // The offline worker's stores (iteration 148).
    keys.push(...[...read('scripts/lib/service-worker.mjs').matchAll(/['`](bp-[a-z]+(?:-(?=\$))?)(\$\{version\})?['`]/g)].map((m) => `${m[1]}${m[2] ? '*' : ''}`))
    expect([...new Set(keys)].sort()).toEqual(names('storage'))
  })
  it('no file names a key any other way, or uses another kind of browser storage', () => {
    for (const f of files('src')) {
      const text = read(f)
      for (const m of text.matchAll(/localStorage\.setItem\(([^,]+),/g)) expect(m[1], f).toMatch(/_KEY$|^key$|Key\([^)]*\)?$/)
      expect(text, f).not.toMatch(/\bsessionStorage\b|\bindexedDB\b|document\.cookie\s*=/)
    }
  })
  it('lists every cookie the server sets', () => {
    expect(names('cookie')).toEqual([SESSION_COOKIE, BREAK_COOKIE].sort())
    const set = files('server').flatMap((f) => [...read(f).matchAll(/res\.cookie\(([^,]+),|Set-Cookie/gi)].map((m) => m[1] ?? m[0]))
    expect([...new Set(set)].sort()).toEqual(['BREAK_COOKIE', 'SESSION_COOKIE'])
  })
})

describe('the privacy page', () => {
  it('accounts for every kind of record in the Redis key registry', () => {
    const doc = read('docs/DATABASE.md')
    const rows = doc.slice(doc.indexOf('## Key registry'), doc.indexOf('## Lookups and indexes')).split('\n').filter((l) => l.startsWith('| `'))
    const families = rows.flatMap((r) => [...(r.split('|')[1] ?? '').matchAll(/`([^`]+)`/g)].map((m) => (m[1] ?? '').split('{')[0] ?? ''))
    const personal = SERVER_RECORDS.flatMap((r) => r.keys)
    const known = new Set([...personal, ...NOT_PERSONAL_KEYS])
    expect([...new Set(families)].filter((f) => !known.has(f) && f !== 'admin_audit:index')).toEqual([])
    expect([...known].filter((k) => !families.includes(k))).toEqual([]) // nothing listed that is gone
  })
  it('states the periods the code uses', () => {
    const until = (/** @type {RegExp} */ what) => SERVER_RECORDS.find((r) => what.test(r.what))?.until
    expect(until(/^Your sign-ins/)).toContain(`${SESSION_TTL_SECONDS / 86400} days`)
    expect(until(/^Daily backups/)).toContain(`${BACKUP_KEEP} days`)
    expect(until(/^The answer to a request/)).toBe(`${DONE_TTL_MS / 3_600_000} hours`)
  })
})

describe('publishing', () => {
  it('needs every detail; until then no server or crawler sees the pages', () => {
    expect(LEGAL_UPDATED).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(TERMS_VERSION <= LEGAL_UPDATED, 'terms cannot be newer than the text').toBe(true)
    if (LEGAL_PUBLISHED) expect(missingDetails()).toEqual([])
    expect(PAGE_PATHS.filter((p) => LEGAL_PATHS.includes(p))).toEqual(LEGAL_PUBLISHED ? LEGAL_PATHS : [])
    const source = JSON.parse(read('vercel.json')).rewrites.find((/** @type {{ destination: string }} */ r) => r.destination === '/index.html').source
    for (const p of LEGAL_PATHS) expect(new RegExp(`^${source}$`).test(p), p).toBe(LEGAL_PUBLISHED)
  })
  it('an empty or blank value counts as missing', () => {
    const d = DETAILS.email
    expect(missingDetails({ a: { ...d, value: null }, b: { ...d, value: '  ' }, c: { ...d, value: 'x@example.com' } }).map((x) => x.id)).toEqual(['a', 'b'])
  })
})
