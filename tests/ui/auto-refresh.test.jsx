import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useAutoRefresh, AUTO_REFRESH_MS } from '../../src/hooks/useAutoRefresh.js'

const setVisibility = (state) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

afterEach(() => { vi.useRealTimers(); setVisibility('visible') })

describe('useAutoRefresh', () => {
  it('reloads every interval while the tab is in view, not while it is hidden', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const { unmount } = renderHook(() => useAutoRefresh(refresh))
    vi.advanceTimersByTime(AUTO_REFRESH_MS - 1)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    setVisibility('hidden')
    vi.advanceTimersByTime(3 * AUTO_REFRESH_MS)
    expect(refresh).toHaveBeenCalledTimes(1)
    // Back in view after longer than the interval: at once.
    setVisibility('visible')
    expect(refresh).toHaveBeenCalledTimes(2)
    unmount()
    vi.advanceTimersByTime(3 * AUTO_REFRESH_MS)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('does nothing by itself when off, and starts again when on (iteration 194)', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const { rerender } = renderHook(({ off }) => useAutoRefresh(refresh, { off }), { initialProps: { off: true } })
    setVisibility('hidden')
    vi.advanceTimersByTime(3 * AUTO_REFRESH_MS)
    setVisibility('visible')
    window.dispatchEvent(new Event('online'))
    expect(refresh).not.toHaveBeenCalled()
    rerender({ off: false })
    window.dispatchEvent(new Event('online'))
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('does not reload on a quick switch back to the tab', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    renderHook(() => useAutoRefresh(refresh))
    vi.advanceTimersByTime(60_000)
    setVisibility('hidden')
    setVisibility('visible')
    expect(refresh).not.toHaveBeenCalled()
  })
})
