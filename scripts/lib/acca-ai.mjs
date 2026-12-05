// AI-written summaries for the day's accumulators. The model only describes the
// legs it is given; it never chooses, adds or removes a selection.
import { chat } from './openrouter.mjs'
import { oneIn, probFromLabel } from '../../shared/accumulators.mjs'

const PROMPT = `You write a short, neutral summary of a sports accumulator for BetPredict.
Use only the legs listed. In 2-3 sentences: say how many legs are backed by both an expert source and the BetPredict Model, name the market mix, and name the one or two weakest legs (lowest estimated probability).
State the estimated chance exactly as given. Never present anything as certain or free of risk. No staking advice, no instructions to bet. Plain text, no lists, no headings.`

export function accaPrompt(acca, sources = {}) {
  const name = (s) => sources[s]?.name || (s === 'model' ? 'BetPredict Model' : s)
  const legs = acca.legs.map((l, i) => `${i + 1}. ${l.home} v ${l.away} (${l.sport}): ${l.market} - ${l.pick}; ${Number.isFinite(l.prob) ? `${Math.round(l.prob * 100)}% ${probFromLabel(l.probFrom)} estimate` : 'no probability estimate'}; backed by ${l.backers.map(name).join(' and ')}`)
  return `${acca.size}-selection accumulator${acca.ticket ? `, ticket ${acca.ticket}` : ''}. ${acca.combinedProb != null ? `Estimated chance that every leg wins: ${oneIn(acca.combinedProb)} (legs assumed independent).` : 'Estimated chance that every leg wins: not available (some legs have no estimate).'}\nLegs:\n${legs.join('\n')}`
}

/** Default number of tickets summarised per day (ticket 1 of each of the 8 sizes). */
export const ACCA_AI_MAX = 8

/**
 * Add `ai: { summary, model }` to built accumulators, in place, one request at a time
 * (free-tier rate limits). At most `max` tickets are summarised, ticket 1 of each size
 * first; the rest get `ai: null` and `aiSkipped: true`. Returns a report for
 * slate.accumulatorsMeta.
 */
export async function summariseAccumulators(accas, { apiKey, model, sources, chatImpl = chat, log = () => {}, max = ACCA_AI_MAX } = {}) {
  const all = accas.filter((a) => a.status === 'built')
  const ordered = [...all].sort((a, b) => (a.ticket ?? 1) - (b.ticket ?? 1) || a.size - b.size)
  const limit = Number.isInteger(max) && max >= 0 ? max : ACCA_AI_MAX
  const built = ordered.slice(0, limit)
  for (const a of ordered.slice(limit)) Object.assign(a, { ai: null, aiSkipped: true })
  if (!apiKey) return { status: 'skipped', count: 0, note: 'OPENROUTER_API_KEY not set' }
  let ok = 0
  const errors = []
  for (const a of built) {
    try {
      const out = await chatImpl({ apiKey, model, maxTokens: 1500, timeoutMs: 60_000, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: accaPrompt(a, sources) }] })
      a.ai = { summary: out.text, model: out.model }
      ok++
    } catch (e) {
      a.ai = null
      errors.push(`${a.size}: ${e.code || e.message}`)
    }
  }
  log(`[fetch] AI summaries: ${ok}/${built.length}${errors.length ? ` (failed ${errors.join(', ')})` : ''}`)
  const status = ok === built.length ? 'ok' : ok > 0 ? 'partial' : 'error'
  return { status, count: ok, model, ...(errors.length ? { error: errors.join('; ') } : {}) }
}
