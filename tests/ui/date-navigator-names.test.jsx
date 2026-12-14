// 2026-12-13: on production the day buttons were named "Sat 12 Dec , 101 won 115 lost": the
// name was joined from separate spans, with a space before the comma.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
    expect(days[0]).toMatch(/^Today, \w{3} 13 Dec, 1 won 0 lost$/)
    expect(days[1]).toMatch(/^\w{3} 12 Dec, 101 won 115 lost$/)
    expect(days[2]).toMatch(/^\w{3} 11 Dec, 300 matches$/)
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
    const recs = [...container.querySelectorAll('.daychip-rec')].map((e) => e.textContent)
    expect(recs).toEqual(['107 matches', '103–69', ''])
  })
})
