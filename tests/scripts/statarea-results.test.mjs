// I-24: final scores from Statarea's date pages for the slate days that are over.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseStatareaFinals, statareaFinals, EXTRA_TIME_POSSIBLE, STATAREA_RESULT_DAYS } from '../../scripts/lib/statarea-results.mjs'
import { tip, match, slate } from '../fixtures.mjs'

const PAGE = readFileSync(new URL('./fixtures/statarea-results.html', import.meta.url), 'utf8')
const saTip = (pick, d) => ({ ...tip('sa', 'Match Result', pick), sourceUrl: `https://www.statarea.com/predictions/date/${d}` })

describe('I-24 Statarea final scores', () => {
  it('IMP-24-4 reads league scores from a date page and skips competitions where extra time is possible', () => {
    const out = parseStatareaFinals(PAGE)
    expect(out).toHaveLength(8) // the 8 Champions League matches; the 2 play-off matches are skipped
    expect(out).toContainEqual({ home: 'AEK Athens', away: 'Galatasaray', hg: 3, ag: 3, competition: 'INTERNATIONAL - CHAMPIONS LEAGUE' })
    expect(out).toContainEqual({ home: 'Bayern Munich', away: 'Slavia Praha', hg: 3, ag: 5, competition: 'INTERNATIONAL - CHAMPIONS LEAGUE' })
    expect(out.some((r) => r.home === 'Kolkheti Poti')).toBe(false)
    expect(parseStatareaFinals('junk')).toEqual([])
    // the competitions where a tie can go to extra time, which the page would not show
    for (const name of ['POLAND - FA CUP', 'ENGLAND - EFL TROPHY KNOCKOUT STAGE', 'CHILE - COPA CHILE KNOCKOUT ROUND', 'PERU - LIGA 2 PLAYOFFS', 'INTERNATIONAL - FIFA INTERCONTINENTAL CUP', 'GERMANY - DFB POKAL']) {
      expect(EXTRA_TIME_POSSIBLE.test(name), name).toBe(true)
    }
    for (const name of ['INTERNATIONAL - CHAMPIONS LEAGUE', 'INTERNATIONAL - EUROPA LEAGUE', 'ENGLAND - CHAMPIONSHIP', 'EGYPT - PREMIER LEAGUE']) {
      expect(EXTRA_TIME_POSSIBLE.test(name), name).toBe(false)
    }
  })

  it('IMP-24-5 reads one date page per slate day that is over, while unsettled tipped football remains, for a few days', async () => {
    expect(STATAREA_RESULT_DAYS).toBe(3)
    const open = (d) => slate(d, [{ key: 'football', matches: [match({ id: d, home: 'AEK Athens', away: 'Galatasaray', kickoffUtc: null, tips: [saTip('AEK Athens to win', d)] })] }])
    const done = slate('2026-12-07', [{ key: 'football', matches: [match({ id: 'x', result: { status: 'won', score: '1-0' }, tips: [saTip('Arsenal to win', '2026-12-07')] })] }])
    const today = open('2026-12-09') // its day is not over
    const old = open('2026-12-04') // more than 3 days ago
    const fetchHtml = vi.fn(async (u) => { if (u.endsWith('2026-12-06')) throw new Error('HTTP 503'); return PAGE })
    const log = vi.fn()
    const out = await statareaFinals([today, open('2026-12-08'), done, open('2026-12-06'), old], { fetchHtml, now: new Date('2026-12-09T10:00:00Z'), log })
    expect(fetchHtml.mock.calls.map(([u]) => u).sort()).toEqual(['https://www.statarea.com/predictions/date/2026-12-06', 'https://www.statarea.com/predictions/date/2026-12-08'])
    expect(out).toHaveLength(8)
    expect(out.every((r) => r.date === '2026-12-08')).toBe(true)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('HTTP 503'))
  })
})
