// Iteration 145: a part of a page loaded apart from the main script.
import { describe, it, expect, vi } from 'vitest'
import { userEvent } from '@testing-library/user-event'
import { render, screen, act } from '@testing-library/react'
import { lazyParts } from '../../src/lib/lazyPart.jsx'

const Hello = (/** @type {{ name: string }} */ { name }) => <p>Hello {name}</p>

describe('lazyParts', () => {
  it('keeps its place while it loads, then shows', async () => {
    const load = vi.fn(async () => ({ Hello }))
    const Part = lazyParts(load, () => false)((m) => m.Hello, <p>room</p>)
    expect(load).not.toHaveBeenCalled()
    render(<Part name="Ann" />)
    expect(screen.getByText('room')).toBeTruthy()
    expect(await screen.findByText('Hello Ann')).toBeTruthy()
  })
  it('asked for early, it is there with the page', async () => {
    const load = vi.fn(async () => ({ Hello }))
    const Part = lazyParts(load, () => true)((m) => m.Hello, <p>room</p>)
    expect(load).toHaveBeenCalledTimes(1)
    await act(async () => {})
    render(<Part name="Ann" />)
    expect(screen.getByText('Hello Ann')).toBeTruthy()
  })
  it('asked for ahead of need, it is there when first shown (iteration 150)', async () => {
    const load = vi.fn(async () => ({ Hello }))
    const parts = lazyParts(load, () => false)
    const Part = parts((m) => m.Hello, <p>room</p>)
    parts.load()
    await act(async () => {})
    render(<Part name="Ann" />)
    expect(screen.getByText('Hello Ann')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(1)
  })
  it('offers to try again where it failed, and a second load that works shows it', async () => {
    const load = vi.fn(async () => ({ Hello })).mockRejectedValueOnce(new Error('gone'))
    const Part = lazyParts(load, () => false)((m) => m.Hello, <p>room</p>)
    render(<Part name="Ann" />)
    await userEvent.click(await screen.findByRole('button', { name: /Try again/ }))
    expect(await screen.findByText('Hello Ann')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
  })
  it('keeps a place that depends on what it will show (iteration 213)', async () => {
    const Part = lazyParts(async () => ({ Hello }), () => false)((m) => m.Hello, ({ name }) => <p>room for {name}</p>)
    render(<Part name="Ann" />)
    expect(screen.getByText('room for Ann')).toBeTruthy()
    expect(await screen.findByText('Hello Ann')).toBeTruthy()
  })
  it('without a place of its own it is left out, and tried again when next shown', async () => {
    const load = vi.fn(async () => ({ Hello })).mockRejectedValueOnce(new Error('gone'))
    const Part = lazyParts(load, () => false)((m) => m.Hello)
    const { unmount } = render(<><p>page</p><Part name="Ann" /></>)
    await act(async () => {})
    expect(document.body.textContent).toBe('page')
    unmount()
    render(<Part name="Ann" />)
    expect(await screen.findByText('Hello Ann')).toBeTruthy()
  })
})
