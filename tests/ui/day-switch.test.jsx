// I-20: "Today" and "Tomorrow" sections for the predictions and the tickets.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DaySwitch } from '../../src/components/filters.jsx'
import TicketsPosted from '../../src/components/TicketsPosted.jsx'
import { slateUrls } from '../../src/lib/api.js'
import { upcomingSummary } from '../../src/hooks/useAppData.js'

describe('IMP-20 Today / Tomorrow', () => {
  it('IMP-20-4 DaySwitch picks today or tomorrow; tomorrow is off until its slate exists', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<DaySwitch today="2026-12-08" value="2026-12-08" upcoming={{ date: '2026-12-09', matches: 12, tickets: 9 }} onChange={onChange} />)
    expect(screen.getByRole('button', { name: /^Today/ })).toHaveAttribute('aria-pressed', 'true')
    const tomorrow = screen.getByRole('button', { name: /^Tomorrow/ })
    expect(tomorrow).toHaveTextContent('12')
    await userEvent.click(tomorrow)
    expect(onChange).toHaveBeenLastCalledWith('2026-12-09')
    rerender(<DaySwitch today="2026-12-08" value="2026-12-09" upcoming={{ date: '2026-12-09', matches: 12, tickets: 9 }} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: /^Today/ }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-08')
    rerender(<DaySwitch today="2026-12-08" value="2026-12-08" upcoming={null} onChange={onChange} />)
    expect(screen.getByRole('button', { name: /^Tomorrow/ })).toBeDisabled()
  })

  it('IMP-20-5 provisional tickets say they are provisional and when the final ones come', () => {
    const s = { slateDate: '2026-12-09', accumulators: [{ status: 'built' }, { status: 'built' }], accumulatorsMeta: { builtAt: '2026-12-08T13:00:00Z', provisional: true } }
    render(<TicketsPosted slate={s} />)
    expect(screen.getByText(/2 provisional tickets/)).toHaveTextContent('The final tickets are posted at midnight')
  })

  it('IMP-20-6 a dated slate falls back to upcoming.json; the summary counts matches and built tickets', () => {
    expect(slateUrls('2026-12-09').statics).toContain('/data/upcoming.json')
    expect(upcomingSummary({ slateDate: '2026-12-09', totals: { matches: 5 }, accumulators: [{ status: 'built' }, { status: 'insufficient' }] }))
      .toEqual({ date: '2026-12-09', matches: 5, tickets: 1 })
    expect(upcomingSummary(null)).toBeNull()
  })
})
