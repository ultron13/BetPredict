// Live 2026-12-13: kick-offs were stored in UTC and shown unlabelled, so a viewer in
// Johannesburg read Arsenal v Bournemouth (14:00 UTC, 16:00 there) as starting at 14:00.
import { describe, it, expect } from 'vitest'
import { fmtKickoff, localDateOf } from '../../src/lib/format.js'
import { enrichSlate, kickoffDay } from '../../src/lib/matches.js'
import { slate, match } from '../fixtures.mjs'
import { partial } from '../fixtures.mjs'

describe('kick-offs in the viewer\'s time zone', () => {
  it('formats the UTC instant in the given zone, and a bare time as stated', () => {
    const ars = { kickoff: '14:00', kickoffUtc: '2026-12-13T14:00:00.000Z' }
    expect(fmtKickoff(ars, 'Africa/Johannesburg')).toBe('16:00')
    expect(fmtKickoff(ars, 'UTC')).toBe('14:00')
    expect(fmtKickoff(ars, 'America/New_York')).toBe('09:00')
    expect(fmtKickoff({ kickoff: '18:00' }, 'Africa/Johannesburg')).toBe('18:00') // zone unknown
    expect(fmtKickoff({ kickoff: 'TBD' })).toBeNull()
    expect(fmtKickoff(null)).toBeNull()
    // Midnight is 00:00, never 24:00 (hour12: false gives h24 in some engines; h23 is explicit).
    expect(fmtKickoff({ kickoffUtc: '2026-12-13T22:00:00.000Z' }, 'Africa/Johannesburg')).toBe('00:00')
    expect(fmtKickoff({ kickoffUtc: '2026-12-13T00:05:00.000Z' }, 'UTC')).toBe('00:05')
  })
  it('dates a late game on the viewer\'s day', () => {
    expect(localDateOf('2026-12-13T23:00:00.000Z', 'Africa/Johannesburg')).toBe('2026-12-14')
    expect(localDateOf('2026-12-13T23:00:00.000Z', 'UTC')).toBe('2026-12-13')
    expect(localDateOf(undefined)).toBeNull()
    expect(kickoffDay({ kickoffUtc: '2026-12-13T23:00:00.000Z' }, '2026-12-13', 'Africa/Johannesburg')).toBe('14 Dec')
    expect(kickoffDay({ kickoffUtc: '2026-12-13T23:00:00.000Z' }, '2026-12-13', 'UTC')).toBeNull()
  })
  it('gives each enriched match its local time and orders by it', () => {
    const s = slate('2026-12-13', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'late', home: 'Late', away: 'B', kickoff: '19:00', kickoffUtc: '2026-12-13T19:00:00.000Z' }),
      match({ id: 'ars', home: 'Arsenal', away: 'Bournemouth', kickoff: '14:00', kickoffUtc: '2026-12-13T14:00:00.000Z' }),
      match({ id: 'tbd', home: 'Tbd', away: 'C', kickoff: 'TBD' }),
    ] }])
    const out = enrichSlate(s, { now: new Date('2026-12-13T08:00:00Z'), todayISO: '2026-12-13', timeZone: 'Africa/Johannesburg' })
    expect(out.map((m) => [m.id, m.time])).toEqual([['ars', '16:00'], ['late', '21:00'], ['tbd', null]])
  })
})

describe('ticket legs take their start from the match', async () => {
  const { legStart } = await import('../../src/pages/Accumulators.jsx')
  const day = (date, matches) => ({ slateDate: date, sports: [{ key: 'football', matches }] })
  // A leg saved before 13 Dec: a local clock and no instant (a field legStart no longer reads).
  const oldLeg = /** @type {object} */ ({ sport: 'football', matchId: 'ars', kickoff: '15:00' })
  it('uses the match on the leg\'s day, the leg\'s own instant, or nothing', () => {
    const today = day('2026-12-13', [{ id: 'ars', kickoffUtc: '2026-12-13T14:00:00.000Z' }])
    const tomorrow = day('2026-12-14', [{ id: 'ars', kickoffUtc: '2026-12-14T19:00:00.000Z' }])
    // A leg built at midnight with the old, hour-late UTC clock and no instant.
    expect(legStart(oldLeg, [today])).toBe('2026-12-13T14:00:00.000Z')
    expect(legStart({ sport: 'football', matchId: 'ars', date: '2026-12-14' }, [today, tomorrow])).toBe('2026-12-14T19:00:00.000Z')
    expect(legStart({ sport: 'basketball', matchId: 'ars', kickoffUtc: '2026-12-13T01:00:00.000Z' }, [today])).toBe('2026-12-13T01:00:00.000Z')
    expect(legStart({ sport: 'football', matchId: 'nope' }, [today, null])).toBeNull()
    expect(fmtKickoff({ kickoff: '15:00', kickoffUtc: legStart(oldLeg, [today]) }, 'Africa/Johannesburg')).toBe('16:00')
  })
})

describe('saved slip legs also take their start from the match', async () => {
  const { legStart } = await import('../../src/lib/matches.js')
  it('finds the match by an earlier id', () => {
    const today = { slateDate: '2026-12-13', sports: [{ key: 'football', matches: [{ id: 'psv-eindhoven-vs-telstar', formerIds: ['psv-vs-telstar'], kickoffUtc: '2026-12-13T11:15:00.000Z' }] }] }
    expect(legStart(/** @type {object} */ ({ sport: 'football', matchId: 'psv-vs-telstar', date: '2026-12-13', kickoff: '11:15' }), [today])).toBe('2026-12-13T11:15:00.000Z')
    expect(legStart({ sport: 'football', matchId: 'psv-vs-telstar', date: '2026-12-14' }, [today])).toBeNull() // another day's slate
  })
})

describe('match details name the time zone', async () => {
  const { kickoffDetail } = await import('../../src/lib/format.js')
  it('states the local time with its zone and UTC, or what the source gave', () => {
    const ars = { kickoff: '14:00', kickoffUtc: '2026-12-13T14:00:00.000Z' }
    expect(kickoffDetail(ars, 'Africa/Johannesburg')).toBe('Sun 13 Dec, 16:00 Africa/Johannesburg time (14:00 UTC)')
    expect(kickoffDetail(ars, 'UTC')).toBe('Sun 13 Dec, 14:00 UTC')
    expect(kickoffDetail({ kickoffUtc: '2026-12-13T22:30:00.000Z' }, 'America/New_York')).toBe('Sun 13 Dec, 17:30 America/New York time (22:30 UTC)')
    expect(kickoffDetail({ kickoff: '18:00' })).toBe('18:00, as listed by the source (time zone not stated)')
    expect(kickoffDetail({ kickoff: 'TBD' })).toBe('Time not listed yet')
    expect(kickoffDetail(ars)).toBe('Sun 13 Dec, 14:00 UTC') // the test run's zone is UTC
  })
})

describe('a postponed match', async () => {
  const { render, screen } = await import('@testing-library/react')
  const { ResultBadge } = await import('../../src/components/predictions.jsx')
  const { slateKpis, STATUS_OPTIONS, filterMatches, FILTER_DEFAULTS } = await import('../../src/lib/matches.js')
  it('reads as postponed, not awaiting a result; a result still wins', () => {
    const s = slate('2026-12-12', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'gut', home: 'FC Gutersloh', away: 'FC Koln II', kickoffUtc: '2026-12-12T15:00:00.000Z', postponed: { source: 'Statarea' } }),
      match({ id: 'wie', home: 'Wiedenbruck', away: 'Rhynern', kickoffUtc: '2026-12-12T15:00:00.000Z' }),
      match({ id: 'set', home: 'A', away: 'B', postponed: { source: 'Statarea' }, result: { status: 'won', score: '1-0' } }),
    ] }])
    const out = enrichSlate(s, { now: new Date('2026-12-13T09:00:00Z'), todayISO: '2026-12-13', timeZone: 'UTC' })
    const st = Object.fromEntries(out.map((m) => [m.id, m.status]))
    expect(st).toEqual({ gut: 'postponed', wie: 'awaiting', set: 'won' })
    const k = slateKpis(out)
    expect(k).toMatchObject({ postponed: 1, awaiting: 1, won: 1, pending: 1 })
    expect(STATUS_OPTIONS).toContainEqual(['postponed', 'Postponed'])
    expect(filterMatches(out, { ...FILTER_DEFAULTS, status: 'postponed' }).map((m) => m.id)).toEqual(['gut'])
    render(<ResultBadge status="postponed" />)
    expect(screen.getByText('Postponed')).toBeTruthy()
  })
})

describe('an abandoned match says abandoned in its details (live 2026-12-15: Chaves v FC Porto B)', async () => {
  const { render, screen } = await import('@testing-library/react')
  const { MatchRow } = await import('../../src/components/MatchRow.jsx')
  it('names the mark the source gave', () => {
    const [m] = enrichSlate(slate('2026-12-14', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'cha', home: 'Chaves', away: 'FC Porto B', kickoffUtc: '2026-12-14T23:15:00.000Z', postponed: { source: 'Statarea', abandoned: true } }),
    ] }]), { now: new Date('2026-12-15T09:00:00Z'), todayISO: '2026-12-15', timeZone: 'UTC' })
    render(<MatchRow match={m} defaultOpen />)
    expect(screen.getByText(/Statarea lists this match as abandoned\./)).toBeTruthy()
    expect(screen.getByText('Abandoned')).toBeTruthy() // the badge agrees with the note
    expect(screen.queryByText('Postponed')).toBeNull()
  })
})

describe('the Results page counts postponed matches apart', async () => {
  const { pendingNote } = await import('../../src/pages/Results.jsx')
  it('names them in the Pending note', () => {
    expect(pendingNote({ untipped: 0, postponed: 0 })).toBe('No final score yet')
    expect(pendingNote({ untipped: 3, postponed: 5 })).toBe('No final score yet; 3 more have no tip to grade. 5 postponed matches are not counted')
    expect(pendingNote({ untipped: 0, postponed: 1 })).toBe('No final score yet. 1 postponed match is not counted')
    // Nothing tipped: no "more", and one is "has" (live Thu 17 Dec: "4 more have no tip" beside Pending 0).
    expect(pendingNote({ pending: 4, untipped: 4, postponed: 0 })).toBe('Nothing tipped; 4 matches have no tip to grade')
    expect(pendingNote({ pending: 3, untipped: 1, postponed: 0 })).toBe('No final score yet; 1 more has no tip to grade')
  })
})

describe('the Overview\'s awaiting note counts tipped matches, like Pending (live 2026-12-13: 722 vs 189)', async () => {
  const { slateKpis } = await import('../../src/lib/matches.js')
  it('leaves out matches with no tip', () => {
    const s = slate('2026-12-13', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'a', kickoffUtc: '2026-12-13T10:00:00.000Z' }),
      match({ id: 'b', home: 'B', away: 'C', kickoffUtc: '2026-12-13T10:00:00.000Z', tips: [] }),
      match({ id: 'c', home: 'D', away: 'E', kickoffUtc: '2026-12-13T20:00:00.000Z' }),
    ] }])
    const k = slateKpis(enrichSlate(s, { now: new Date('2026-12-13T12:00:00Z'), todayISO: '2026-12-13', timeZone: 'UTC' }))
    expect(k).toMatchObject({ awaiting: 2, awaitingTipped: 1, upcoming: 1, untipped: 1 })
    expect(k.pending - k.untipped).toBe(2) // the Pending tile: 1 awaiting + 1 upcoming, both tipped
  })
})

describe('the Sports page counts today\'s settled games (live 2026-12-13: football 24 settled, shown as —)', async () => {
  const { render, screen, within } = await import('@testing-library/react')
  const { default: Sports } = await import('../../src/pages/Sports.jsx')
  const { visibleMatches } = await import('../../src/lib/matches.js')
  it('reads them from the whole slate, though the listed matches leave them out', () => {
    const now = new Date('2026-12-13T12:00:00Z')
    const s = slate('2026-12-13', [
      { key: 'football', name: 'Football', matches: [
        match({ id: 'a', kickoffUtc: '2026-12-13T10:00:00.000Z', result: { status: 'won', score: '2-0' } }),
        match({ id: 'b', home: 'B', away: 'C', kickoffUtc: '2026-12-13T10:00:00.000Z', result: { status: 'lost', score: '0-1' } }),
        match({ id: 'c', home: 'D', away: 'E', kickoffUtc: '2026-12-13T20:00:00.000Z' }),
      ] },
      { key: 'basketball', name: 'Basketball', matches: [
        match({ id: 'n', sport: 'basketball', home: 'F', away: 'G', kickoffUtc: '2026-12-13T09:00:00.000Z', result: { status: 'void', score: '' } }),
      ] },
    ])
    const all = enrichSlate(s, { now, todayISO: '2026-12-13', timeZone: 'UTC' })
    const listed = visibleMatches(all, { slateDate: '2026-12-13', today: '2026-12-13', path: '/sports' })
    expect(listed).toHaveLength(1)
    render(<Sports matches={listed} allMatches={all} stats={null} go={() => {}} />)
    const row = (name) => within(screen.getByRole('rowheader', { name: new RegExp(name) }).closest('tr')).getAllByRole('cell').map((c) => c.textContent)
    expect(row('Football')[1]).toBe('1') // listed matches, as the View link shows
    expect(row('Football')[5]).toBe('1–1')
    expect(row('Basketball')[5]).toBe('0–0 (1 void)') // every game finished: the sport stays in the table
  })
})

describe('a ticket\'s pending AI summary says why (live 2026-12-13: "Check back shortly" for five hours)', async () => {
  const { aiPendingText } = await import('../../src/pages/Accumulators.jsx')
  const meta = { status: 'pending', note: 'free daily allowance used up', retriedAt: '2026-12-13T19:57:09.683Z' }
  it('names the used-up allowance and when it resets, in the viewer\'s clock', () => {
    // A slate day in UTC still lasts when the allowance resets, so the summary is still written.
    expect(aiPendingText(meta, 'Africa/Johannesburg', { slateDate: '2026-12-14', zone: 'UTC' }))
      .toBe("The AI summary is waiting: today's free AI allowance is used up. It resets at 02:00 (midnight UTC), and the summary is written on the next run after that.")
  })
  it('says no summary will come when the slate day ends before the reset (live: 13 Dec ends 22:00 UTC)', () => {
    expect(aiPendingText(meta, 'Africa/Johannesburg', { slateDate: '2026-12-13', zone: 'Africa/Johannesburg' }))
      .toBe("No AI summary for this accumulator: the free AI allowance ran out today and resets at 02:00 (midnight UTC), after this day's accumulators stop being summarised.")
  })
  it('keeps the short note while a run is still writing', () => {
    expect(aiPendingText({ status: 'pending' })).toBe('The AI summary is still being written. Check back shortly.')
    expect(aiPendingText(undefined)).toBe('The AI summary is still being written. Check back shortly.')
  })
})

describe('a start as the viewer reads it, with its day when that differs from the slate\'s', async () => {
  const { kickoffLabel, legDate } = await import('../../src/lib/matches.js')
  const { render, screen } = await import('@testing-library/react')
  const { FixtureCards } = await import('../../src/components/AssistantPanel.jsx')
  const juv = { kickoff: '19:45', kickoffUtc: '2026-12-14T19:45:00.000Z' }
  it('converts the instant and names the next day where it is one', () => {
    expect(kickoffLabel(juv, '2026-12-14', 'Africa/Johannesburg')).toBe('21:45')
    expect(kickoffLabel(juv, '2026-12-14', 'Asia/Tokyo')).toBe('15 Dec 04:45')
    expect(kickoffLabel(juv, '2026-12-14', 'Pacific/Honolulu')).toBe('09:45')
    expect(kickoffLabel({ kickoff: '18:00' }, '2026-12-14', 'Asia/Tokyo')).toBe('18:00') // zone unknown
    expect(kickoffLabel({ kickoff: 'TBD' }, '2026-12-14')).toBeNull()
  })
  it('dates a leg from its start, else from the day it was built for', () => {
    expect(legDate({ date: '2026-12-14' }, juv.kickoffUtc, 'Asia/Tokyo')).toBe('2026-12-15')
    expect(legDate({ date: '2026-12-14' }, juv.kickoffUtc, 'Africa/Johannesburg')).toBe('2026-12-14')
    expect(legDate({ date: '2026-12-14' }, null)).toBe('2026-12-14')
    expect(legDate({}, null)).toBeNull()
  })
  it('gives the assistant\'s fixture cards the day too', () => {
    render(<FixtureCards matches={[partial({ id: 'j', sportKey: 'football', home: 'Juventus', away: 'Monza', league: 'Serie A', time: '04:45', kickoffDay: '15 Dec' })]} />)
    expect(screen.getByText(/Serie A · 15 Dec 04:45 · No prediction/)).toBeInTheDocument()
  })
})
