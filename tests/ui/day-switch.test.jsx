// I-20: "Today" and "Tomorrow" sections for the predictions and the tickets.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { DaySwitch } from '../../src/components/DaySwitch.jsx'
import TicketsPosted from '../../src/components/TicketsPosted.jsx'
import { slateUrls } from '../../src/lib/api.js'
import { upcomingSummary, daysAhead } from '../../src/hooks/useAppData.js'
import { partial } from '../fixtures.mjs'

describe('IMP-20 Today / Tomorrow', () => {
  it('IMP-20-4 DaySwitch picks today, tomorrow or the day after; a day is off until its slate exists', async () => {
    const onChange = vi.fn()
    const days = ['2026-12-09', '2026-12-10']
    const up = [{ date: '2026-12-09', matches: 12, tickets: 9 }]
    const { rerender } = render(<DaySwitch today="2026-12-08" value="2026-12-08" days={days} upcoming={up} onChange={onChange} />)
    expect(screen.getByRole('button', { name: /^Today/ })).toHaveAttribute('aria-pressed', 'true')
    const tomorrow = screen.getByRole('button', { name: /^Tomorrow/ })
    expect(tomorrow).toHaveTextContent('12')
    await userEvent.click(tomorrow)
    expect(onChange).toHaveBeenLastCalledWith('2026-12-09')
    expect(screen.getByRole('button', { name: /Thu 10 Dec/ })).toBeDisabled() // no previews for the day after yet
    rerender(<DaySwitch today="2026-12-08" value="2026-12-10" days={days} upcoming={[...up, { date: '2026-12-10', matches: 4, tickets: 2 }]} onChange={onChange} />)
    expect(screen.getByRole('button', { name: /Thu 10 Dec/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: /^Today/ }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-08')
    rerender(<DaySwitch today="2026-12-08" value="2026-12-08" days={days} onChange={onChange} />)
    expect(screen.getByRole('button', { name: /^Tomorrow/ })).toBeDisabled()
  })

  it('keeps the room for a day\'s count while it loads, hidden from screen readers (CLS, live 2026-12-14)', () => {
    const days = ['2026-12-09', '2026-12-10']
    const { rerender } = render(<DaySwitch today="2026-12-08" value="2026-12-08" days={days} upcoming={[]} onChange={() => {}} />)
    const tomorrow = screen.getByRole('button', { name: /^Tomorrow/ })
    const slot = tomorrow.querySelector('.sporttab-count')
    expect(slot).toHaveClass('is-placeholder')
    expect(slot).toHaveAttribute('aria-hidden', 'true')
    expect(tomorrow).toHaveAccessibleName('Tomorrow Wed 9 Dec')
    rerender(<DaySwitch today="2026-12-08" value="2026-12-08" days={days} upcoming={[{ date: '2026-12-09', matches: 116, tickets: 9 }]} onChange={() => {}} />)
    const count = tomorrow.querySelector('.sporttab-count')
    expect(count).not.toHaveClass('is-placeholder')
    expect(count).toHaveTextContent('116')
    expect(tomorrow).toHaveAccessibleName('Tomorrow Wed 9 Dec 116')
  })

  it('IMP-20-5 provisional tickets say they are provisional and when the final ones come', () => {
    const s = { slateDate: '2026-12-09', accumulators: [{ status: 'built' }, { status: 'built' }], accumulatorsMeta: { builtAt: '2026-12-08T13:00:00Z', provisional: true } }
    render(<TicketsPosted slate={s} />)
    expect(screen.getByText(/2 provisional accumulators/)).toHaveTextContent('The final accumulators are posted at midnight')
  })

  it('IMP-20-6 a dated slate falls back to upcoming.json; the summary counts matches and built tickets', () => {
    expect(slateUrls('2026-12-09').statics).toContain('/data/upcoming/2026-12-09.json')
    expect(upcomingSummary(partial({ slateDate: '2026-12-09', totals: { matches: 5 }, accumulators: [{ status: 'built' }, { status: 'insufficient' }] })))
      .toEqual({ date: '2026-12-09', matches: 5, tickets: 1 })
    expect(upcomingSummary(null)).toBeNull()
    expect(upcomingSummary(partial({ slateDate: '2026-12-09', totals: { matches: 0 }, accumulators: [], ticketCount: 0 }))).toBeNull() // nothing saved yet
    // S14-4: the next days come without their tickets, with the count the server made
    expect(upcomingSummary(partial({ slateDate: '2026-12-09', totals: { matches: 5 }, accumulators: [], ticketCount: 66 }))).toEqual({ date: '2026-12-09', matches: 5, tickets: 66 })
    expect(slateUrls('2026-12-09', { ticketCount: true }).api).toBe('/api/slate?date=2026-12-09&tickets=count')
    expect(slateUrls('2026-12-09', { ticketCount: true }).statics).toEqual(slateUrls('2026-12-09').statics) // static files stay whole
    expect(daysAhead(2, new Date(2026, 11, 31, 12))).toEqual(['2027-01-01', '2027-01-02'])
    // The slates' day, not the viewer's (live 2026-12-14: 21:30 on 13 Dec in Honolulu is
    // 09:30 on 14 Dec in Johannesburg; the switch offered 14 Dec as "Tomorrow").
    expect(daysAhead(2, new Date('2026-12-14T07:30:00Z'))).toEqual(['2026-12-15', '2026-12-16'])
    expect(daysAhead(2, new Date('2026-12-13T22:30:00Z'))).toEqual(['2026-12-15', '2026-12-16']) // 00:30 SAST on the 14th
  })
})
