// The go-live checklist (docs/GO_LIVE.md, iteration 153) says what the code says: it is what the owner acts on.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { SOURCES, DATA_SOURCES } from '../../shared/sources.mjs'
import { DETAILS, UNUSED_ACCOUNT_MONTHS } from '../../shared/legal.mjs'
import { LEGAL_PUBLISHED } from '../../shared/pages.mjs'

const docs = resolve(import.meta.dirname, '../../docs')
const text = readFileSync(join(docs, 'GO_LIVE.md'), 'utf8')
/** One step, from its box to the next. @param {string} id */
const step = (id) => text.slice(text.indexOf(`**${id}`)).split(/\n- \[|\n## /)[0] ?? ''
const done = (/** @type {string} */ id) => text.includes(`- [x] **${id}`)

describe('the go-live checklist', () => {
  it('lists every restricted source, and every other source whose terms are open', () => {
    for (const s of SOURCES.filter((x) => x.use === 'restricted')) expect(step('2.1'), s.id).toContain(`\`${s.id}\``)
    for (const s of [...SOURCES, ...DATA_SOURCES].filter((x) => /not (?:otherwise )?reviewed|no licence/i.test(x.terms))) {
      expect(step('2.4'), s.id).toMatch(new RegExp(`\`${s.id}\`|${s.name.replaceAll('.', '\\.')}`))
    }
  })
  it('gives the right number of gaps in the legal pages', () => {
    expect(step('4.1')).toContain(`the ${Object.keys(DETAILS).length} gaps`)
  })
  it('ticks publishing and the unused-account period exactly when the code has them', () => {
    expect(done('4.3')).toBe(LEGAL_PUBLISHED)
    expect(done('1.3')).toBe(UNUSED_ACCOUNT_MONTHS !== null)
  })
  it('refers only to steps and files that exist', () => {
    const steps = [...text.matchAll(/^- \[[ x]\] \*\*(\d\.\d)/gm)].map((m) => m[1])
    expect(new Set(steps).size).toBe(steps.length)
    for (const [, group] of text.matchAll(/\((\d\.\d(?:, \d\.\d)*)\)/g)) for (const id of (group ?? '').split(', ')) expect(steps, id).toContain(id)
    for (const [, file] of text.matchAll(/\]\(((?!https?:)[^)#]+)\)/g)) expect(existsSync(join(docs, file ?? '')), file).toBe(true)
  })
})
