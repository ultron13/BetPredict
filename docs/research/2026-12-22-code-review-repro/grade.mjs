import { gradeTip, marketGroup } from '../../../shared/predictions.mjs'
import { extractTipLines } from '../../../scripts/lib/providers.mjs'
const H='Arsenal', A='Chelsea'
const cases = [
 [{market:'Total Corners',pick:'Over 9.5'},2,1],
 [{market:'Total cards',pick:'Under 3.5'},2,1],
 [{market:'Half Time Result',pick:'Draw'},2,1],
 [{market:'First Half Winner',pick:'Arsenal'},2,1],
 [{market:'1st half goals',pick:'Over 0.5'},0,1],
 [{market:'Arsenal total goals',pick:'Over 1.5'},2,1],
 [{market:'Second half - total goals',pick:'Under 1.5'},3,1],
 [{market:'BTTS and over 2.5',pick:'Yes'},1,1],
 [{market:'Result and both teams to score',pick:'Arsenal & Yes'},2,1],
 [{market:'Total Points',pick:'Over 210.5'},110,105],
 [{market:'Winning margin',pick:'Arsenal by 1'},2,1],
 [{market:'Top goalscorer team',pick:'Arsenal'},2,1],
 [{market:'Correct Score',pick:'Arsenal 2-1'},2,1],
 [{market:'Correct Score',pick:'1-2'},2,1],
 [{market:'Double Chance',pick:'Arsenal or Chelsea'},1,1],
 [{market:'European Handicap',pick:'Arsenal -1'},2,1],
 [{market:'Match Result', pick:'Arsenal to win or draw'},1,1],
 [{market:'Match Result', pick:'Draw or Arsenal'},2,1],
 [{market:'Over/Under', pick:'Over 2.5 corners'},1,1],
]
for (const [t,h,a] of cases) console.log(JSON.stringify(t), h+'-'+a, '=>', gradeTip(t,h,a,H,A), marketGroup(t,H,A))
const html = `<p>Tip 1: First half goals: Over 1.5</p><p>Tip 2: Arsenal goals - Over 1.5</p><p>Tip 3: Half time result: Draw</p><p>Tip 4: Total corners: Over 9.5</p><p>Tip 5: Chelsea to win or draw: Yes</p>`
console.log(extractTipLines(html))
