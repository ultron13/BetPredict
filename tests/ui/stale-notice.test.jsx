import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import StaleSlateNotice, { daysBehind, RECHECK_MS } from '../../src/components/StaleSlateNotice.jsx'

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
  it('X-4: an old saved copy shown because the API is down says so, not "not published yet"', () => {
    const { rerender } = render(<StaleSlateNotice slateDate="2026-12-05" today="2026-12-07" origin="static" />)
    expect(screen.getByRole('status')).toHaveTextContent(/live data cannot be reached.*last saved copy.*2 days ago/)
    expect(screen.getByRole('status')).not.toHaveTextContent('not published yet')
    rerender(<StaleSlateNotice slateDate="2026-12-05" today="2026-12-07" origin="live" />)
    expect(screen.getByRole('status')).toHaveTextContent('not published yet')
  })
  it('looks for the new slate every few minutes while shown, and stops once it is today\'s', () => {
    vi.useFakeTimers()
    try {
      const onRefresh = vi.fn()
      const { rerender } = render(<StaleSlateNotice slateDate="2026-12-06" today="2026-12-07" onRefresh={onRefresh} />)
      expect(screen.getByRole('status')).toHaveTextContent('this page looks for it every few minutes')
      vi.advanceTimersByTime(RECHECK_MS - 1)
      expect(onRefresh).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(onRefresh).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(RECHECK_MS)
      expect(onRefresh).toHaveBeenCalledTimes(2)
      rerender(<StaleSlateNotice slateDate="2026-12-07" today="2026-12-07" onRefresh={onRefresh} />)
      vi.advanceTimersByTime(5 * RECHECK_MS)
      expect(onRefresh).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
