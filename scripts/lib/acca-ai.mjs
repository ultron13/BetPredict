// AI-written summaries for the day's accumulators. The model only describes the
// legs it is given; it never chooses, adds or removes a selection.
import { chat } from './openrouter.mjs'
import { oneIn, probFromLabel, ACCA_SIZES } from '../../shared/accumulators.mjs'

const PROMPT = `You write a short, neutral summary of a sports accumulator for BetPredict.
Use only the legs listed. In 2-3 sentences: say how many legs are backed by both an expert source and the BetPredict Model, name the market mix, and name the one or two weakest legs (lowest estimated probability).
State the estimated chance exactly as given. Never present anything as certain or free of risk. No staking advice, no instructions to bet. Plain text, no lists, no headings.`

export function accaPrompt(acca, sources = {}) {
  const name = (s) => sources[s]?.name || (s === 'model' ? 'BetPredict Model' : s)
  const legs = acca.legs.map((l, i) => `${i + 1}. ${l.home} v ${l.away} (${l.sport}): ${l.market} - ${l.pick}; ${Number.isFinite(l.prob) ? `${Math.round(l.prob * 100)}% ${probFromLabel(l.probFrom)} estimate` : 'no probability estimate'}; backed by ${l.backers.map(name).join(' and ')}`)
  return `${acca.size}-selection accumulator${acca.ticket ? `, ticket ${acca.ticket}` : ''}. ${acca.combinedProb != null ? `Estimated chance that every leg wins: ${oneIn(acca.combinedProb)} (legs assumed independent).` : 'Estimated chance that every leg wins: not available (some legs have no estimate).'}\nLegs:\n${legs.join('\n')}`
}

/** Default number of tickets summarised per day: ticket 1 of each size (11 since 2-, 4- and 5-leg tickets were added). */
export const ACCA_AI_MAX = ACCA_SIZES.length

/**
 * Add `ai: { summary, model }` to built accumulators, in place, one request at a time
 * (free-tier rate limits). At most `max` tickets are summarised, ticket 1 of each size
 * first; the rest get `ai: null` and `aiSkipped: true`. Returns a report for
 * slate.accumulatorsMeta.
 */
// Free reasoning models spend part of max_tokens thinking: a reply can come back empty or
// cut mid-sentence ("… some legs have no"). One retry with more room; a reply still cut off
// is trimmed to its last complete sentence, never shown half-finished.
const TOKENS = [1500, 4000]

/** The text up to and including its last full stop, question or exclamation mark; null if none. */
export function lastFullSentence(text) {
  const m = String(text).match(/^[\s\S]*[.!?](?=\s|$)/)
  return m ? m[0].trim() : null
}

async function summariseOne(chatImpl, { apiKey, model, messages }) {
  let last = null
  for (const maxTokens of TOKENS) {
    try {
      const out = await chatImpl({ apiKey, model, maxTokens, timeoutMs: 60_000, messages })
      if (!out.truncated) return out
      last = out
    } catch (e) {
      if (e.code !== 'empty') throw e
      last = last ?? null
    }
  }
  const trimmed = last && lastFullSentence(last.text)
  if (!trimmed) { throw Object.assign(new Error('empty'), { code: 'empty' }) }
  return { ...last, text: trimmed }
}

// `deadline` (V-5, Vercel): a summary is only started before this time (ms since the epoch),
// so a run fits the function time limit. Tickets not reached are left `aiPending` (no summary,
// no error) for the next run, which passes onlyMissing; nothing is invented meanwhile.
export async function summariseAccumulators(accas, { apiKey = undefined, model = undefined, sources = undefined, chatImpl = chat, log = (..._args) => {}, max = ACCA_AI_MAX, onlyMissing = false, deadline = Infinity, now = Date.now } = {}) {
  const all = accas.filter((a) => a.status === 'built')
  const ordered = [...all].sort((a, b) => (a.ticket ?? 1) - (b.ticket ?? 1) || a.size - b.size)
  const limit = Number.isInteger(max) && max >= 0 ? max : ACCA_AI_MAX
  const built = ordered.slice(0, limit)
  for (const a of ordered.slice(limit)) Object.assign(a, { ai: null, aiSkipped: true })
  if (!apiKey) return { status: 'skipped', count: 0, note: 'OPENROUTER_API_KEY not set' }
  // onlyMissing (a later run on posted tickets): keep the summaries already written.
  let ok = onlyMissing ? built.filter((a) => a.ai?.summary).length : 0
  const errors = []
  let pending = 0
  for (const a of built) {
    if (onlyMissing && a.ai?.summary) continue
    if (now() >= deadline) {
      Object.assign(a, { ai: null, aiPending: true })
      pending++
      continue
    }
    delete a.aiPending
    try {
      const out = await summariseOne(chatImpl, { apiKey, model, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: accaPrompt(a, sources) }] })
      a.ai = { summary: out.text, model: out.model }
      ok++
    } catch (e) {
      a.ai = null
      errors.push(`${a.size}: ${e.code || e.message}`)
    }
  }
  log(`[fetch] AI summaries${onlyMissing ? ' (filling in missing)' : ''}: ${ok}/${built.length}${pending ? `, ${pending} left for the next run` : ''}${errors.length ? ` (failed ${errors.join(', ')})` : ''}`)
  // 'pending': work remains that a later run will do; it outranks partial/error so it is resumed.
  const status = pending ? 'pending' : ok === built.length ? 'ok' : ok > 0 ? 'partial' : 'error'
  return { status, count: ok, model, ...(pending ? { pending } : {}), ...(errors.length ? { error: errors.join('; ') } : {}) }
}
