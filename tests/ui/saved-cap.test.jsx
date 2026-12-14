import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { capSaved, MAX_SAVED, useSlipState, SAVED_KEY } from '../../src/hooks/useSlip.js'

const key = (k) => `2026-12-01|football|${k}|Match Result|H${k} to win`
const leg = (k) => ({ key: key(k), date: '2026-12-01', sport: 'football', matchId: k, home: `H${k}`, away: `A${k}`, market: 'Match Result', pick: `H${k} to win`, odds: 2, oddsKind: 'decimal', prob: null, userOdds: null })
const draft = (id) => ({ id, name: id, legs: [leg(`${id}a`)], placedAt: null, results: {}, cashOut: null })
const open = (id) => ({ ...draft(id), placedAt: '2026-12-01T10:00:00Z' })
const settled = (id) => ({ ...open(id), results: { [key(`${id}a`)]: 'won' } })
const cashed = (id) => ({ ...open(id), cashOut: 12 })

describe('saved accumulators over the cap', () => {
  it('drops the oldest drafts first, then the oldest settled bets, and a running bet last', () => {
    // Newest first: the last entries are the oldest.
    const list = [draft('d-new'), open('o-new'), settled('s-new'), cashed('c-old'), settled('s-old'), draft('d-old'), open('o-old')]
    expect(capSaved(list, 7)).toBe(list)
    expect(capSaved(list, 6).map((x) => x.id)).toEqual(['d-new', 'o-new', 's-new', 'c-old', 's-old', 'o-old'])
    expect(capSaved(list, 5).map((x) => x.id)).toEqual(['o-new', 's-new', 'c-old', 's-old', 'o-old'])
    expect(capSaved(list, 3).map((x) => x.id)).toEqual(['o-new', 's-new', 'o-old'])
    expect(capSaved(list, 1).map((x) => x.id)).toEqual(['o-new'])
  })

  it('keeps every tracked bet that is still running when a browser list is full: a new bet removes a settled one', () => {
    // A full list whose oldest entries are bets still running (live risk: six tickets a day
    // filled the old 50 in about eight days, and each new bet then deleted the oldest).
    const stored = [
      ...Array.from({ length: MAX_SAVED - 3 }, (_, i) => settled(`s${i}`)),
      open('run1'), open('run2'), open('run3'),
    ]
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(stored))
    const { result } = renderHook(() => useSlipState())
    expect(result.current.saved).toHaveLength(MAX_SAVED)
    act(() => { result.current.track([leg('new')], 'New bet') })
    const ids = result.current.saved.map((x) => x.id)
    expect(ids).toHaveLength(MAX_SAVED)
    expect(ids[0]).not.toMatch(/^s|^run/)
    expect(ids).toEqual(expect.arrayContaining(['run1', 'run2', 'run3']))
    expect(ids).not.toContain(`s${MAX_SAVED - 4}`) // the oldest settled bet made room
    window.localStorage.clear()
  })
})
