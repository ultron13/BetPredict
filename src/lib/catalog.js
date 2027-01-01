// Static, code-derived descriptions of sports (providers: providers.js). Status and counts are
// never stored here — they come from each slate's ingest report and its tips.
import {
  Goal, Basketball, TennisBall, IceHockey, Baseball, FootballHelmet, CircleDot, Hand, Volleyball,
} from 'lucide-react'

/** @type {Record<string, { name: string, Icon: import('lucide-react').LucideIcon, draws: boolean }>} */
export const SPORT_META = {
  football: { name: 'Football', Icon: Goal, draws: true },
  basketball: { name: 'Basketball', Icon: Basketball, draws: false },
  tennis: { name: 'Tennis', Icon: TennisBall, draws: false },
  'ice-hockey': { name: 'Ice Hockey', Icon: IceHockey, draws: true },
  baseball: { name: 'Baseball', Icon: Baseball, draws: false },
  'american-football': { name: 'American Football', Icon: FootballHelmet, draws: false },
  cricket: { name: 'Cricket', Icon: CircleDot, draws: false },
  handball: { name: 'Handball', Icon: Hand, draws: true },
  volleyball: { name: 'Volleyball', Icon: Volleyball, draws: false },
}
export const SPORT_ORDER = Object.keys(SPORT_META)
export const sportMeta = (/** @type {string} */ key) => SPORT_META[key] ?? { name: key, Icon: CircleDot, draws: false }

export const KIND_LABEL = {
  expert: 'Expert',
  market: 'Bookmaker market',
  model: 'BetPredict Model',
  fixtures: 'Fixtures',
  stats: 'Results and statistics',
}

/** Friendly label for an external match link based on its host. */
/** @param {string | null} [link] */
export function linkLabel(link) {
  const url = String(link ?? '') // a match may have no source link (null)
  if (url.includes('bettingexpert')) return 'bettingexpert'
  if (url.includes('sportsmole')) return 'SportsMole'
  if (url.includes('statarea')) return 'Statarea'
  if (url.includes('soccervital')) return 'SoccerVital'
  if (url.includes('sportskeeda')) return 'Sportskeeda'
  if (url.includes('the-odds-api')) return 'The Odds API'
  return 'Source'
}

export const ODDS_KIND_LABEL = {
  bookmaker: 'Bookmaker average',
  quoted: 'Quoted by source',
  'model-fair': 'Model fair price',
  estimate: 'Estimate: 1 ÷ estimated chance, not a bookmaker price',
}
