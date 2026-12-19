// 2026-12-13: on a 390 px screen the Accumulators, Results and Sources tables scrolled sideways
// in boxes a keyboard could not reach (no link or button inside; WCAG 2.1.1).
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TableScroll } from '../../src/components/ui.jsx'

const sizes = (scrollWidth, clientWidth) => {
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => scrollWidth })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => clientWidth })
}
afterEach(() => {
  // Drop the test's getters so jsdom's own apply again.
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

describe('TableScroll', () => {
  it('is a focusable region named after its table while the table is wider than the box', () => {
    sizes(786, 341)
    render(<TableScroll><table aria-label="Settled matches"><tbody><tr><td>x</td></tr></tbody></table></TableScroll>)
    const region = screen.getByRole('region', { name: 'Settled matches (scrolls sideways)' })
    expect(region).toHaveAttribute('tabindex', '0')
    expect(region).toHaveClass('table-scroll')
  })
  it('takes the caption, or a given label, for its name', () => {
    sizes(500, 300)
    render(<TableScroll className="table-wrap"><table><caption>Tickets</caption><tbody><tr><td>x</td></tr></tbody></table></TableScroll>)
    expect(screen.getByRole('region', { name: 'Tickets (scrolls sideways)' })).toHaveClass('table-wrap')
  })
  it('is a plain box that adds no Tab stop when the table fits', () => {
    sizes(300, 300)
    const { container } = render(<TableScroll label="Fits"><table><tbody><tr><td>x</td></tr></tbody></table></TableScroll>)
    expect(screen.queryByRole('region')).toBeNull()
    expect(container.firstChild).not.toHaveAttribute('tabindex')
  })
  it('is named after its panel\'s heading when the table has no label or caption', () => {
    sizes(500, 300)
    render(<section className="panel"><h2>Settled matches</h2><TableScroll><table><tbody><tr><td>x</td></tr></tbody></table></TableScroll></section>)
    expect(screen.getByRole('region', { name: 'Settled matches (scrolls sideways)' })).toBeInTheDocument()
  })
})
