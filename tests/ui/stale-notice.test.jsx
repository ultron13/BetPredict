import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import StaleSlateNotice, { daysBehind } from '../../src/components/StaleSlateNotice.jsx'

describe('FRESH-06 StaleSlateNotice', () => {
  it('counts whole days behind', () => {
    expect(daysBehind('2026-12-05', '2026-12-07')).toBe(2)
    expect(daysBehind('2026-12-07', '2026-12-07')).toBe(0)
    expect(daysBehind('2026-12-08', '2026-12-07')).toBe(-1)
    expect(daysBehind(null, '2026-12-07')).toBe(0)
  })
  it('renders nothing for today\'s (or a future) slate', () => {
    const { container } = render(<StaleSlateNotice slateDate="2026-12-07" today="2026-12-07" />)
    expect(container).toBeEmptyDOMElement()
  })
  it('says "yesterday" or "N days ago", with or without a refresh button', () => {
    const { rerender } = render(<StaleSlateNotice slateDate="2026-12-06" today="2026-12-07" />)
    expect(screen.getByRole('status')).toHaveTextContent('(yesterday)')
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<StaleSlateNotice slateDate="2026-12-05" today="2026-12-07" onRefresh={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent('(2 days ago)')
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })
})
