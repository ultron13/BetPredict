// Iteration 145: a part of a page loaded apart from the main script.
import { describe, it, expect, vi } from 'vitest'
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
  it('is left out when it cannot load, and the page stays', async () => {
    const Part = lazyParts(async () => { throw new Error('gone') }, () => true)(() => Hello, <p>room</p>)
    render(<><p>page</p><Part name="Ann" /></>)
    await vi.waitFor(() => expect(screen.queryByText('room')).toBeNull())
    expect(screen.getByText('page')).toBeTruthy()
  })
})
