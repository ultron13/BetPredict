// Which rating method each sport may use (backlog A11). Only sports with a sourced method get
// one; the rest stay `unavailable` with the reason (ALG-ELO-04). A method still yields no
// probability until it has been run over enough results (`needs`) and validated (A8).
import { WORLD_FOOTBALL, NBA, NHL } from './elo.mjs'
import { PI_DEFAULTS } from './pi.mjs'

const NEEDS = 'a season of results to build the ratings from, then a walk-forward check against the market (A6–A8)'

/** @type {Record<string, { method: string, constants: object, needs: string }>} */
export const RATING_METHODS = {
  football: { method: 'World Football Elo + pi-ratings', constants: { ...WORLD_FOOTBALL, pi: PI_DEFAULTS }, needs: `${NEEDS}, and a fitted draw model (Elo has no draws)` },
  basketball: { method: '538 NBA Elo', constants: NBA, needs: `${NEEDS}; a points-spread price also needs a measured margin σ` },
  'ice-hockey': { method: 'NHL Elo (Paine)', constants: NHL, needs: NEEDS },
  tennis: { method: 'Glicko-2', constants: { tau: 0.5, source: 'http://www.glicko.net/glicko/glicko2.pdf' }, needs: `${NEEDS}; the 538 tennis K is unverified, so Glicko-2 is used` },
}

/** The method for a sport, or { status: 'unavailable', reason } when none is verified. */
/** @param {string} sportKey */
export function ratingMethod(sportKey) {
  const m = RATING_METHODS[sportKey]
  if (!m) return { status: 'unavailable', reason: `No verified rating method for ${sportKey}: the research found no primary source for its constants.` }
  return { status: 'not-fitted', ...m, reason: `${m.method} is implemented but not fitted: it needs ${m.needs}.` }
}
