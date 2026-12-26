// One key for a competition however a source writes it, so following "Premier League" (iteration 145)
// also finds "ENGLAND - PREMIER LEAGUE". Sources differ in the country ("Italy Serie B", "ITALY -
// SERIE B"), the organiser ("UEFA Europa League", "INTERNATIONAL - EUROPA LEAGUE") and the group or
// round, which is left out: people follow Serie C, not its group B. A name that is not known to be
// the same stays apart: a missed join costs a second press, a wrong one shows another country's
// games. (The football model's own, stricter map is shared/models/fduk-names.mjs.)

// Names the sources write without their country (live slates, 18 to 26 December 2026), and whose they are.
/** @type {Record<string, string>} */
const BARE = {
  england: 'premier league|championship|league one|league two|national league',
  spain: 'laliga|laliga2', italy: 'serie a|serie b', germany: 'bundesliga|2 bundesliga', france: 'ligue 1|ligue 2',
  netherlands: 'eredivisie', portugal: 'liga portugal', hungary: 'nb i', japan: 'j league', thailand: 'thai league',
  'saudi arabia': 'saudi pro league', turkey: 'super lig',
}
/** @type {Record<string, string>} */
const ALIAS = { 'primeira liga': 'portugal liga portugal', 'portugal primeira liga': 'portugal liga portugal', 'europa conference league': 'conference league', 'vietnam v league 1': 'vietnam v league' }
for (const [country, names] of Object.entries(BARE)) for (const n of names.split('|')) ALIAS[n] = `${country} ${n}`

/** @type {Map<string, string>} the names of a visit's slates: a few hundred */
const seen = new Map()

/** @param {string | null | undefined} name @returns {string} '' for no name */
export function competitionKey(name) {
  const s = name ?? ''
  let key = seen.get(s)
  if (key === undefined) {
    key = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
      .replace(/^(international|uefa) /, '').replace(/^scottish /, 'scotland ').replace(/\bla liga\b ?/, 'laliga')
      .replace(/ (group|grp|zona|knockout|play ?offs?|league phase|main round)\b.*/, '')
    key = ALIAS[key] ?? key
    seen.set(s, key)
  }
  return key
}
