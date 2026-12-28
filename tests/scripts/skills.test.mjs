// Iteration 183: a skill that names a file or command that is gone is worse than none, because it is believed.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { repoPaths, commands, links, problems } from '../../scripts/ci/check-skills.mjs'

const root = resolve(import.meta.dirname, '../..')
const dir = join(root, '.claude/skills')
/** Named on purpose though not in the repository: the model file is published only once a league passes. */
const ABSENT = new Set(['config/models/football-dc.json'])
const ours = readdirSync(dir).filter((d) => d.startsWith('betpredict-') || ['release-audit', 'maintain-skills'].includes(d))
const scripts = Object.keys(/** @type {{ scripts: Record<string, string> }} */ (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))).scripts)

describe('our skills', () => {
  it('finds them, and lists each in the README', () => {
    expect(ours.length).toBeGreaterThanOrEqual(9)
    const list = readFileSync(join(dir, 'README.md'), 'utf8')
    for (const s of ours) expect(list, s).toContain(`\`${s}\``)
  })
  it.each(ours)('%s is well formed and names only what exists', (name) => {
    const folder = join(dir, name)
    const files = readdirSync(folder).filter((f) => f.endsWith('.md')).map((f) => ({ file: f, text: readFileSync(join(folder, f), 'utf8') }))
    const exists = (/** @type {string} */ p) => ABSENT.has(p) || existsSync(join(root, p)) || existsSync(join(folder, p))
    expect(problems({ name, files, exists, scripts })).toEqual([])
  })
})

describe('what the check reads', () => {
  it('paths, but not patterns, placeholders or temporary specs', () => {
    expect(repoPaths('`shared/slip.mjs` `docs/research/` `server/a.mjs:12` `docs/*.md` `docs/<X>.md` `e2e/zz-a.spec.mjs` `origin/main` `node x`')).toEqual(['shared/slip.mjs', 'docs/research/', 'server/a.mjs'])
    expect(repoPaths('see `README.md`')).toEqual(['README.md'])
  })
  it('commands and links', () => {
    expect(commands('run `npm run smoke:prod`, then npm run budget.')).toEqual(['smoke:prod', 'budget'])
    expect(links('[a](areas.md) [b](https://x.test) [c](#d)')).toEqual(['areas.md'])
  })
  it('reports each kind of fault', () => {
    const run = (/** @type {string} */ text) => problems({ name: 'a', files: [{ file: 'SKILL.md', text }], exists: () => false, scripts: ['test'] })
    expect(run('no front matter')).toEqual(['SKILL.md has no name and description in its front matter'])
    expect(run('---\nname: b\ndescription: Short.\n---\n`shared/gone.mjs` [x](y.md) npm run nope')).toEqual([
      'its name is "b", not that of its folder', 'its description does not say when to use it',
      'SKILL.md names shared/gone.mjs, which does not exist', 'SKILL.md links to y.md, which does not exist', 'SKILL.md runs "npm run nope", which does not exist',
    ])
    expect(problems({ name: 'a', files: [], exists: () => true, scripts: [] })).toEqual(['SKILL.md is missing'])
  })
})
