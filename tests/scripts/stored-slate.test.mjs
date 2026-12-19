import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { storedSlateProblems, checkStoredSlate, MAX_PROBLEMS } from '../../scripts/lib/stored-slate.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const match = (id, extra = {}) => ({ id, home: 'Arsenal', away: 'Chelsea', tips: [], ...extra })
const slate = (extra = {}) => ({ slateDate: '2026-12-19', sports: [{ key: 'football', matches: [match('m1')] }], ...extra })

describe('storedSlateProblems', () => {
  it('accepts a slate with the shape readers rely on, whatever else it carries', () => {
    expect(storedSlateProblems(slate(), '2026-12-19')).toEqual([])
    expect(storedSlateProblems(slate({ accumulators: [], mixed: { batches: [] }, extra: { any: 'thing' } }))).toEqual([])
    expect(storedSlateProblems(slate({ mixed: null }))).toEqual([])
    expect(storedSlateProblems({ slateDate: '2026-12-19', sports: [] })).toEqual([])
  })

  it('accepts the slate snapshots in the repository', () => {
    for (const f of ['public/data/predictions.json', 'public/data/upcoming/2026-12-11.json', 'public/data/upcoming/2026-12-12.json']) {
      const s = JSON.parse(readFileSync(join(ROOT, f), 'utf8'))
      expect(storedSlateProblems(s, s.slateDate), f).toEqual([])
    }
  })

  it('refuses a value that is not a slate object', () => {
    expect(storedSlateProblems(null)).toEqual(['not an object (null)'])
    expect(storedSlateProblems([])).toEqual(['not an object (an array)'])
    expect(storedSlateProblems('slate')).toEqual(['not an object (string)'])
  })

  it('checks the date, and that it is the date the slate is stored under', () => {
    expect(storedSlateProblems(slate({ slateDate: '19/12/2026' }))).toEqual(['slateDate is not a YYYY-MM-DD date'])
    expect(storedSlateProblems(slate({ slateDate: undefined }))).toEqual(['slateDate is not a YYYY-MM-DD date'])
    expect(storedSlateProblems(slate(), '2026-12-20')).toEqual(['slateDate 2026-12-19 is not the date it is stored under (2026-12-20)'])
  })

  it('checks the sports and their matches', () => {
    expect(storedSlateProblems(slate({ sports: {} }))).toEqual(['sports is not a list'])
    expect(storedSlateProblems(slate({ sports: [null, { matches: [] }, { key: 'tennis' }] }))).toEqual([
      'sports[0] is not an object', 'sports[1] has no key', 'tennis: matches is not a list',
    ])
    const matches = [7, match('m2', { home: '' }), match('', { away: null }), match('m4', { tips: 'X' })]
    expect(storedSlateProblems(slate({ sports: [{ key: 'football', matches }] }))).toEqual([
      'football match 0 is not an object', 'football match m2: no home', 'football match 2: no id, away', 'football match m4: tips is not a list',
    ])
  })

  it('checks that the ticket lists are lists', () => {
    expect(storedSlateProblems(slate({ accumulators: {} }))).toEqual(['accumulators is not a list'])
    expect(storedSlateProblems(slate({ mixed: [] }))).toEqual(['mixed is not an object'])
    expect(storedSlateProblems(slate({ mixed: { batches: 'x' } }))).toEqual(['mixed.batches is not a list'])
  })

  it(`lists at most ${MAX_PROBLEMS} problems, then how many more`, () => {
    const matches = Array.from({ length: 8 }, (_, i) => match(`m${i}`, { home: null }))
    const problems = storedSlateProblems(slate({ sports: [{ key: 'football', matches }] }))
    expect(problems).toHaveLength(MAX_PROBLEMS + 1)
    expect(problems.at(-1)).toBe('and 3 more')
  })
})

describe('checkStoredSlate', () => {
  it('returns the slate when it is usable, else the problems', () => {
    const s = slate()
    expect(checkStoredSlate(s)).toEqual({ ok: true, slate: s })
    expect(checkStoredSlate({ sports: [] })).toEqual({ ok: false, problems: ['slateDate is not a YYYY-MM-DD date'] })
  })
})
