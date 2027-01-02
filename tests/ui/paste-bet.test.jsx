import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, within, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Builder from '../../src/pages/Builder.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState } from '../../src/hooks/useSlip.js'
import { slate, match, tip } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

const D = '2026-12-04'
const NEXT = '2026-12-05'
const day = (date, pairs) => slate(date, [{ key: 'football', name: 'Football', matches: pairs.map(([home, away]) => match({
  id: `${home}-${away}`, home, away, kickoff: '15:00', probs: { home: 0.5, draw: 0.25, away: 0.25 }, tips: [tip('sm', 'Match Result', `${home} to win`)],
})) }])
const TODAY = day(D, [['Arsenal', 'Chelsea'], ['Leeds', 'Wolves']])
const reply = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })

let api
function App() {
  const value = useSlipState()
  useLayoutEffect(() => { api = value })
  return (
    <SlateContext.Provider value={slateCtx({ sources: TODAY.sources, generatedAt: TODAY.generatedAt, slateDate: D })}>
      <SlipContext.Provider value={value}><Builder slate={TODAY} today={D} upcoming={[{ date: NEXT, matches: 1 }]} /></SlipContext.Provider>
    </SlateContext.Provider>
  )
}
let nextDay
beforeEach(() => {
  window.localStorage.clear()
  nextDay = () => reply(day(NEXT, [['Everton', 'Fulham']]))
  vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes(NEXT) ? nextDay() : reply({ error: 'not_found' }, 404))))
})
afterEach(() => vi.unstubAllGlobals())

async function paste(text) {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Paste a placed bet' }))
  const box = screen.getByLabelText('Text of the bet')
  expect(box).toHaveFocus()
  await user.click(box)
  await user.paste(text)
  await user.click(screen.getByRole('button', { name: 'Find the matches' }))
  const found = await screen.findByRole('heading', { name: /ready|No matches/ })
  await waitFor(() => expect(found).toHaveFocus())
  return { user, panel: within(screen.getByRole('region', { name: 'Paste a placed bet' })), found }
}

describe('paste a placed bet (iteration 218)', () => {
  it('finds matches on today and the next day, and opens them with the stake and prices', async () => {
    const { user, panel, found } = await paste('Arsenal v Chelsea\nResult\nArsenal\n1.85\nEverton v Fulham\nTotal Goals\nOver 2.5\n2.00\nStake: R50')
    expect(found).toHaveTextContent('2 of 2 matches ready')
    expect(panel.getByText(/Read from the text: stake R50\.00/)).toBeInTheDocument()
    await user.click(panel.getByRole('button', { name: 'Open in the builder' }))
    expect(api.slip).toMatchObject({ stake: 50, currency: 'R', legs: [{ pick: 'Arsenal to win', userOdds: 1.85 }, { date: NEXT, pick: 'Over 2.5', userOdds: 2, tier: 'own' }] })
    expect(screen.queryByLabelText('Text of the bet')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Your accumulator' })).toHaveFocus()
    expect(screen.getByText(/From your bet/)).toBeInTheDocument()
  })

  it('asks for a pick it cannot read, and until then leaves out the stake and warns', async () => {
    const { user, panel, found } = await paste('Arsenal v Chelsea\nResult\nArsenal\n1.85\nLeeds v Wolves\nAnytime Goalscorer\nSmith\n3.00\nStake: R50')
    expect(found).toHaveTextContent('1 of 2 matches ready')
    expect(panel.getByText(/a selection missing would be marked wrongly/)).toBeInTheDocument()
    expect(panel.getByRole('button', { name: 'Open only the one that is ready' })).toBeInTheDocument()
    await user.selectOptions(panel.getByLabelText('Your pick for Leeds v Wolves'), 'Match Result: Leeds to win')
    expect(found).toHaveTextContent('2 of 2 matches ready')
    await user.click(panel.getByRole('button', { name: 'Open in the builder' }))
    expect(api.slip).toMatchObject({ stake: 50, legs: [{}, { pick: 'Leeds to win', userOdds: 3 }] })
  })

  it('a part of a bet opens without its stake', async () => {
    const { user, panel } = await paste('Arsenal v Chelsea\nResult\nArsenal\nSundowns v Chiefs\nResult\nSundowns\nStake: R50\nTotal odds: 9.00')
    expect(panel.getByText(/Not among the matches/)).toBeInTheDocument()
    await user.click(panel.getByRole('button', { name: /Open only/ }))
    expect(api.slip.legs).toHaveLength(1)
    expect(api.slip.stake).toBeNull()
    expect(api.slip.totalOdds ?? null).toBeNull()
  })

  it('says which day could not be loaded, and that a text holds no match', async () => {
    nextDay = () => reply({ error: 'x' }, 500)
    const { panel, found } = await paste('my booking code is 12345')
    expect(found).toHaveTextContent('No matches in this text')
    expect(panel.getByRole('alert')).toHaveTextContent(/5 Dec could not be loaded/)
    expect(panel.queryByRole('button', { name: /^Open/ })).toBeNull()
  })

  it('a pasted pick stays chosen in the builder beside the listed ones; an empty box is pointed out', async () => {
    const { user, panel } = await paste('Arsenal v Chelsea\nTotal Goals\nOver 2.5')
    await user.click(panel.getByRole('button', { name: 'Open in the builder' }))
    expect(screen.getByLabelText('Selection for Arsenal v Chelsea')).toHaveDisplayValue('Total Goals: Over 2.5')
    await user.click(screen.getByRole('button', { name: 'Paste a placed bet' }))
    await user.click(screen.getByRole('button', { name: 'Find the matches' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Paste the text of your bet first.')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByRole('button', { name: 'Paste a placed bet' })).toHaveFocus()
  })
})
