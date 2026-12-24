// 2026-12-13: on production the day buttons were named "Sat 12 Dec , 101 won 115 lost": the
// name was joined from separate spans, with a space before the comma.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { DateNavigator } from '../../src/components/filters.jsx'

describe('DateNavigator day buttons', () => {
  it('have one name that starts with the visible text and has no space before a comma', () => {
    const dates = [
      { date: '2026-12-13', settled: 1, won: 1, lost: 0, total: 491 },
      { date: '2026-12-12', settled: 216, won: 101, lost: 115, total: 683 },
      { date: '2026-12-11', settled: 0, won: 0, lost: 0, total: 300 },
    ]
    render(<DateNavigator dates={dates} value="2026-12-12" onChange={vi.fn()} today="2026-12-13" />)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
    const days = names.filter((n) => /Dec/.test(n))
    expect(days).toHaveLength(3)
    expect(days[2]).toMatch(/^Today, \w{3} 13 Dec, 1 won 0 lost$/)
    expect(days[1]).toMatch(/^\w{3} 12 Dec, 101 won 115 lost$/)
    expect(days[0]).toMatch(/^\w{3} 11 Dec, 300 matches$/)
    for (const n of days) expect(n).not.toMatch(/ ,/)
    expect(screen.getByRole('button', { name: /12 Dec, 101 won 115 lost/ })).toHaveAttribute('aria-current', 'date')
  })
})

describe('DateNavigator names each day by its date (live 2026-12-14: "Latest 105")', () => {
  it('calls no day "Latest"; today is "Today", other days their date', () => {
    const dates = [{ date: '2026-12-14', settled: 0, won: 0, lost: 0, total: 105 }, { date: '2026-12-13', settled: 29, won: 14, lost: 15, total: 800 }]
    const { unmount } = render(<DateNavigator dates={dates} value="2026-12-14" onChange={vi.fn()} today="2026-12-14" />)
    expect(screen.queryByText('Latest')).toBeNull()
    expect(screen.getByRole('button', { name: 'Today, Mon 14 Dec, 105 matches' })).toHaveAttribute('aria-current', 'date')
    expect(screen.getByRole('button', { name: 'Sun 13 Dec, 14 won 15 lost' })).toBeInTheDocument()
    unmount()
    // Today's slate not retained yet: the newest day is named by its date.
    render(<DateNavigator dates={dates.slice(1)} value="2026-12-13" onChange={vi.fn()} today="2026-12-14" />)
    expect(screen.getByRole('button', { name: 'Sun 13 Dec, 14 won 15 lost' })).toBeInTheDocument()
  })
})

describe('DateNavigator shows what an unsettled day\'s number is (live 2026-12-14: "Today 107" beside "103–69")', () => {
  it('says "matches" after the count, and a won–lost record once something settled', () => {
    const dates = [{ date: '2026-12-14', settled: 0, won: 0, lost: 0, total: 107 }, { date: '2026-12-13', settled: 172, won: 103, lost: 69, total: 800 }, { date: '2026-12-12', settled: 0, won: 0, lost: 0 }]
    const { container } = render(<DateNavigator dates={dates} value="2026-12-14" onChange={vi.fn()} today="2026-12-14" />)
    // Words on a wide screen (<i>), letters on a phone (<b>): the stylesheet shows one (P-2).
    const read = (/** @type {string} */ hidden) => [...container.querySelectorAll('.daychip-rec')].map((e) => {
      const copy = /** @type {HTMLElement} */ (e.cloneNode(true))
      copy.querySelectorAll(hidden).forEach((x) => x.remove())
      return copy.textContent
    })
    expect(read('b')).toEqual(['', '103 won · 69 lost', '107 matches'])
    expect(read('i')).toEqual(['', '103W · 69L', '107 matches'])
  })
})

describe('P-1 (2026-12-22): one strip from the past days through today to the next two', () => {
  const dates = [{ date: '2026-12-08', settled: 0, won: 0, lost: 0, total: 7 }, { date: '2026-12-07', settled: 2, won: 1, lost: 1, total: 9 }]
  const days = ['2026-12-09', '2026-12-10']
  const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter((n) => /Dec/.test(n ?? ''))

  it('runs in date order, and the arrows cross from a past day to a day ahead', async () => {
    const onChange = vi.fn()
    render(<DateNavigator dates={dates} value="2026-12-08" today="2026-12-08" onChange={onChange} ahead={{ days, upcoming: [{ date: '2026-12-09', matches: 12, tickets: 9 }] }} />)
    expect(names()).toEqual(['Mon 7 Dec, 1 won 1 lost', 'Today, Tue 8 Dec, 7 matches', 'Tomorrow, Wed 9 Dec, 12 matches', 'Thu 10 Dec, no previews yet'])
    expect(screen.getByRole('button', { name: /^Thu 10 Dec/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-09')
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-07')
  })
  it('skips a day with no previews, and offers today before any day is retained', () => {
    const { rerender } = render(<DateNavigator dates={dates} value="2026-12-09" today="2026-12-08" onChange={vi.fn()} ahead={{ days, upcoming: [{ date: '2026-12-09', matches: 12, tickets: 9 }] }} />)
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
    rerender(<DateNavigator dates={dates} value="2026-12-09" today="2026-12-08" onChange={vi.fn()} ahead={{ days, upcoming: [{ date: '2026-12-09', matches: 1, tickets: 0 }] }} />)
    expect(screen.getByRole('button', { name: 'Tomorrow, Wed 9 Dec, 1 match' })).toBeInTheDocument()
    rerender(<DateNavigator dates={[]} value="2026-12-08" today="2026-12-08" onChange={vi.fn()} ahead={{ days, upcoming: [] }} />)
    expect(screen.getByRole('button', { name: 'Today, Tue 8 Dec' })).toHaveAttribute('aria-current', 'date')
  })
})
