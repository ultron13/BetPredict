// I-03: settlement coverage on the Data sources page and in the admin data-quality panel.
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { SettlementCoverage } from '../../src/pages/Sources.jsx'
import { ResultBadge } from '../../src/components/predictions.jsx'
import { slateCtx } from './contexts.js'

const COVERAGE = {
  totals: { tipped: 60, settled: 36, listed: 9, noSource: 15, noSourceFinal: 12, unchecked: 0 },
  rows: [
    { sport: 'football', competition: 'Scottish Premiership', tipped: 6, settled: 0, listed: 0, noSource: 6, noSourceFinal: 6, unchecked: 0 },
    { sport: 'basketball', competition: 'Competition not stated', tipped: 3, settled: 0, listed: 0, noSource: 3, noSourceFinal: 1, unchecked: 0 },
    { sport: 'football', competition: 'Championship', tipped: 20, settled: 12, listed: 8, noSource: 0, noSourceFinal: 0, unchecked: 0 },
  ],
}

describe('I-03 settlement coverage in the UI', () => {
  it('IMP-03-9 the Data sources page lists every competition with its gaps, worst first', () => {
    render(<SettlementCoverage coverage={COVERAGE} />)
    const table = screen.getByRole('table', { name: /settlement coverage/i })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent(/Scottish Premiership.*6.*0.*0.*6/)
    expect(rows[1]).toHaveTextContent('Basketball')
    expect(screen.getByText(/15 tipped matches have no result source/)).toBeInTheDocument()
  })
  it('IMP-24-8 names Statarea among the result sources, with its league-only rule', () => {
    render(<SettlementCoverage coverage={COVERAGE} />)
    expect(screen.getByText(/Statarea date pages \(league matches only, when enabled\)/)).toBeInTheDocument()
  })
  it('IMP-24-21 names OpenLigaDB among the result sources with the attribution its ODbL licence asks for', () => {
    render(<SettlementCoverage coverage={COVERAGE} />)
    expect(screen.getByText(/OpenLigaDB \(Champions, Europa and Conference League\)/)).toBeInTheDocument()
    const credit = screen.getByText(/Daten von OpenLigaDB/)
    expect(credit).toHaveTextContent('Daten von OpenLigaDB (www.openligadb.de), lizenziert unter ODbL 1.0')
    expect(within(credit).getByRole('link', { name: 'www.openligadb.de' })).toHaveAttribute('href', 'https://www.openligadb.de')
  })
  it('says so when coverage was not reported or there are no gaps', () => {
    // While the statistics load it says so, not that the server did not report them (live 2026-12-15).
    const loading = render(<SettlementCoverage coverage={null} loading />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading settlement coverage')
    expect(screen.queryByText(/not reported/)).toBeNull()
    loading.unmount()
    const { rerender } = render(<SettlementCoverage coverage={null} />)
    expect(screen.getByText(/not reported/i)).toBeInTheDocument()
    rerender(<SettlementCoverage coverage={{ totals: { ...COVERAGE.totals, noSource: 0 }, rows: [COVERAGE.rows[2]] }} />)
    expect(screen.getByText(/Every tipped match is listed by a result source/)).toBeInTheDocument()
  })
  it('labels a match with no result source', () => {
    render(<ResultBadge status="no_source" />)
    expect(screen.getByText('No result source')).toBeInTheDocument()
  })
})

describe('the Sources page while the statistics load', () => {
  // Live 2026-12-15: a slow /api/stats read as "Settlement coverage was not reported by this server".
  it('says the coverage is loading until the statistics have an origin', async () => {
    const { default: Sources } = await import('../../src/pages/Sources.jsx')
    const { SlateContext } = await import('../../src/components/predictions.jsx')
    const { slate, match } = await import('../fixtures.mjs')
    const s = slate('2026-12-15', [{ key: 'football', name: 'Football', matches: [match({ id: 'a' })] }])
    const page = (origins, stats = null) => (
      <SlateContext.Provider value={slateCtx({ sources: s.sources })}>
        <Sources slate={s} matches={[]} origin="live" stats={stats} origins={origins} />
      </SlateContext.Provider>
    )
    const { rerender } = render(page({}))
    expect(screen.getByText('Loading settlement coverage…')).toBeInTheDocument()
    rerender(page({ dates: 'live', stats: 'unavailable' }))
    expect(screen.getByText(/not reported by this server/)).toBeInTheDocument()
    rerender(page({ dates: 'live', stats: 'live' }, { coverage: COVERAGE }))
    expect(screen.queryByText(/Loading settlement coverage/)).toBeNull()
  })
})
