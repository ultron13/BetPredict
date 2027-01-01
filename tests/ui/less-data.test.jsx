// "Use less data" (iteration 194): the browser's own setting, unless one is chosen here.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { DATA_KEY, applyLessData, currentLessData, setDataChoice, useLessData } from '../../src/hooks/useLessData.js'

/** @param {boolean | undefined} saveData */
const browserAsks = (saveData) => {
  const connection = Object.assign(new EventTarget(), { saveData })
  Object.defineProperty(window.navigator, 'connection', { value: saveData === undefined ? undefined : connection, configurable: true })
  return connection
}
afterEach(() => { act(() => setDataChoice('auto')); window.localStorage.clear(); browserAsks(undefined); applyLessData(false); vi.restoreAllMocks() })

describe('useLessData', () => {
  it('follows the browser until something is chosen, and marks the page for its fonts', () => {
    const connection = browserAsks(false)
    const { result } = renderHook(() => useLessData())
    expect(result.current).toBe(false)
    expect(document.documentElement).not.toHaveAttribute('data-data')
    act(() => { connection.saveData = true; connection.dispatchEvent(new Event('change')) })
    expect(result.current).toBe(true)
    expect(document.documentElement).toHaveAttribute('data-data', 'less')
    act(() => setDataChoice('normal'))
    expect(result.current).toBe(false)
    expect(document.documentElement).not.toHaveAttribute('data-data')
    expect(window.localStorage.getItem(DATA_KEY)).toBe('normal')
  })

  it('is normal in browsers that do not say, and can be chosen there; an unknown choice is ignored', () => {
    browserAsks(undefined)
    expect(currentLessData()).toBe(false)
    act(() => setDataChoice('less'))
    act(() => setDataChoice('none'))
    expect(currentLessData()).toBe(true)
  })
})
