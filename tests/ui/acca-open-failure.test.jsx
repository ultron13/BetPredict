// Iteration 206: the Overview fetches an accumulator's selections when "Open in builder" needs them.
import { it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { SlipContext } from '../../src/hooks/useSlip.js'
import { FeaturedAccaPanel } from '../../src/components/dashboard.jsx'
import { partial } from '../fixtures.mjs'

const net = vi.hoisted(() => ({ down: true }))
vi.mock('../../src/lib/accaLegs.js', () => ({
  get accaToSlipLegs() {
    if (net.down) throw new Error('Failed to fetch dynamically imported module')
    return () => [{ key: 'k' }]
  },
}))
afterEach(() => vi.unstubAllGlobals())

it('says so when they cannot be fetched, stays on the page, and can be tried again', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]')))
  const go = vi.fn()
  const loadLegs = vi.fn()
  const acca = { size: 2, status: 'built', legs: [], agreeLegs: 0, unestimatedLegs: 0, combinedProb: 0.5, fairOdds: 2 }
  render(<SlipContext.Provider value={partial({ loadLegs })}><FeaturedAccaPanel slate={partial({ slateDate: '2026-12-04', sports: [], accumulators: [acca] })} stats={null} go={go} /></SlipContext.Provider>)
  await userEvent.click(screen.getByRole('button', { name: 'Open in builder' }))
  const again = await screen.findByRole('button', { name: 'Could not open. Try again' })
  expect(go).not.toHaveBeenCalled()
  net.down = false
  await userEvent.click(again)
  await waitFor(() => expect(go).toHaveBeenCalledWith('/builder'))
  expect(loadLegs).toHaveBeenCalledWith([{ key: 'k' }], 'BetPredict 2-selection')
})
