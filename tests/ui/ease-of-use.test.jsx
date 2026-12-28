// Iteration 171 (UX review of 2026-12-28, U4 to U13).
import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { useFocusAnswer } from '../../src/hooks/useFocusAnswer.js'
import { NumbersLink } from '../../src/components/NumbersLink.jsx'
import { TableScroll } from '../../src/components/ui.jsx'
import { MatchRow } from '../../src/components/MatchRow.jsx'
import { paletteItems } from '../../src/components/CommandPalette.jsx'
import Sports from '../../src/pages/Sports.jsx'
import Analytics from '../../src/pages/Analytics.jsx'
import ResponsibleGambling from '../../src/pages/ResponsibleGambling.jsx'
import { enrichSlate } from '../../src/lib/matches.js'
import { partial } from '../fixtures.mjs'

const slate = partial({ slateDate: '2026-12-28', generatedAt: '2026-12-28T06:00:00Z', sources: {}, sports: [{ key: 'football', name: 'Football', matches: [{ id: 'a', home: 'Arsenal', away: 'Chelsea', kickoffUtc: '2026-12-28T20:00:00Z', tips: [{ source: 'sm', market: 'Match Result', pick: 'Arsenal to win' }] }] }] })
const matches = enrichSlate(slate, { todayISO: '2026-12-28', now: new Date('2026-12-28T08:00:00Z') })

function Form({ send }) {
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const [done, setDone] = useState(false)
  const form = useFocusAnswer(error ?? done)
  return (
    <form ref={form} onSubmit={async (e) => { e.preventDefault(); setError(null); try { await send(); setDone(true) } catch { setError('Wrong password') } }}>
      <input aria-label="Email" /><input aria-label="Password" aria-invalid={error ? true : undefined} />
      {error && <p role="alert">{error}</p>}{done && <p role="status">Changed</p>}
      <button>Save</button>
    </form>
  )
}

describe('keyboard focus after a form is sent (U4)', () => {
  it('goes to the field the error is about, then to the success message', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined)
    render(<Form send={send} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveFocus())
  })
})

describe('finding what you need', () => {
  it('the link opens "What the numbers mean" in the app and keeps the day (U5)', async () => {
    window.history.replaceState(null, '', '/predictions?date=2026-12-10&q=ars')
    const pop = vi.fn()
    window.addEventListener('popstate', pop)
    render(<NumbersLink />)
    await userEvent.click(screen.getByRole('link', { name: 'What do these numbers mean?' }))
    window.removeEventListener('popstate', pop)
    expect(window.location.pathname + window.location.search).toBe('/numbers?date=2026-12-10')
    expect(pop).toHaveBeenCalledOnce()
    window.history.replaceState(null, '', '/')
  })
  it('a match is a heading, and its button says which match it opens (U8)', async () => {
    render(<MatchRow match={matches[0]} />)
    expect(screen.getByRole('heading', { name: 'Arsenal v Chelsea', level: 2 })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Arsenal v Chelsea: show 1 prediction' }))
    expect(screen.getByRole('button', { name: 'Arsenal v Chelsea: hide details' })).toHaveAttribute('aria-expanded', 'true')
  })
  it('"help" finds support first, and the helplines come first on its page (U9)', () => {
    const cmds = [{ id: 'x', group: 'Pages', label: 'Help me pick' }, { id: 'rg', group: 'Pages', label: 'Responsible gambling', keywords: 'help problem', first: true }]
    expect(paletteItems(cmds, [], 'help').map((c) => c.id)).toEqual(['rg', 'x'])
    expect(paletteItems(cmds, [], '').map((c) => c.id)).toEqual(['x', 'rg'])
    render(<ResponsibleGambling />)
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Free, confidential help')
  })
  it('a wide table says there is more to the right until its end is reached (U7)', () => {
    const { container } = render(<TableScroll><table><tbody><tr><td>x</td></tr></tbody></table></TableScroll>)
    const el = /** @type {HTMLElement} */ (container.firstElementChild)
    Object.defineProperties(el, { scrollWidth: { value: 600 }, clientWidth: { value: 300 } })
    fireEvent.scroll(el)
    expect(el).toHaveAttribute('data-more')
    el.scrollLeft = 300
    fireEvent.scroll(el)
    expect(el).not.toHaveAttribute('data-more')
  })
})

describe('when only the statistics fail (U12)', () => {
  it('Sports says so instead of "no settled sample"', () => {
    const { rerender } = render(<Sports matches={matches} stats={null} go={() => {}} origins={{ stats: 'unavailable' }} />)
    expect(screen.getByRole('cell', { name: 'Could not be loaded' })).toBeInTheDocument()
    rerender(<Sports matches={matches} stats={null} go={() => {}} origins={{}} />)
    expect(screen.getByRole('cell', { name: 'Loading…' })).toBeInTheDocument()
  })
  it('Performance offers to try again', async () => {
    const onRefresh = vi.fn()
    render(<Analytics stats={null} sourcesMap={{}} params={new URLSearchParams()} setParams={() => {}} origins={{ stats: 'unavailable' }} onRefresh={onRefresh} />)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRefresh).toHaveBeenCalledOnce()
  })
})
