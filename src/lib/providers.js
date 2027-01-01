// The provider registry, for the pages that describe sources (Data sources, a source's record). Apart from
// catalog.js (iteration 206), which the main script carries.

/**
 * Provider registry. `reportKey` is the id under slate.ingest.providers;
 * `tipSources` are the tip `source` ids the provider contributes.
 */
export const PROVIDERS = [
  {
    id: 'bettingexpert', name: 'bettingexpert', url: 'https://www.bettingexpert.com', kind: 'fixtures',
    method: 'Scraped (HTML)', sports: 'All nine sports', supplies: 'Fixtures, kick-off times, match links',
    reportKey: 'bettingexpert', tipSources: [],
  },
  {
    id: 'bet', name: 'bettingexpert tipsters', url: 'https://www.bettingexpert.com', kind: 'expert',
    method: 'Scraped (HTML)', sports: 'All nine sports',
    supplies: 'Community tipsters\' picks in every market (result, totals, BTTS, Asian and European handicap, draw no bet, double chance and more) with their quoted prices',
    reportKey: 'bet', tipSources: ['bet'],
  },
  {
    id: 'sm', name: 'SportsMole', url: 'https://www.sportsmole.co.uk', kind: 'expert',
    method: 'Scraped (HTML)', sports: 'Football', supplies: 'Scoreline verdicts → result, score, goals, BTTS',
    reportKey: 'sm', tipSources: ['sm'],
  },
  {
    id: 'sk', name: 'Sportskeeda', url: 'https://www.sportskeeda.com', kind: 'expert',
    method: 'Scraped (HTML)', sports: 'Football, Basketball, Cricket', supplies: 'Scorelines, stated tips, quoted moneylines',
    reportKey: 'sk', tipSources: ['sk'],
  },
  {
    id: 'sa', name: 'Statarea', url: 'https://www.statarea.com', kind: 'expert',
    method: 'Scraped (HTML)', sports: 'Football', supplies: 'Published 1 / X / 2 tips (its percentages are kept only to check them)',
    reportKey: 'sa', tipSources: ['sa'],
  },
  {
    id: 'sv', name: 'SoccerVital', url: 'https://www.soccervital.com', kind: 'expert',
    method: 'Scraped (HTML)', sports: 'Football', supplies: '1 / X / 2 tips, Over/Under 2.5 tips and predicted scores (its odds are not used)',
    reportKey: 'sv', tipSources: ['sv'],
  },
  {
    id: 'oddsapi', name: 'The Odds API', url: 'https://the-odds-api.com', kind: 'market',
    method: 'REST API (key)', sports: 'Basketball, Cricket', supplies: 'Bookmaker consensus odds, final scores',
    reportKey: 'oddsapi', tipSources: ['oddsapi'],
  },
  {
    id: 'footballdata', name: 'football-data.org', url: 'https://www.football-data.org', kind: 'stats',
    method: 'REST API (key)', sports: 'Football (12 competitions on the free plan)', supplies: 'League tables, this season\'s results → form and head-to-head',
    reportKey: 'footballdata', tipSources: [],
  },
  {
    id: 'curated', name: 'FootballWhispers · DailySports · JohnnyBet', url: 'https://footballwhispers.com', kind: 'expert',
    method: 'Curated (static)', sports: 'Football', supplies: 'Hand-collected expert tips for one date',
    reportKey: 'curated', tipSources: ['fw', 'ds', 'jb'],
  },
  {
    id: 'model', name: 'BetPredict Model', url: '', kind: 'model',
    // What the row says without model estimates; providerRows fills it in from the slate's own (S-1).
    method: '—', sports: 'Football', supplies: "BetPredict's own chances, worked out from past results",
    reportKey: 'model', tipSources: ['model'],
  },
]
