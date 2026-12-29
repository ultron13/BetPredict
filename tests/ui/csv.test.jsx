import { describe, it, expect, vi, afterEach } from 'vitest'
import { toCsv, downloadText } from '../../src/lib/csv.js'
import { betsCsv, historyCsv } from '../../src/pages/Tracker.jsx'
import { partial } from '../fixtures.mjs'

afterEach(() => vi.restoreAllMocks())

describe('toCsv', () => {
  it('quotes commas, quotes and newlines, uses CRLF, and leaves empty cells for null', () => {
    const csv = toCsv([{ a: 'x,y', b: 'say "hi"', c: 'two\nlines', d: null }], [['A', (r) => r.a], ['B', (r) => r.b], ['C', (r) => r.c], ['D', (r) => r.d]])
    expect(csv).toBe('A,B,C,D\r\n"x,y","say ""hi""","two\nlines",\r\n')
  })
  it('neutralises text that a spreadsheet would run as a formula, but not negative numbers', () => {
    const csv = toCsv([{ t: '=HYPERLINK("x")', n: -50, p: '+1', at: '@SUM(A1)' }], [['t', (r) => r.t], ['n', (r) => r.n], ['p', (r) => r.p], ['at', (r) => r.at]])
    expect(csv.split('\r\n')[1]).toBe(`"'=HYPERLINK(""x"")",-50,'+1,'@SUM(A1)`)
  })
})

describe('downloadText', () => {
  it('saves a UTF-8 file with a BOM and the given name', () => {
    vi.useFakeTimers()
    const created = vi.fn((/** @type {Blob} */ _blob) => 'blob:x'); const revoked = vi.fn()
    URL.createObjectURL = created; URL.revokeObjectURL = revoked
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { expect(this.download).toBe('a.csv') })
    downloadText('a.csv', 'x')
    expect(click).toHaveBeenCalled()
    expect(created.mock.calls[0][0].type).toBe('text/csv;charset=utf-8')
    vi.runAllTimers()
    expect(revoked).toHaveBeenCalledWith('blob:x')
    expect(document.querySelector('a[download]')).toBeNull()
    vi.useRealTimers()
  })
})

describe('tracker exports', () => {
  const leg = { home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win' }
  it('exports tracked bets with money, status and selections', () => {
    const csv = betsCsv([partial({ name: 'Sat', placedAt: '2026-12-04T09:00:00Z', legs: [{ ...leg, date: '2026-12-04' }, { ...leg, date: '2026-12-05' }], grades: ['won', 'lost'], summary: { combinedOdds: 3.456 }, currency: 'R', stake: 50, status: 'lost', returns: 0, profit: -50 })])
    const [head, row] = csv.trim().split('\r\n')
    expect(head).toBe('Accumulator,Placed,Number of selections,Selections won,Combined odds,Currency,Stake,Status,Return,Profit / loss,Selections')
    expect(row).toBe('Sat,2026-12-04T09:00:00Z,2,1,3.46,R,50,lost,0,-50,2026-12-04 Arsenal v Chelsea: Match Result Arsenal to win (won) | 2026-12-05 Arsenal v Chelsea: Match Result Arsenal to win (lost)')
  })
  it('exports accumulator history with leg results', () => {
    const csv = historyCsv([{ date: '2026-12-03', size: 6, ticket: 2, status: 'won', fairOdds: 11.89, combinedProb: 0.08412, won: 6, lost: 0, void: 0, pending: 0, legs: [{ ...leg, result: 'won' }] }])
    expect(csv.trim().split('\r\n')[0]).toBe('Date,Size,Number,Status,Fair odds,Estimated chance,Won,Lost,Void,Pending,Selections')
    expect(csv.trim().split('\r\n')[1]).toBe('2026-12-03,6,2,won,11.89,8.41,6,0,0,0,Arsenal v Chelsea: Match Result Arsenal to win (won)')
    // a row from before tickets is ticket 1
    expect(historyCsv([{ date: '2026-12-03', size: 6, status: 'won', fairOdds: 2, combinedProb: 0.5, won: 6, lost: 0, void: 0, pending: 0, legs: [] }]).trim().split('\r\n')[1]).toMatch(/^2026-12-03,6,1,won/)
  })
})
