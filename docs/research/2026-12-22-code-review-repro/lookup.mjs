import { createResultsMap } from '../../../scripts/lib/results.mjs'
import { settleSlate } from '../../../scripts/lib/settlement.mjs'
const { map, list, put } = createResultsMap({ log: () => {} })
// Leg 1 played 2027-02-17: Chelsea 2-0 Arsenal
put('Chelsea', 'Arsenal', 2, 0, '2027-02-17', 'football-data.org')
// Leg 2 on today's slate 2027-02-24, not kicked off yet
const slate = { slateDate: '2027-02-24', sports: [{ key: 'football', matches: [{ id: 'x', home: 'Arsenal', away: 'Chelsea', kickoffUtc: '2027-02-24T20:00:00Z', tips: [{ source: 'sm', market: 'Match Result', pick: 'Arsenal to win' }] }] }] }
console.log(settleSlate(slate, map, '2027-02-24T10:00:00Z', list), slate.sports[0].matches[0].result)
