import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { CommandPalette, usePaletteShortcut, paletteItems } from '../../src/components/CommandPalette.jsx'

const matches = [
  { home: 'Arsenal', away: 'Chelsea' },
  { home: 'Atlético Madrid', away: 'Arsenal Tula' },
  { home: 'Leeds', away: 'Hull' },
]
function commands(spy) {
  return [
    { id: 'page:/', group: 'Pages', label: 'Overview', keywords: '', run: () => spy('overview') },
    { id: 'page:/tracker', group: 'Pages', label: 'Bet tracker', keywords: 'tracker', run: () => spy('tracker') },
    { id: 'act:theme', group: 'Actions', label: 'Switch to light theme', keywords: 'theme dark mode', run: () => spy('theme') },
  ]
}

function Harness({ spy, onTeam }) {
  const [open, setOpen] = useState(false)
  usePaletteShortcut(setOpen)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      <input aria-label="Other field" />
      <CommandPalette open={open} onClose={() => setOpen(false)} commands={commands(spy)} matches={matches} onTeam={onTeam} />
    </>
  )
}

describe('paletteItems', () => {
  it('lists every command for an empty query and matches labels, keywords and accents', () => {
    expect(paletteItems(commands(vi.fn()), matches, '').map((i) => i.id)).toEqual(['page:/', 'page:/tracker', 'act:theme'])
    expect(paletteItems(commands(vi.fn()), matches, 'MODE').map((i) => i.id)).toEqual(['act:theme'])
    expect(paletteItems(commands(vi.fn()), matches, 'atletico').map((i) => i.label)).toEqual(['Atlético Madrid'])
  })
  it('adds teams only from 2 characters, once each, with the fixture as a hint', () => {
    expect(paletteItems([], matches, 'a').length).toBe(0)
    const ars = paletteItems([], matches, 'ars')
    expect(ars.map((i) => [i.label, i.hint])).toEqual([['Arsenal', 'Arsenal v Chelsea'], ['Arsenal Tula', 'Atlético Madrid v Arsenal Tula']])
    const words = paletteItems([], [{ home: 'Melbourne Stars', away: 'Chicago Bears' }, { home: 'Manchester United', away: 'West Ham' }], 'ars')
    expect(words).toEqual([])
    expect(paletteItems([], [{ home: 'Manchester United', away: 'West Ham' }], 'uni').map((i) => i.label)).toEqual(['Manchester United'])
    expect(paletteItems([], [{ home: 'Manchester United', away: 'West Ham' }], 'manchester u').map((i) => i.label)).toEqual(['Manchester United'])
    // By the full name too: "manchester" finds Man City, "tottenham hotspur" finds Tottenham.
    const short = [{ home: 'Man City', away: 'Tottenham' }]
    expect(paletteItems([], short, 'manchester').map((i) => i.label)).toEqual(['Man City'])
    expect(paletteItems([], short, 'tottenham hotspur').map((i) => i.label)).toEqual(['Tottenham'])
    expect(paletteItems([], short, 'manchester united')).toEqual([])
    const many = Array.from({ length: 20 }, (_, i) => ({ home: `Team${'abcdefghijklmnopqrst'[i]}`, away: 'Other' }))
    expect(paletteItems([], many, 'team')).toHaveLength(8)
  })
})

describe('CommandPalette', () => {
  it('opens with Ctrl K, filters, moves with the arrows, and runs on Enter', async () => {
    const spy = vi.fn()
    render(<Harness spy={spy} onTeam={vi.fn()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const dialog = screen.getByRole('dialog', { name: 'Command palette' })
    const input = within(dialog).getByRole('combobox')
    expect(input).toHaveFocus()
    expect(within(dialog).getAllByRole('option')).toHaveLength(3)
    expect(within(dialog).getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowDown}')
    expect(input).toHaveAttribute('aria-activedescendant', 'palette-page:/tracker')
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    expect(input).toHaveAttribute('aria-activedescendant', 'palette-act:theme')
    await userEvent.keyboard('{Enter}')
    expect(spy).toHaveBeenCalledWith('theme')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('finds a team and opens it, says when nothing matches, and closes with Escape or the backdrop', async () => {
    const onTeam = vi.fn()
    render(<Harness spy={vi.fn()} onTeam={onTeam} />)
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)
    await userEvent.keyboard('leed')
    await userEvent.click(screen.getByRole('option', { name: /Leeds/ }))
    expect(onTeam).toHaveBeenCalledWith('Leeds')
    expect(opener).toHaveFocus()

    await userEvent.click(opener)
    await userEvent.keyboard('zzz')
    expect(screen.getByRole('status')).toHaveTextContent('No page, action or team matches “zzz”.')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(opener)
    fireEvent.mouseDown(document.querySelector('.palette-scrim'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens with "/" but not while typing in a field, and Ctrl K toggles it closed', () => {
    render(<Harness spy={vi.fn()} onTeam={vi.fn()} />)
    fireEvent.keyDown(screen.getByLabelText('Other field'), { key: '/' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(document.body, { key: '/' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'K', metaKey: true })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('highlights the option under the mouse', async () => {
    render(<Harness spy={vi.fn()} onTeam={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    const opts = screen.getAllByRole('option')
    fireEvent.mouseMove(opts[2])
    expect(opts[2]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByText('Pages')).toHaveLength(1)
    expect(screen.getAllByText('Actions')).toHaveLength(1)
  })
})

describe('palette focus', () => {
  it('keeps Tab inside the dialog and returns focus to the opener', async () => {
    render(<Harness spy={vi.fn()} onTeam={vi.fn()} />)
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)
    const box = screen.getByRole('combobox', { name: 'Search pages, actions and teams' })
    expect(box).toHaveFocus()
    await userEvent.tab()
    expect(box).toHaveFocus()
    await userEvent.tab({ shift: true })
    expect(box).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })
})

