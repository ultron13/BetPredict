// The System health page (live 2026-12-14): it graded the slate against a 26 h "daily cycle"
// though fetches run hourly, and did not show settlement or the backup that /api/health reports.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import Health, { ServiceChecks, visitorStatus, fmtMinutes, sloCheck } from '../../src/pages/Health.jsx'

import { AuthContext } from '../../src/hooks/useAuth.js'
import { partial } from '../fixtures.mjs'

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
    render(<ServiceChecks {...base} health={health} />)
    expect(row('Data freshness')).toHaveClass('check--bad') // 5 h old: the 26 h rule called this fine
    expect(row('Data freshness')).toHaveTextContent(/Slate built 14 Dec, \d\d:06, 5 h 4 min ago; target: built within 90 min \(missed\)/)
    expect(row('Settlement')).toHaveClass('check--ok')
    expect(row('Settlement')).toHaveTextContent('Last successful settle run 18 min ago; target: a successful settle run within 90 min')
    expect(row('Backup')).toHaveClass('check--unknown')
    expect(row('Backup')).toHaveTextContent('No successful backup on record yet')
  })

  it('without the API, falls back to the daily-cycle rule and shows no pipeline rows', () => {
    render(<ServiceChecks {...base} health={{ reachable: false, checkedAt: '2026-12-14T03:10:00.000Z' }} slateOrigin="static" />)
    expect(row('Data freshness')).toHaveClass('check--ok')
    expect(screen.queryByText('Settlement')).toBeNull()
    expect(screen.queryByText('Backup')).toBeNull()
    expect(sloCheck(undefined, 'x')).toBeNull()
  })

  it('holds the settle and backup rows while the first check runs, so the list does not jump', () => {
    render(<ServiceChecks {...base} health={null} origins={{}} stats={null} retainedDates={[]} />)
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
    render(<ServiceChecks {...base} health={null} stats={null} origins={{}} retainedDates={[]} />)
    expect(row('API server')).toHaveClass('check--unknown')
    expect(row('API server')).toHaveTextContent('Checking…')
    expect(row('Redis store')).toHaveTextContent('Checking…')
    expect(row('Statistics')).toHaveTextContent('Loading…')
    expect(row('Retained history')).toHaveTextContent('Loading…')
    expect(screen.queryByText(/Not reachable|not found|No history index/)).toBeNull()
  })
  it('says the API is unreachable once the check has answered so', () => {
    render(<ServiceChecks {...base} health={{ reachable: false, checkedAt: '2026-12-15T03:00:00.000Z' }} stats={null} origins={{ dates: 'unavailable', stats: 'unavailable' }} retainedDates={[]} />)
    expect(row('API server')).toHaveTextContent('Not reachable')
    expect(row('Redis store')).toHaveTextContent('Unknown — API not reachable')
    expect(row('Statistics')).toHaveTextContent('settlement snapshots not found')
    expect(row('Retained history')).toHaveTextContent('No history index available')
  })
})

describe('an API that answers with an error', () => {
  // Live 2026-12-15: "Responding (HTTP 503)" was marked fine beside "Unknown — API not reachable".
  it('is a warning, and Redis is "not reported" rather than "API not reachable"', () => {
    render(<ServiceChecks {...base} health={{ reachable: true, httpStatus: 503, checkedAt: '2026-12-15T03:00:00.000Z' }} />)
    expect(row('API server')).toHaveClass('check--warn')
    expect(row('API server')).toHaveTextContent('Responding with an error (HTTP 503)')
    expect(row('Redis store')).toHaveTextContent('Not reported by the API')
  })
  it('names the status the API reports, and stays fine on a 200', () => {
    const { unmount } = render(<ServiceChecks {...base} health={{ reachable: true, httpStatus: 503, status: 'degraded', redis: false, checkedAt: '2026-12-15T03:00:00.000Z' }} />)
    expect(row('API server')).toHaveTextContent('Responding with an error (HTTP 503, degraded)')
    expect(row('Redis store')).toHaveTextContent('API reports Redis is down')
    unmount()
    render(<ServiceChecks {...base} health={{ reachable: true, httpStatus: 200, status: 'ok', redis: true, checkedAt: '2026-12-15T03:00:00.000Z' }} />)
    expect(row('API server')).toHaveClass('check--ok')
  })
})

describe('H-1: the status page for visitors', () => {
  const at = '2026-12-14T03:10:00.000Z'
  const objectives = {
    slate: { status: 'ok', minutes: 8, target: 'built within 90 min' },
    settlement: { status: 'ok', minutes: 18, target: 'a successful settle run within 90 min' },
    backup: { status: 'off', note: 'no scheduled backup on this deployment (BACKUP_AND_RECOVERY.md)' },
  }
  const health = { reachable: true, httpStatus: 200, status: 'ok', redis: true, checkedAt: at, slo: { objectives } }
  const show = (/** @type {'admin' | 'user' | null} */ role) => render(
    <AuthContext.Provider value={partial({ user: role && { role } })}><Health {...base} health={health} /></AuthContext.Provider>,
  )

  it('is three plain checks, with nothing about Redis, backups or HTTP', () => {
    show('user')
    expect(screen.getByRole('status')).toHaveTextContent('Everything is working.')
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['BetPredict serviceWorking', 'PredictionsUpdated 8 min ago', 'ResultsChecked 18 min ago'])
    expect(document.body).not.toHaveTextContent(/redis|backup|HTTP|slate/i)
  })
  it('adds the technical checks for administrators only', () => {
    const { unmount } = show(null)
    expect(screen.queryByText('Service checks')).toBeNull()
    unmount()
    show('admin')
    expect(screen.getByText('Service checks')).toBeInTheDocument()
    expect(row('Backup')).toHaveTextContent('No scheduled backup')
  })
  it('does not claim everything works while a check has no answer', () => {
    render(<Health {...base} health={{ ...health, slo: { objectives: { slate: { status: 'ok', minutes: 0 }, settlement: { status: 'unknown', note: 'no successful settle run in the recent job records' } } } }} />)
    expect(screen.getByRole('status')).toHaveTextContent('BetPredict is working. One check has no answer yet.')
    expect(screen.getByText('Updated just now')).toBeInTheDocument()
    expect(row('Results')).toHaveTextContent('Not known right now')
  })
  it('says when no match is listed, however fresh the update (live 2026-12-25)', () => {
    const empty = visitorStatus({ health: { ...health, slo: { objectives: { ...objectives, matches: { status: 'breach', count: 0 } } } }, slate, slateOrigin: 'live' })
    expect(empty.state).toBe('warn')
    expect(empty.checks[1]).toMatchObject({ state: 'warn', detail: 'No matches are listed right now' })
  })
  it('says what is late, and what a late settlement means', () => {
    const late = visitorStatus({ health: { ...health, slo: { objectives: { ...objectives, settlement: { status: 'breach', minutes: 300 } } } }, slate, slateOrigin: 'live' })
    expect(late.state).toBe('warn')
    expect(late.checks[2]).toMatchObject({ state: 'warn', detail: 'Checked 5 h ago, later than usual: finished matches may still show as pending' })
  })
  it('an outage, an error status and a store that is down are each a problem', () => {
    const down = visitorStatus({ health: { reachable: false, checkedAt: at }, slate, slateOrigin: 'static' })
    expect(down.state).toBe('bad')
    expect(down.checks.map((c) => c.detail)).toEqual(['Cannot be reached. You are seeing the last saved copy.', 'Updated 3 h 4 min ago', 'Not known right now'])
    for (const h of [{ httpStatus: 503 }, { httpStatus: 200, redis: false }]) expect(visitorStatus({ health: { reachable: true, checkedAt: at, ...h }, slate }).checks[0]).toMatchObject({ state: 'bad', detail: 'Not working properly.' })
    // A saved copy days old is late even with no objective to grade it.
    expect(visitorStatus({ health: { reachable: false, checkedAt: '2026-12-17T03:10:00.000Z' }, slate }).checks[1].state).toBe('warn')
  })
  it('keeps its three rows while the first check runs', () => {
    const { state, checks } = visitorStatus({ health: null, slate: null })
    expect([state, checks.length, checks.every((c) => c.detail === 'Checking…')]).toEqual(['unknown', 3, true])
  })
})
