// Live 2026-12-13: the builder offered "Match Result: Norwich to win" and "Match Result:
// Norwich City to win" for Lincoln v Norwich, the same pick spelt two ways by two sources.
import { describe, it, expect } from 'vitest'
import { dedupeByOutcome } from '../../shared/selections.mjs'
import { partial } from '../fixtures.mjs'

/** @type {(pick: string, backers: string[], extra?: object) => import('../../shared/slip.mjs').Selection} */
const o = (pick, backers, extra = {}) => partial({ key: `d|football|m|Match Result|${pick}`, market: 'Match Result', pick, backers, home: 'Lincoln', away: 'Norwich', ...extra })

describe('dedupeByOutcome', () => {
  it('keeps one result option per outcome, the first, and merges its backers', () => {
    const out = dedupeByOutcome([o('Norwich to win', ['sm']), partial({ key: 'tg', market: 'Total Goals', pick: 'Over 2.5', backers: ['sv'] }), o('Norwich City to win', ['sk', 'sm'])])
    expect(out.map((x) => x.pick)).toEqual(['Norwich to win', 'Over 2.5'])
    expect(out[0].backers).toEqual(['sm', 'sk'])
  })
  it('keeps the option the leg already uses, wherever it is in the list', () => {
    const out = dedupeByOutcome([o('Norwich to win', ['sm']), o('Norwich City to win', ['sk'])], 'd|football|m|Match Result|Norwich City to win')
    expect(out.map((x) => x.pick)).toEqual(['Norwich City to win'])
    expect(out[0].backers).toEqual(['sk', 'sm'])
  })
  it('leaves different outcomes, other markets and unresolvable picks alone', () => {
    const list = [o('Lincoln to win', ['sm']), o('Draw', ['sv']), o('Norwich to win', ['sk']), o('Somebody else to win', ['x']), partial({ key: 'cs', market: 'Correct Score', pick: '1-2', backers: ['sm'] })]
    expect(dedupeByOutcome(list)).toEqual(list)
  })
})
