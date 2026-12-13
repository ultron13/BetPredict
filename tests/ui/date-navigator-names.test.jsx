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
    render(<DateNavigator dates={dates} value="2026-12-12" onChange={vi.fn()} />)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
    const days = names.filter((n) => /Dec/.test(n))
    expect(days).toHaveLength(3)
    expect(days[0]).toMatch(/^Latest, \w{3} 13 Dec, 1 won 0 lost$/)
    expect(days[1]).toMatch(/^\w{3} 12 Dec, 101 won 115 lost$/)
    expect(days[2]).toMatch(/^\w{3} 11 Dec, 300 matches$/)
    for (const n of days) expect(n).not.toMatch(/ ,/)
    expect(screen.getByRole('button', { name: /12 Dec, 101 won 115 lost/ })).toHaveAttribute('aria-current', 'date')
  })
})
