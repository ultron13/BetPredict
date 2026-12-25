// Iteration 129: a dialog showed with its field focused, but listened for Escape only once the
// browser had painted. On a busy device an Escape pressed in between was lost (seen twice under
// load on 2026-12-25). Here Escape is pressed as soon as the dialog is in the page: a parent's
// layout effect runs after the dialog's own and before anything that waits for the paint.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useLayoutEffect, useRef, useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { AuthDialog } from '../../src/components/AccountDialogs.jsx'
import { CommandPalette } from '../../src/components/CommandPalette.jsx'
import AssistantPanel from '../../src/components/AssistantPanel.jsx'
import { useFocusTrap } from '../../src/hooks/useFocusTrap.js'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { authState } from './contexts.js'

/** @typedef {(open: boolean, close: () => void) => import('react').ReactNode} Draw */

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
})
afterEach(() => vi.unstubAllGlobals())

/** @param {{ draw: Draw, onPress: (focused: Element | null) => void }} props */
function Opener({ draw, onPress }) {
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!open) return
    onPress(document.activeElement)
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  }, [open, onPress])
  return <><button type="button" onClick={() => setOpen(true)}>Open</button>{draw(open, () => setOpen(false))}</>
}

/** The phone menu: always in the page, trapped only while open. @param {{ open: boolean, onClose: () => void }} props */
function Drawer({ open, onClose }) {
  const ref = useRef(null)
  useFocusTrap(ref, open, onClose)
  return <nav ref={ref} data-testid="drawer" data-open={open}><a href="#x">Link</a></nav>
}

/** @type {Array<[string, string, Draw]>} */
const CASES = [
  ['the sign-in dialog', '[role=dialog]', (open, close) => open && <AuthDialog onClose={close} />],
  ['the command palette', '[role=dialog]', (open, close) => <CommandPalette open={open} onClose={close} commands={[]} onTeam={() => {}} />],
  ['the assistant', 'aside.assistant', (open, close) => <AssistantPanel open={open} onClose={close} />],
  ['the phone menu', '[data-open=true]', (open, close) => <Drawer open={open} onClose={close} />],
]

describe('Escape as soon as a dialog appears', () => {
  it.each(CASES)('closes %s and returns focus to its button', (_name, selector, draw) => {
    /** @type {Array<string | undefined>} */
    const focused = []
    const onPress = (/** @type {Element | null} */ el) => focused.push(el?.tagName)
    const { container } = render(<AuthContext.Provider value={authState({ status: 'ready', user: null })}><Opener draw={draw} onPress={onPress} /></AuthContext.Provider>)
    const button = screen.getByRole('button', { name: 'Open' })
    button.focus()
    fireEvent.click(button)
    expect(focused, 'focus had moved in').toEqual([expect.stringMatching(/^(INPUT|TEXTAREA|A)$/)])
    expect(container.querySelector(selector)).toBeNull()
    expect(button).toHaveFocus()
  })

  it('the command palette closes with Escape when focus has left its search box', () => {
    const onClose = vi.fn()
    render(<CommandPalette open onClose={onClose} commands={[]} onTeam={() => {}} />)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })
})
