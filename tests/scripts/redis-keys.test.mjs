// The Redis key registry (docs/DATABASE.md, enterprise iteration 36) against the code that
// writes keys: a key family the code uses must be listed, and a listed family must still be
// used, so the documented layout cannot drift from the real one.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (f) => readFileSync(join(ROOT, f), 'utf8')

// The modules that name Redis keys, and string literals in them that look like a key head
// but are not one (parts hashed into a key).
const WRITERS = {
  'scripts/lib/db.mjs': [],
  'scripts/lib/store.mjs': [],
  'scripts/migrate.mjs': [],
  'server/build.mjs': [],
  'server/idempotency.mjs': ['u:', 'ip:'],
}

/** A key's fixed head: everything before its first variable part. */
const head = (key) => key.split(/\{|<|\$\{/)[0]

/** The key heads a module names in string or template literals (comments and imports left out). */
function codeHeads(file, ignore) {
  const src = read(file).split('\n').filter((l) => !/^\s*(import\b|\/\/|\*|\/\*\*)/.test(l)).join('\n')
  const found = [...src.matchAll(/[`'"]([a-z_]+:(?:[a-z_]+:?)*)(?=\$\{|[`'"])/g)].map((m) => m[1])
  return [...new Set(found)].filter((h) => !ignore.includes(h))
}

/** The key heads in the registry table: its first column, one or more `key` per cell. */
function registryHeads() {
  const doc = read('docs/DATABASE.md')
  const table = doc.slice(doc.indexOf('## Key registry'), doc.indexOf('## Lookups and indexes'))
  const rows = table.split('\n').filter((l) => l.startsWith('| `'))
  return rows.flatMap((r) => [...r.split('|')[1].matchAll(/`([^`]+)`/g)].map((m) => head(m[1])))
}

describe('Redis key registry (docs/DATABASE.md)', () => {
  const documented = new Set(registryHeads())

  it('lists the key families', () => {
    expect(documented.size).toBeGreaterThanOrEqual(20)
    for (const h of ['slate:', 'session:', 'rl:', 'idem:', 'lock:', 'summary:', 'cache:']) expect(documented, h).toContain(h)
  })

  it('lists every key family the code writes', () => {
    for (const [file, ignore] of Object.entries(WRITERS)) {
      for (const h of codeHeads(file, ignore)) expect(documented, `${file} writes ${h}… which docs/DATABASE.md does not list`).toContain(h)
    }
  })

  it('lists no key family the code no longer uses', () => {
    const used = new Set(Object.entries(WRITERS).flatMap(([f, ignore]) => codeHeads(f, ignore)))
    // Keys named without a colon are matched as whole literals.
    const sources = Object.keys(WRITERS).map(read).join('\n')
    for (const h of documented) {
      const inCode = used.has(h) || new RegExp(`['"\`]${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`).test(sources)
      expect(inCode, `docs/DATABASE.md lists ${h}… but no writer uses it`).toBe(true)
    }
  })
})
