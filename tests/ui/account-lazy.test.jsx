// The sign-in and account dialogs load on first use, out of the main chunk (2026-12-15: main was
// 36 B over its budget). A failed load must say so, never leave "Sign in" doing nothing.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { authState } from './contexts.js'

afterEach(() => { vi.doUnmock('../../src/components/AccountDialogs.jsx'); vi.resetModules() })

const signedOut = authState({ status: 'ready', user: null })

async function mount() {
  const { default: AccountMenu } = await import('../../src/components/AccountMenu.jsx')
  const { AuthContext } = await import('../../src/hooks/useAuth.js')
  render(<AuthContext.Provider value={signedOut}><AccountMenu /></AuthContext.Provider>)
}

describe('account dialogs load on first use', () => {
  it('the main file does not import them statically', async () => {
    const { readFile } = await import('node:fs/promises')
    const src = await readFile(`${process.cwd()}/src/components/AccountMenu.jsx`, 'utf8')
    expect(src).not.toMatch(/^import[^\n]*AccountDialogs/m)
    expect(src).toMatch(/import\('\.\/AccountDialogs\.jsx'\)/)
  })

  it('a failed load shows a message with a way out', async () => {
    vi.resetModules()
    vi.doMock('../../src/components/AccountDialogs.jsx', () => ({ AuthDialog: undefined, AccountSettingsDialog: undefined })) // a chunk without the dialogs: as broken as one that 404s
    await mount()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const dlg = await screen.findByRole('alertdialog', { name: 'Could not open' })
    expect(dlg.textContent).toMatch(/Reload the page/)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('loads the real dialog when the chunk is there', async () => {
    vi.resetModules()
    await mount()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('dialog', { name: 'Sign in' })).toBeTruthy()
  })
})
