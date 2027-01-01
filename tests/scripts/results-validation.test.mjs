// Results-feed validation (scripts/lib/results.mjs addResult + feed-validation.mjs
// finalScoreProblems): a malformed final score never grades a tip, and two sources that
// disagree are resolved by a stated rule, never silently.
import { describe, it, expect, vi } from 'vitest'
import { createResultsMap, addResult, resultsCheck, MANUAL } from '../../scripts/lib/results.mjs'
import { finalScoreProblems, LIMITS } from '../../scripts/lib/feed-validation.mjs'

describe('finalScoreProblems', () => {
  it('accepts whole scores as numbers or digit strings, for every sport', () => {
    expect(finalScoreProblems({ home: 'Arsenal', away: 'Chelsea', hg: 2, ag: 1, date: '2026-12-05' })).toEqual([])
    expect(finalScoreProblems({ home: 'Celtics', away: 'Knicks', hg: '110', ag: '101' })).toEqual([])
    expect(finalScoreProblems({ home: 'India', away: 'Australia', hg: 352, ag: 0, date: null })).toEqual([])
  })

  it('refuses fractional, negative, runaway and non-numeric scores', () => {
    for (const hg of [2.5, -1, LIMITS.finalScoreMax + 1, '2.5', '1e3', ' ', 'two', NaN, Infinity, true]) {
      expect(finalScoreProblems({ home: 'A FC', away: 'B FC', hg, ag: 0 }), String(hg)).toEqual([expect.stringMatching(/^home score .* is not a whole number from 0 to 999$/)])
    }
  })

  it('refuses a score no match of the sport has had (iteration 203)', () => {
    const score = (/** @type {number} */ hg, /** @type {string} */ sport) => finalScoreProblems({ home: 'A FC', away: 'B FC', hg, ag: 0, sport })
    expect(score(200, 'football')).toEqual(['home score 200 is not a whole number from 0 to 31'])
    expect(score(31, 'football')).toEqual([]) // Australia 31-0 American Samoa, 2001
    expect(score(186, 'basketball')).toEqual([])
    expect(score(301, 'basketball')).toHaveLength(1)
    expect(score(952, 'cricket')).toEqual([])
  })

  it('refuses unusable names, the same team twice and malformed dates', () => {
    expect(finalScoreProblems({ home: '<b>Arsenal</b>', away: 'Chelsea', hg: 1, ag: 0 })).toEqual(['home team contains markup'])
    expect(finalScoreProblems({ home: 'Arsenal', away: ' arsenal', hg: 1, ag: 0 })).toEqual(['home and away are the same team'])
    expect(finalScoreProblems({ home: 'Arsenal', away: undefined, hg: 1, ag: 0 })).toEqual(['away team is not text'])
    expect(finalScoreProblems({ home: 'A FC', away: 'B FC', hg: 1, ag: 0, date: '05/12/2026' })).toEqual(['date "05/12/2026" is not YYYY-MM-DD'])
  })
})

describe('addResult', () => {
  const quiet = () => vi.fn()

  it('stores a valid score and skips one not given yet without counting it', () => {
    const log = quiet()
    const { map, list, put, check } = createResultsMap({ log })
    put('Arsenal', 'Chelsea', '2', '1', '2026-12-05', 'TheSportsDB')
    put('Leeds', 'Hull', null, null, null, 'TheSportsDB')
    put('Leeds', 'Hull', '', '', null, 'TheSportsDB')
    expect(map.get('arsenal|chelsea')).toEqual({ hg: 2, ag: 1, source: 'TheSportsDB', date: '2026-12-05' })
    expect(list).toEqual([{ home: 'Arsenal', away: 'Chelsea', hg: 2, ag: 1, date: '2026-12-05', source: 'TheSportsDB' }])
    expect(map.has('leeds|hull')).toBe(false)
    expect(check).toEqual({ rejected: 0, conflicts: 0, reasons: [] })
    expect(log).not.toHaveBeenCalled()
  })

  it('refuses a malformed score: counted, logged, never stored', () => {
    const log = quiet()
    const { map, list, put, check } = createResultsMap({ log })
    put('Arsenal', 'Chelsea', -3, 1, null, 'Statarea')
    put('Leeds', 'Leeds', 1, 0, null, 'SoccerVital')
    expect(map.size).toBe(0)
    expect(list).toEqual([])
    expect(check.rejected).toBe(2)
    expect(check.reasons[0]).toBe('Statarea: Arsenal v Chelsea: home score -3 is not a whole number from 0 to 999')
    expect(log).toHaveBeenCalledWith('warn', 'result_rejected', expect.objectContaining({ source: 'Statarea', problems: [expect.stringMatching(/home score -3/)] }))
  })

  it('an impossible football score leaves the place for the next source (iteration 203)', () => {
    const { map, put, check } = createResultsMap({ log: quiet() })
    put('Arsenal', 'Chelsea', 200, 0, '2026-12-05', 'TheSportsDB', 'football')
    put('Arsenal', 'Chelsea', 2, 0, '2026-12-05', 'OpenLigaDB', 'football')
    expect(map.get('arsenal|chelsea')).toMatchObject({ hg: 2, ag: 0, source: 'OpenLigaDB' })
    expect(check).toMatchObject({ rejected: 1, conflicts: 0 })
  })

  it('when sources disagree the first stands, and the disagreement is counted and logged', () => {
    const log = quiet()
    const { map, list, put, check } = createResultsMap({ log })
    put('Arsenal', 'Chelsea', 2, 1, null, 'football-data.org')
    put('Arsenal', 'Chelsea', 2, 1, null, 'TheSportsDB') // agreement: nothing to report
    put('Arsenal', 'Chelsea', 1, 1, null, 'Statarea')
    expect(map.get('arsenal|chelsea')).toEqual({ hg: 2, ag: 1, source: 'football-data.org', date: null })
    expect(list).toHaveLength(1)
    expect(check).toMatchObject({ conflicts: 1, reasons: ['arsenal|chelsea: football-data.org 2-1 vs Statarea 1-1'] })
    expect(log).toHaveBeenCalledWith('warn', 'result_conflict', { match: 'arsenal|chelsea', kept: 'football-data.org', kept_score: '2-1', other: 'Statarea', other_score: '1-1' })
  })

  it("the owner's manual override replaces any source, and is never replaced", () => {
    const log = quiet()
    const { map, list, put, check } = createResultsMap({ log })
    put('Arsenal', 'Chelsea', 1, 1, '2026-12-05', 'The Odds API')
    put('Arsenal', 'Chelsea', 2, 1, null, MANUAL)
    put('Arsenal', 'Chelsea', 0, 0, null, 'OpenLigaDB')
    expect(map.get('arsenal|chelsea')).toEqual({ hg: 2, ag: 1, source: MANUAL, date: '2026-12-05' })
    expect(list).toEqual([{ home: 'Arsenal', away: 'Chelsea', hg: 2, ag: 1, date: '2026-12-05', source: MANUAL }])
    expect(check.conflicts).toBe(2)
    expect(log).toHaveBeenNthCalledWith(1, 'warn', 'result_conflict', expect.objectContaining({ kept: MANUAL, other: 'The Odds API' }))
  })

  it('works without a check object (direct callers) and keeps at most five reasons', () => {
    const map = new Map()
    const list = []
    addResult(map, list, 'A FC', 'B FC', 'x', 1, null, null, null, () => {})
    expect(map.size).toBe(0)
    const check = resultsCheck()
    for (let i = 0; i < 8; i++) addResult(map, list, `T${i}`, `U${i}`, -1, 0, null, 'S', check, () => {})
    expect(check.rejected).toBe(8)
    expect(check.reasons).toHaveLength(LIMITS.reasonsKept)
  })
})
