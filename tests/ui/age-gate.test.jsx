// UI-RG-01: the 18+ gate appears on first visit, blocks content until confirmed, and is remembered.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { AgeGated, AGE_KEY, ageConfirmed } from '../../src/components/AgeGate.jsx'
import App from '../../src/App.jsx'

const Content = () => <p>secret odds</p>

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('age gate', () => {
  it('blocks content until the visitor confirms, then remembers it', async () => {
    const { unmount } = render(<AgeGated><Content /></AgeGated>)
    expect(screen.getByRole('dialog', { name: 'BetPredict is for adults only' })).toBeInTheDocument()
    expect(screen.queryByText('secret odds')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'I am 18 or older' }))
    expect(screen.getByText('secret odds')).toBeInTheDocument()
    expect(window.localStorage.getItem(AGE_KEY)).toMatch(/^\d{4}-/)
    unmount()
    render(<AgeGated><Content /></AgeGated>)
    expect(screen.getByText('secret odds')).toBeInTheDocument() // remembered
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('an under-18 answer keeps content blocked and points to help', async () => {
    render(<AgeGated><Content /></AgeGated>)
    await userEvent.click(screen.getByRole('button', { name: 'I am under 18' }))
    expect(screen.getByText(/need to be 18 or older/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Gambling Therapy' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'I am 18 or older' })).toBeNull()
    expect(screen.queryByText('secret odds')).toBeNull()
    expect(window.localStorage.getItem(AGE_KEY)).toBeNull()
  })
  it('the support page is reachable without confirming', () => {
    window.history.replaceState(null, '', '/responsible-gambling')
    render(<AgeGated><Content /></AgeGated>)
    expect(screen.getByText('secret odds')).toBeInTheDocument()
  })
  it('survives blocked storage: confirmed for this visit only', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(ageConfirmed()).toBe(false)
    render(<AgeGated><Content /></AgeGated>)
    await userEvent.click(screen.getByRole('button', { name: 'I am 18 or older' }))
    expect(screen.getByText('secret odds')).toBeInTheDocument()
    get.mockRestore()
    set.mockRestore()
  })
})

describe('age gate inside the app', () => {
  it('leaving the support page without confirming shows the gate again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    window.scrollTo = vi.fn()
    window.history.replaceState(null, '', '/responsible-gambling')
    render(<AgeGated><App /></AgeGated>)
    expect(screen.getByRole('heading', { level: 1, name: 'Responsible gambling' })).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('link', { name: 'Predictions' })[0])
    expect(screen.getByRole('dialog', { name: 'BetPredict is for adults only' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Predictions' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'I am 18 or older' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Predictions' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})

