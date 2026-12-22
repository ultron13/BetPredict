import { gradeSlipLeg } from '../../../shared/slip.mjs'
import { isGradable } from '../../../shared/accumulators.mjs'
import { gradeTip } from '../../../shared/predictions.mjs'
const m = { home: 'Arsenal', away: 'Chelsea', result: { score: '2-1' } }
for (const leg of [{market:'Total Goals',pick:'Over 2.75'},{market:'Total Goals',pick:'Under 2.75'},{market:'European Handicap',pick:'Arsenal -1'},{market:'Total Corners',pick:'Over 9.5'}]) {
  console.log(leg, 'slip:', gradeSlipLeg(leg, m), 'ledger:', gradeTip(leg,2,1,'Arsenal','Chelsea'), 'gradable:', isGradable(leg,'Arsenal','Chelsea'))
}
