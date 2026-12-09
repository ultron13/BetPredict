// B-15: the visible-role queries are as strict as Testing Library's getByRole (only visible
// elements count) while skipping its per-candidate visibility walk.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { visible } from './queries.js'

function Page() {
  return (
    <main>
      <button type="button">Save</button>
      <button type="button" hidden>Delete</button>
      <div aria-hidden="true"><button type="button">Archive</button></div>
      <div style={{ display: 'none' }}><button type="button">Export</button></div>
      <section aria-label="Slip"><button type="button">Clear</button><button type="button">Copy</button></section>
      <button type="button">Copy</button>
      <div aria-hidden="true"><button type="button">Share</button></div>
      <button type="button">Share</button>
    </main>
  )
}

describe('B-15 visible(): role queries without the per-candidate visibility walk', () => {
  it('finds a visible element by role and name, like getByRole', () => {
    render(<Page />)
    expect(visible().getByRole('button', { name: 'Save' })).toBe(screen.getByRole('button', { name: 'Save' }))
  })

  it('refuses an element that exists but is hidden (hidden attribute, aria-hidden, display: none)', () => {
    render(<Page />)
    for (const name of ['Delete', 'Archive', 'Export']) expect(() => screen.getByRole('button', { name })).toThrow() // what getByRole does
    // A `hidden` element has no accessible name, so it is not found by name at all.
    expect(() => visible().getByRole('button', { name: 'Delete' })).toThrow(/Unable to find/)
    // aria-hidden and display: none are found by name, then refused as hidden.
    for (const name of ['Archive', 'Export']) expect(() => visible().getByRole('button', { name })).toThrow(/every match is hidden from the accessibility tree/)
  })

  it('is scoped to a container, and refuses several matches', () => {
    render(<Page />)
    const slip = screen.getByRole('region', { name: 'Slip' })
    expect(visible(slip).getByRole('button', { name: 'Copy' }).closest('section')).toBe(slip)
    expect(() => visible().getByRole('button', { name: 'Copy' })).toThrow(/multiple/i)
    expect(() => visible(slip).getByRole('button', { name: 'Save' })).toThrow()
  })

  it('a hidden duplicate of a visible element counts as a second match (stricter than getByRole)', () => {
    render(<Page />)
    expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy()
    expect(() => visible().getByRole('button', { name: 'Share' })).toThrow(/multiple/i)
  })

  it('getAllByRole returns only the visible matches, and throws when none is visible', () => {
    render(<Page />)
    expect(visible().getAllByRole('button')).toEqual(screen.getAllByRole('button'))
    expect(() => visible().getAllByRole('button', { name: 'Export' })).toThrow(/every match is hidden from the accessibility tree/)
  })

  it('findByRole waits for the element to appear', async () => {
    const { rerender } = render(<main />)
    setTimeout(() => rerender(<main><button type="button">Later</button></main>), 50)
    expect(await visible().findByRole('button', { name: 'Later' })).toBeTruthy()
  })
})
