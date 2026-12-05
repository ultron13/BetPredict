// B18: the README is checked against the code, so it cannot drift silently. Each test reads
// the source files as text (no server is started) and fails with the exact missing items.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { SOURCES } from '../../shared/sources.mjs'

const root = resolve(import.meta.dirname, '../..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const readme = read('README.md')
const section = (from, to) => readme.slice(readme.indexOf(from), readme.indexOf(to, readme.indexOf(from) + from.length))

function files(dir, ext = /\.mjs$/) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name), ext) : ext.test(e.name) ? [join(dir, e.name)] : []))
}

/** Every Express route as [METHOD, full path], from the route definitions and app.use mounts. */
function routes() {
  const app = read('server/app.mjs')
  const mounts = {} // router file → mount prefix
  for (const [, prefix, factory] of app.matchAll(/app\.use\('(\/api\/[\w/]+)',\s*(?:[\w(), ]*?)(\w+Router|router)\b/g)) mounts[factory] = prefix
  const out = []
  for (const [, m, p] of app.matchAll(/app\.(get|post|put|patch|delete)\('(\/api\/[^']+)'/g)) out.push([m.toUpperCase(), p])
  const routerFiles = { 'server/accumulators.mjs': '/api/accumulators', 'server/admin.mjs': '/api/admin', 'server/auth.mjs': '/api/auth', 'server/conversations.mjs': '/api/conversations' }
  for (const [file, prefix] of Object.entries(routerFiles)) {
    expect(app, `${file} is mounted at ${prefix}`).toContain(`app.use('${prefix}'`)
    for (const [, m, p] of read(file).matchAll(/\b(?:r|router)\.(get|post|put|patch|delete)\('([^']+)'/g)) out.push([m.toUpperCase(), `${prefix}${p === '/' ? '' : p}`])
  }
  return out
}

describe('README: API table', () => {
  const api = section('## API server', '### Age gate')
  const rows = api.split('\n').filter((l) => l.startsWith('|'))
  it('finds the routes it checks', () => {
    expect(routes().length).toBeGreaterThanOrEqual(35)
  })
  it.each(routes())('%s %s is documented with its method', (method, path) => {
    // Admin routes are listed inside one row, relative to /api/admin.
    const [needle, rowsToSearch] = path.startsWith('/api/admin/') ? [path.slice('/api/admin'.length), rows.filter((r) => r.includes('`/api/admin/*`'))] : [path, rows]
    const hit = rowsToSearch.some((row) => {
      let i = -1
      while ((i = row.indexOf(needle, i + 1)) !== -1) {
        const after = row[i + needle.length]
        if (after && /[\w/:-]/.test(after)) continue // a longer path, e.g. /jobs inside /jobs/:id
        if (row.slice(Math.max(0, i - 40), i).includes(method)) return true
      }
      return false
    })
    expect(hit, `README API table: ${method} ${path}`).toBe(true)
  })
})

describe('README and .env.example: settings', () => {
  const code = [...files('server'), ...files('scripts'), ...files('shared')].map(read).join('\n')
  const used = [...new Set([...code.matchAll(/(?:process\.env|\benv)\.([A-Z][A-Z0-9_]{2,})/g)].map((m) => m[1]))].sort()
  const example = read('.env.example')
  it('finds the settings it checks', () => {
    expect(used).toEqual(expect.arrayContaining(['REDIS_URL', 'OPENROUTER_API_KEY', 'PORT']))
  })
  it('every setting the code reads is in .env.example (NODE_ENV is set by the platform)', () => {
    expect(used.filter((v) => v !== 'NODE_ENV' && !new RegExp(`^#?\\s*${v}=`, 'm').test(example))).toEqual([])
  })
  it('every setting the code reads is in the README deployment table', () => {
    const table = section('## Deploying to production', '## Development')
    expect(used.filter((v) => !table.includes(`\`${v}\``))).toEqual([])
  })
  it('every source key in the registry is a documented setting', () => {
    for (const s of SOURCES.filter((x) => x.envVar)) expect(example).toMatch(new RegExp(`^${s.envVar}=`, 'm'))
  })
})

describe('README: commands and files', () => {
  const scripts = JSON.parse(read('package.json')).scripts
  it('every `npm run …` / `npm start` / `npm test` it mentions exists', () => {
    const named = [...readme.matchAll(/npm (?:run )?([\w:-]+)/g)].map((m) => m[1]).filter((n) => !['install', 'ci', 'run'].includes(n))
    expect([...new Set(named)].filter((n) => !scripts[n])).toEqual([])
  })
  it('every repository path it names exists', () => {
    const paths = [...readme.matchAll(/`((?:src|server|scripts|shared|tests|e2e|public|docs)\/[\w./-]+\.(?:mjs|js|jsx|json|css|sh|md))`/g)].map((m) => m[1])
    expect(paths.length).toBeGreaterThan(10)
    // Files the reader creates (the code reads them when present) need not exist.
    const OPTIONAL = { 'public/data/results-override.json': ['scripts/lib/results.mjs', 'results-override.json'] }
    for (const [file, [reader, name]] of Object.entries(OPTIONAL)) expect(read(reader), `${reader} still reads ${file}`).toContain(name)
    expect([...new Set(paths)].filter((p) => !OPTIONAL[p] && !existsSync(join(root, p)))).toEqual([])
  })
})

describe('README: source registry', () => {
  const reg = section('### Source registry', '### Match statistics')
  it.each(SOURCES.map((s) => [s.id, s.name]))('%s (%s) has a row in the registry table', (id) => {
    expect(reg).toMatch(new RegExp(`^\\| \`${id}\` \\|`, 'm'))
  })
})

describe('README: sections', () => {
  const labels = [...read('src/App.jsx').matchAll(/\{ path: [^}]*?label: '([^']+)'/g)].map((m) => m[1])
  it('finds the pages it checks', () => {
    expect(labels).toEqual(expect.arrayContaining(['Overview', 'Admin', 'Responsible gambling']))
  })
  it('every page in the app has a row in the Sections table', () => {
    const table = section('## Sections', '## Global product')
    expect(labels.filter((l) => !table.includes(`| **${l}** |`))).toEqual([])
  })
})
