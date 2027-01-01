import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { SlipContext, useSlipState, SAVED_KEY, MAX_SAVED } from '../../src/hooks/useSlip.js'
import { backupJson, parseBackup } from '../../src/lib/backup.js'
import { BackupControls } from '../../src/pages/Tracker.jsx'
import { partial } from '../fixtures.mjs'

const leg = { date: '2026-12-04', sport: 'football', matchId: 'a', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 2 }
/** @type {(id: string, extra?: object) => import('../../src/hooks/useSlip.js').Saved} */
const entry = (id, extra = {}) => partial({ id, name: `Bet ${id}`, legs: [leg], stake: 10, currency: 'R', savedAt: `2026-12-0${id.length}T08:00:00Z`, placedAt: '2026-12-04T09:00:00Z', ...extra })

let api
function Providers({ children }) {
  const value = useSlipState()
  useLayoutEffect(() => { api = value })
  return <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
}
const fileOf = (text) => new File([text], 'backup.json', { type: 'application/json' })

beforeEach(() => window.localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('parseBackup', () => {
  it('round-trips a backup, keeping placed bets', () => {
    const text = backupJson([entry('a'), entry('b', { placedAt: null })], new Date('2026-12-04T10:00:00Z'))
    expect(JSON.parse(text)).toMatchObject({ app: 'betpredict', version: 1, exportedAt: '2026-12-04T10:00:00.000Z' })
    const { entries, skipped } = parseBackup(`\ufeff${text}`)
    expect(skipped).toBe(0)
    expect(entries.map((e) => [e.id, e.placedAt])).toEqual([['a', '2026-12-04T09:00:00Z'], ['b', null]])
    expect(entries[0].legs[0]).toMatchObject({ home: 'Arsenal', odds: 2 })
  })
  it('drops malformed entries and rejects files that are not backups', () => {
    const { entries, skipped } = parseBackup(JSON.stringify({ app: 'betpredict', version: 1, saved: [entry('a'), { name: 'no id' }, null] }))
    expect(entries).toHaveLength(1)
    expect(skipped).toBe(2)
    expect(() => parseBackup('{oops')).toThrow('not a BetPredict backup')
    expect(() => parseBackup('{"saved": []}')).toThrow('not a BetPredict backup')
    expect(() => parseBackup('{"app": "betpredict", "version": 9, "saved": []}')).toThrow('version 9 is not supported')
    expect(() => parseBackup('x'.repeat(1_000_001))).toThrow('too large')
    expect(() => parseBackup(null)).toThrow('too large')
  })
})

describe('BackupControls', () => {
  it('backs up the saved list as JSON without a BOM', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([entry('a')]))
    URL.createObjectURL = vi.fn((/** @type {Blob | MediaSource} */ _b) => 'blob:b'); URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<Providers><BackupControls /></Providers>)
    await userEvent.click(screen.getByRole('button', { name: 'Back up' }))
    const blob = /** @type {Blob} */ (vi.mocked(URL.createObjectURL).mock.calls[0][0])
    expect(blob.type).toBe('application/json')
    const text = await blob.text()
    expect(text.charCodeAt(0)).toBe(123) // "{"
    expect(parseBackup(text).entries.map((e) => e.id)).toEqual(['a'])
    expect(screen.getByRole('status')).toHaveTextContent('Backed up 1 saved accumulator.')
  })

  it('disables backup when nothing is saved, and restores by merging (same id replaced)', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([entry('a', { name: 'Old A' }), entry('keep')]))
    render(<Providers><BackupControls /></Providers>)
    const input = screen.getByLabelText('Backup file to restore')
    const click = vi.spyOn(input, 'click')
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }))
    expect(click).toHaveBeenCalled()
    fireEvent.change(input, { target: { files: [fileOf(backupJson([entry('a', { name: 'New A' }), entry('bb'), partial({ bad: 1 })]))] } })
    expect(await screen.findByRole('status')).toHaveTextContent('Restored 2 saved accumulators; 1 unreadable entry skipped.')
    expect(api.saved.map((s) => s.name).sort()).toEqual(['Bet bb', 'Bet keep', 'New A'])
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(SAVED_KEY))).toHaveLength(3))
  })

  it('reports a bad file without changing anything, ignores an empty pick, and caps the list', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([entry('a')]))
    render(<Providers><BackupControls /></Providers>)
    const input = screen.getByLabelText('Backup file to restore')
    fireEvent.change(input, { target: { files: [] } })
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.change(input, { target: { files: [fileOf('not json')] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing restored: This is not a BetPredict backup file.')
    expect(api.saved).toHaveLength(1)
    const many = Array.from({ length: MAX_SAVED + 5 }, (_, i) => entry(`x${i}`))
    fireEvent.change(input, { target: { files: [fileOf(backupJson(many))] } })
    // The message says what did not survive: 5 entries past the first 200 unread, and with "a"
    // already here, 1 of the 201 removed (it said "Restored 200 saved accumulators.").
    expect(await screen.findByRole('status')).toHaveTextContent(
      "Restored 200 saved accumulators; the file's 5 entries after the first 200 were not read; this browser keeps 200, so the oldest was removed (unplaced ones first, open bets last).")
    expect(api.saved).toHaveLength(MAX_SAVED)
  })

  it('has no backup button enabled with an empty list', () => {
    render(<Providers><BackupControls /></Providers>)
    expect(screen.getByRole('button', { name: 'Back up' })).toBeDisabled()
  })
})
