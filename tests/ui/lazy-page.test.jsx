// 2026-12-12: on a cold visit to a lazy page (/sources, /insights) the page's chunk only
// started downloading after /api/slate answered (5.5 s, then 0.4 s more for the chunk): the
// lazy component is first rendered once the slate is in. lazyPage exposes preload(), which the
// app calls as soon as it knows the route, so the two downloads overlap.
import { describe, it, expect, vi } from 'vitest'
import { Suspense } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { lazyPage } from '../../src/lib/lazyPage.js'
import App from '../../src/App.jsx'
import { AGE_KEY } from '../../src/components/AgeGate.jsx'

// Evaluating this module is the download of the page's chunk in the browser.
const loaded = vi.hoisted(() => ({ sources: false }))
vi.mock('../../src/pages/Sources.jsx', () => {
  loaded.sources = true
  return { default: () => <p>sources page</p> }
})

describe('lazyPage', () => {
  it('preload() starts the import once; rendering later reuses it', async () => {
    const Page = () => <p>loaded page</p>
    const load = vi.fn(async () => ({ default: Page }))
    const Lazy = lazyPage(load)
    expect(load).not.toHaveBeenCalled()
    const p1 = Lazy.preload()
    const p2 = Lazy.preload()
    expect(load).toHaveBeenCalledTimes(1)
    expect(p1).toBe(p2)
    await p1
    render(<Suspense fallback={<p>loading</p>}><Lazy /></Suspense>)
    expect(await screen.findByText('loaded page')).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('a failed preload can be retried', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ default: () => <p>ok</p> })
    const Lazy = lazyPage(load)
    await expect(Lazy.preload()).rejects.toThrow('offline')
    await expect(Lazy.preload()).resolves.toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('App preloads the current lazy page', () => {
  it('loads the page module while the slate is still loading', async () => {
    window.localStorage.setItem(AGE_KEY, '2026-12-12T00:00:00Z')
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))) // the API never answers
    window.history.replaceState(null, '', '/sources')
    render(<App />)
    expect(screen.getByLabelText('Loading predictions')).toBeInTheDocument()
    await waitFor(() => expect(loaded.sources).toBe(true))
    expect(screen.queryByText('sources page')).toBeNull() // still waiting for the slate
    vi.unstubAllGlobals()
    window.localStorage.removeItem(AGE_KEY)
  })
})
