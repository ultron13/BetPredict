// The System health page (live 2026-12-14): it graded the slate against a 26 h "daily cycle"
// though fetches run hourly, and did not show settlement or the backup that /api/health reports.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import Health, { fmtMinutes, sloCheck } from '../../src/pages/Health.jsx'

const slate = { generatedAt: '2026-12-14T00:06:00.000Z' }
const base = { slate, slateOrigin: 'live', origins: { stats: 'live' }, retainedDates: ['2026-12-14'], stats: { updatedAt: '2026-12-14T00:44:00.000Z' }, onRefresh: () => {} }
const row = (label) => screen.getByText(label).closest('li')

describe('Health page', () => {
  it('formats minutes', () => {
    expect([fmtMinutes(18), fmtMinutes(185), fmtMinutes(1122)]).toEqual(['18 min', '3 h 5 min', '18 h'])
  })

  it('grades freshness, settlement and backup by the server\'s objectives', () => {
    const health = {
      reachable: true, httpStatus: 200, redis: true, checkedAt: '2026-12-14T03:10:00.000Z',
      slo: { objectives: {
        slate: { status: 'breach', minutes: 304, target: 'built within 90 min' },
        settlement: { status: 'ok', minutes: 18, target: 'a successful settle run within 90 min' },
        backup: { status: 'unknown', note: 'no successful backup on record yet' },
      } },
    }
    render(<Health {...base} health={health} />)
    expect(row('Data freshness')).toHaveClass('check--bad') // 5 h old: the 26 h rule called this fine
    expect(row('Data freshness')).toHaveTextContent(/Slate built 14 Dec, \d\d:06, 5 h 4 min ago; target: built within 90 min \(missed\)/)
    expect(row('Settlement')).toHaveClass('check--ok')
    expect(row('Settlement')).toHaveTextContent('Last successful settle run 18 min ago; target: a successful settle run within 90 min')
    expect(row('Backup')).toHaveClass('check--unknown')
    expect(row('Backup')).toHaveTextContent('No successful backup on record yet')
  })

  it('without the API, falls back to the daily-cycle rule and shows no pipeline rows', () => {
    render(<Health {...base} health={{ reachable: false, checkedAt: '2026-12-14T03:10:00.000Z' }} slateOrigin="static" />)
    expect(row('Data freshness')).toHaveClass('check--ok')
    expect(screen.queryByText('Settlement')).toBeNull()
    expect(screen.queryByText('Backup')).toBeNull()
    expect(sloCheck(undefined, 'x')).toBeNull()
  })

  it('holds the settle and backup rows while the first check runs, so the list does not jump', () => {
    render(<Health {...base} health={null} origins={{}} stats={null} retainedDates={[]} />)
    for (const label of ['Settlement', 'Backup']) {
      expect(row(label)).toHaveClass('check--unknown')
      expect(row(label)).toHaveTextContent('Checking…')
    }
    expect(screen.getAllByRole('listitem')).toHaveLength(8)
  })
})

describe('the Health page before its first check returns', () => {
  // Live 2026-12-15: a slow first check showed "Not reachable — the app is using static snapshots",
  // "Unavailable — settlement snapshots not found" and "No history index available".
  it('says each row is checking, not failed', () => {
    render(<Health {...base} health={null} stats={null} origins={{}} retainedDates={[]} />)
    expect(row('API server')).toHaveClass('check--unknown')
    expect(row('API server')).toHaveTextContent('Checking…')
    expect(row('Redis store')).toHaveTextContent('Checking…')
    expect(row('Statistics')).toHaveTextContent('Loading…')
    expect(row('Retained history')).toHaveTextContent('Loading…')
    expect(screen.queryByText(/Not reachable|not found|No history index/)).toBeNull()
  })
  it('says the API is unreachable once the check has answered so', () => {
    render(<Health {...base} health={{ reachable: false, checkedAt: '2026-12-15T03:00:00.000Z' }} stats={null} origins={{ dates: 'unavailable', stats: 'unavailable' }} retainedDates={[]} />)
    expect(row('API server')).toHaveTextContent('Not reachable')
    expect(row('Retained history')).toHaveTextContent('No history index available')
  })
})

describe('an API that answers with an error', () => {
  // Live 2026-12-15: "Responding (HTTP 503)" was marked fine beside "Unknown — API not reachable".
  it('is a warning, and Redis is "not reported" rather than "API not reachable"', () => {
    render(<Health {...base} health={{ reachable: true, httpStatus: 503, error: 'down', checkedAt: '2026-12-15T03:00:00.000Z' }} />)
    expect(row('API server')).toHaveClass('check--warn')
    expect(row('API server')).toHaveTextContent('Responding with an error (HTTP 503)')
    expect(row('Redis store')).toHaveTextContent('Not reported by the API')
  })
  it('names the status the API reports, and stays fine on a 200', () => {
    const { unmount } = render(<Health {...base} health={{ reachable: true, httpStatus: 503, status: 'degraded', redis: false, checkedAt: '2026-12-15T03:00:00.000Z' }} />)
    expect(row('API server')).toHaveTextContent('Responding with an error (HTTP 503, degraded)')
    expect(row('Redis store')).toHaveTextContent('API reports Redis is down')
    unmount()
    render(<Health {...base} health={{ reachable: true, httpStatus: 200, status: 'ok', redis: true, checkedAt: '2026-12-15T03:00:00.000Z' }} />)
    expect(row('API server')).toHaveClass('check--ok')
  })
})
