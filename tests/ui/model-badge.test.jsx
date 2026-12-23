// Iteration 89: the statistical model's badge read "AI", also on slates already stored.
import { it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SourceBadge, SlateContext } from '../../src/components/predictions.jsx'
import { SOURCES } from '../../scripts/lib/slate.mjs'
import { slateCtx } from './contexts.js'

it('the model is badged BP, not AI, whatever the stored slate says', () => {
  const sources = { model: { name: 'BetPredict Model', short: 'AI', color: '#7c5cff' } }
  render(<SlateContext.Provider value={slateCtx({ sources })}><SourceBadge id="model" /></SlateContext.Provider>)
  expect(screen.getByText('BP')).toBeInTheDocument()
  expect(screen.queryByText('AI')).toBeNull()
  expect(SOURCES.model.short).toBe('BP')
})
