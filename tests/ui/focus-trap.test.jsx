import { describe, it, expect, vi } from 'vitest'
import { useRef, useState } from 'react'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useFocusTrap, focusables } from '../../src/hooks/useFocusTrap.js'

/** @param {{ onEscape?: () => void, children: import('react').ReactNode }} props */
function Trap({ onEscape, children }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useFocusTrap(ref, open, onEscape ? () => { onEscape(); setOpen(false) } : undefined)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      <button type="button">Outside</button>
      {open && <div ref={ref} role="dialog" aria-label="Trap">{children}<button type="button" onClick={() => setOpen(false)}>Done</button></div>}
    </>
  )
}

describe('useFocusTrap', () => {
  it('moves focus in, cycles Tab both ways, and restores focus on close', async () => {
    render(<Trap><button type="button">First</button><button type="button" disabled>Off</button><a href="#x">Link</a></Trap>)
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('link', { name: 'Link' })).toHaveFocus() // disabled skipped
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus() // wrapped
    await userEvent.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(opener).toHaveFocus()
  })

  it('restores focus to the opener when a field inside takes focus with autoFocus (sign-in dialog, live 2026-12-14)', async () => {
    function Dialog({ onClose }) {
      const ref = useRef(null)
      useFocusTrap(ref, true, onClose)
      return <div ref={ref} role="dialog" aria-label="Sign in"><input aria-label="Email" autoFocus /><button type="button" onClick={onClose}>Close</button></div>
    }
    function Host() {
      const [open, setOpen] = useState(false)
      return <><button type="button" onClick={() => setOpen(true)}>Sign in</button>{open && <Dialog onClose={() => setOpen(false)} />}</>
    }
    render(<Host />)
    const opener = screen.getByRole('button', { name: 'Sign in' })
    await userEvent.click(opener)
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('calls onEscape and pulls stray focus back in', async () => {
    const onEscape = vi.fn()
    render(<Trap onEscape={onEscape}><button type="button">Inside</button></Trap>)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    screen.getByRole('button', { name: 'Outside' }).focus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Inside' })).toHaveFocus()
    screen.getByRole('button', { name: 'Outside' }).focus()
    await userEvent.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(onEscape).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('skips hidden controls and holds focus when nothing is focusable', async () => {
    const { container } = render(<div><button type="button" aria-hidden="true">A</button><div hidden><button type="button">B</button></div><button type="button">C</button></div>)
    expect(focusables(container).map((b) => b.textContent)).toEqual(['C'])

    function Empty() {
      const ref = useRef(null)
      useFocusTrap(ref, true)
      return <><button type="button">Before</button><div ref={ref}><p>Nothing to focus</p></div></>
    }
    render(<Empty />)
    const before = screen.getByRole('button', { name: 'Before' })
    before.focus()
    await userEvent.tab()
    expect(before).toHaveFocus() // Tab swallowed rather than escaping
  })
})
