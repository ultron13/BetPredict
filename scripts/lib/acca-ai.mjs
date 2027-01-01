// AI-written summaries for the day's accumulators. The model only describes the
// legs it is given; it never chooses, adds or removes a selection.
import { chat } from './openrouter.mjs'
import { oneIn, probFromLabel, ACCA_SIZES } from '../../shared/accumulators.mjs'

const PROMPT = `You write a short, neutral summary of a sports accumulator for BetPredict.
Use only the selections listed. In 2-3 sentences, cover what the "Write about" lines after the selections ask for, and nothing they rule out.
State the estimated chance exactly as given. Never present anything as certain or free of risk. No staking advice, no instructions to bet. Say "selection", not "leg", and "accumulator", not "ticket". Plain text, no lists, no headings.`

/**
 * The ticket fields the summaries read and set.
 * @typedef {{ home?: string | null, away?: string | null, sport: string, market?: string | null, pick?: unknown,
 *   prob?: number | null, probFrom?: string | null, backers?: string[], date?: string | null }} AiLeg
 * @typedef {{ size: number, ticket?: number, status?: string, combinedProb?: number | null, legs: AiLeg[],
 *   ai?: { summary: string, model: string } | null, aiSkipped?: boolean, aiPending?: boolean, aiTries?: number }} AiAcca
 * @typedef {Record<string, { name?: string } | undefined>} AiSources
 * @typedef {(opts: import('./openrouter.mjs').ChatOptions) => Promise<import('./openrouter.mjs').ChatResult>} ChatImpl
 */

/** @param {AiAcca} acca @param {AiSources} [sources] */
export function accaPrompt(acca, sources = {}) {
  const name = (/** @type {string} */ s) => sources[s]?.name || (s === 'model' ? 'BetPredict Model' : s)
  // A mixed ticket (I-21, iteration 76) has legs over several days: each leg says its day.
  const days = [...new Set(acca.legs.map((l) => l.date).filter(Boolean))].sort()
  const legs = acca.legs.map((l, i) => `${i + 1}. ${l.date ? `${l.date}: ` : ''}${l.home} v ${l.away} (${l.sport}): ${l.market} - ${l.pick}; ${l.prob != null && Number.isFinite(l.prob) ? `${Math.round(l.prob * 100)}% ${probFromLabel(l.probFrom)} estimate` : 'no probability estimate'}; backed by ${(l.backers ?? []).map(name).join(' and ')}`)
  return `${acca.size}-selection accumulator${days.length > 1 ? ` over ${days.length} days (${days.join(', ')})` : ''}${acca.ticket ? `, number ${acca.ticket}` : ''}. ${acca.combinedProb != null ? `Estimated chance that every selection wins: ${oneIn(acca.combinedProb)} (selections assumed independent).` : 'Estimated chance that every selection wins: not available (some selections have no estimate).'}\nSelections:\n${legs.join('\n')}\nWrite about:\n${accaAsks(acca).map((a) => `- ${a}`).join('\n')}`
}

/**
 * What the summary may cover, from what the legs actually carry. Live 2026-12-13: with no
 * estimate and no model pick on any leg, fixed instructions to name the weakest legs by
 * probability and count expert-model agreement gave "Zero legs are backed by both … so both
 * legs are the weakest on the ticket".
 * @param {AiAcca} acca
 */
export function accaAsks(acca) {
  const asks = ['the market mix']
  if (acca.legs.some((l) => l.backers?.includes('model'))) asks.push('how many selections are backed by both an expert source and the BetPredict Model')
  else asks.push('No selection has a BetPredict Model pick: do not mention the model')
  const estimated = acca.legs.filter((l) => Number.isFinite(l.prob))
  if (estimated.length) asks.push('name the one or two weakest selections (lowest estimated probability)')
  if (estimated.length < acca.legs.length) {
    asks.push(estimated.length
      ? 'selections marked "no probability estimate" cannot be ranked: do not call them weak, weakest or strongest'
      : 'No selection has a probability estimate: say so once, and do not call any selection weak, weakest or strongest; you may say how many sources back each selection')
  }
  return asks
}

/** Default number of tickets summarised per day: ticket 1 of each size (11 since 2-, 4- and 5-leg tickets were added). */
export const ACCA_AI_MAX = ACCA_SIZES.length

/**
 * Default number of tickets summarised per mixed batch (iteration 76): ticket 1 of the four
 * smallest sizes. A day can post up to 6 batches (shared/mixed.mjs MAX_BATCHES), so this is at
 * most 24 summaries a day beside the day's 11, within the free model's 50 requests a day that
 * the assistant also uses. `ACCA_MIXED_AI_MAX` overrides it.
 */
export const MIXED_AI_MAX = 4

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

/** The text up to and including its last full stop, question or exclamation mark; null if none. @param {unknown} text */
export function lastFullSentence(text) {
  const m = String(text).match(/^[\s\S]*[.!?](?=\s|$)/)
  return m ? m[0].trim() : null
}

/**
 * @param {ChatImpl} chatImpl
 * @param {{ apiKey: string, model?: string, messages: import('./openrouter.mjs').ChatMessage[] }} req
 */
async function summariseOne(chatImpl, { apiKey, model, messages }) {
  /** @type {import('./openrouter.mjs').ChatResult | null} */
  let last = null
  for (const maxTokens of TOKENS) {
    try {
      const out = await chatImpl({ apiKey, model, maxTokens, timeoutMs: 60_000, messages })
      if (!out.truncated) return out
      last = out
    } catch (e) {
      if (/** @type {{ code?: string }} */ (e).code !== 'empty') throw e
      last = last ?? null
    }
  }
  const trimmed = last && lastFullSentence(last.text)
  if (!last || !trimmed) { throw Object.assign(new Error('empty'), { code: 'empty' }) }
  return { ...last, text: trimmed }
}

// `deadline` (V-5, Vercel): a summary is only started before this time (ms since the epoch),
// so a run fits the function time limit. Tickets not reached are left `aiPending` (no summary,
// no error) for the next run, which passes onlyMissing; nothing is invented meanwhile.
// A ticket whose summary failed this many runs is left without one. The scheduled step retries
// missing summaries up to 36 times a day and each failure costs two requests, against a free
// allowance of 50 a day that the assistant shares (2026-12-13).
export const ACCA_AI_TRIES = 3

/**
 * @param {AiAcca[]} accas
 * @param {{ apiKey?: string, model?: string, sources?: AiSources, chatImpl?: ChatImpl, log?: (msg: string) => void,
 *   max?: number, onlyMissing?: boolean, deadline?: number, now?: () => number, label?: string }} [opts]
 *   `label` names the group in the log line, e.g. "mixed batch 2".
 */
export async function summariseAccumulators(accas, { apiKey = undefined, model = undefined, sources = undefined, chatImpl = chat, log = () => {}, max = ACCA_AI_MAX, onlyMissing = false, deadline = Infinity, now = Date.now, label = '' } = {}) {
  const all = accas.filter((a) => a.status === 'built')
  const ordered = [...all].sort((a, b) => (a.ticket ?? 1) - (b.ticket ?? 1) || a.size - b.size)
  const limit = Number.isInteger(max) && max >= 0 ? max : ACCA_AI_MAX
  const built = ordered.slice(0, limit)
  for (const a of ordered.slice(limit)) Object.assign(a, { ai: null, aiSkipped: true })
  if (!apiKey) return { status: 'skipped', count: 0, note: 'OPENROUTER_API_KEY not set' }
  // onlyMissing (a later run on posted tickets): keep the summaries already written.
  let ok = onlyMissing ? built.filter((a) => a.ai?.summary).length : 0
  /** @type {string[]} */
  const errors = []
  let pending = 0
  // The day's free-model allowance is account-wide: once it is used up every further call fails
  // until midnight UTC, so the rest wait for a later run instead of failing one by one.
  let quota = false
  for (const a of built) {
    if (onlyMissing && a.ai?.summary) continue
    if ((a.aiTries ?? 0) >= ACCA_AI_TRIES) continue
    if (quota || now() >= deadline) {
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
      const err = /** @type {Error & { code?: string }} */ (e)
      if (err.code === 'quota') {
        quota = true
        Object.assign(a, { ai: null, aiPending: true })
        pending++
        continue
      }
      a.ai = null
      a.aiTries = (a.aiTries ?? 0) + 1
      errors.push(`${a.size}: ${err.code || err.message}`)
    }
  }
  log(`[fetch] AI summaries${label ? ` for ${label}` : ''}${onlyMissing ? ' (filling in missing)' : ''}: ${ok}/${built.length}${pending ? `, ${pending} left for the next run${quota ? ' (free daily allowance used up)' : ''}` : ''}${errors.length ? ` (failed ${errors.join(', ')})` : ''}`)
  // 'pending': work remains that a later run will do; it outranks partial/error so it is resumed.
  const status = pending ? 'pending' : ok === built.length ? 'ok' : ok > 0 ? 'partial' : 'error'
  return { status, count: ok, model, ...(pending ? { pending } : {}), ...(quota ? { note: 'free daily allowance used up' } : {}), ...(errors.length ? { error: errors.join('; ') } : {}) }
}
