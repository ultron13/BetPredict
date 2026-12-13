// Live 2026-12-13: the assistant was told "kick-off 14:00 (time zone not stated)" for a
// 14:00 UTC start, and answered a Johannesburg user with 14:00 (16:00 there).
import { describe, it, expect } from 'vitest'
import { kickoffText } from '../../shared/dates.mjs'
import { describeMatch } from '../../server/assistant.mjs'

describe('kick-off text for the assistant', () => {
  it('states the UTC instant in the app zone, labelled, and a bare time as unstated', () => {
    const ars = { kickoff: '14:00', kickoffUtc: '2026-12-13T14:00:00.000Z' }
    expect(kickoffText(ars, 'Africa/Johannesburg')).toBe('16:00 Africa/Johannesburg time (14:00 UTC)')
    expect(kickoffText(ars, 'UTC')).toBe('14:00 UTC')
    expect(kickoffText({ kickoff: '18:00' }, 'Africa/Johannesburg')).toBe('18:00 (as listed by the source; time zone not stated)')
    expect(kickoffText({ kickoff: 'TBD' })).toBe('not listed')
    expect(kickoffText(null)).toBe('not listed')
  })
  it('puts the labelled time in the match line', () => {
    const line = describeMatch({ id: 'ars', sportName: 'Football', home: 'Arsenal', away: 'Bournemouth', kickoff: '14:00', kickoffUtc: '2026-12-13T14:00:00.000Z', tips: [] }, {})
    expect(line).toContain('kick-off 16:00 Africa/Johannesburg time (14:00 UTC)')
  })
})
