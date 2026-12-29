import { describe, it, expect } from 'vitest'
import { storedText, shortfallText, noTicketText } from '../../src/lib/ticketText.js'

const RULE = '(gradable, and either estimated at 50% or better or picked by an expert)'

describe('wording for a date without a ticket', () => {
  it('a day ahead with nothing that qualifies yet (live Thu 17 Dec: "Only 0 matches had …")', () => {
    expect(shortfallText(0, '2026-12-17', '2026-12-15')).toBe(`No match has a selection that qualifies ${RULE} on this date yet.`)
    expect(shortfallText(undefined, '2026-12-17', '2026-12-15')).toBe(`No match has a selection that qualifies ${RULE} on this date yet.`)
    expect(noTicketText('2026-12-17', '2026-12-15')).toEqual({ title: 'No accumulator for this date yet', body: 'They are built from the predictions in by midnight before it; none qualify yet.' })
  })
  it('today and the days ahead in the present tense, with the count agreeing', () => {
    expect(shortfallText(1, '2026-12-15', '2026-12-15')).toBe(`Only 1 match has a selection that qualifies ${RULE} on this date so far.`)
    expect(shortfallText(8, '2026-12-16', '2026-12-15')).toBe(`Only 8 matches have a selection that qualifies ${RULE} on this date so far.`)
    expect(noTicketText('2026-12-15', '2026-12-15').body).toBe('Not enough selections qualified at midnight to build one.')
  })
  it('a past day in the past tense, as before', () => {
    expect(shortfallText(8, '2026-12-10', '2026-12-15')).toBe(`Only 8 matches had a selection that qualifies ${RULE} on this date.`)
    expect(shortfallText(0, '2026-12-10', '2026-12-15')).toBe(`No match had a selection that qualifies ${RULE} on this date.`)
    expect(noTicketText('2026-12-10', '2026-12-15')).toEqual({ title: 'No accumulator for this date', body: 'There were not enough qualifying selections, or this day is from before BetPredict made accumulators.' })
  })
  it('words stored before iteration 185 follow the page (they are shown for 31 days)', () => {
    expect(storedText('Strongest legs')).toBe('Strongest selections')
    expect(storedText('only 7 qualifying matches, too few for more different tickets')).toBe('only 7 qualifying matches, too few for more different accumulators')
    expect(storedText(undefined)).toBe('')
  })
})
