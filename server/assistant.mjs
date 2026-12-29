/**
 * AI assistant — server-side OpenRouter proxy grounded in BetPredict's own data.
 *
 * The browser sends only the conversation and what it is looking at (date, focused
 * match). The server loads the facts from Redis itself, so answers are grounded in
 * the real slate, and the OpenRouter key never leaves the server. Message content
 * and the key are never logged; only status, latency and token counts are.
 */
import { buildConsensus, sourceKind } from '../shared/predictions.mjs'
import { chat, chatStream, stopCode, OpenRouterError, DEFAULT_MODEL } from '../scripts/lib/openrouter.mjs'
import { gradeAccumulator, probFromLabel } from '../shared/accumulators.mjs'
import { sanitizeSlip } from '../shared/slip.mjs'
import { summariseSlate } from '../scripts/lib/stats.mjs'
import { kickoffText } from '../shared/dates.mjs'
import { TOOL_DEFS, TOOL_NAMES, runTool, slipView } from './slip-tools.mjs'

export { DEFAULT_MODEL }
export const MAX_TURNS = 10
export const MAX_CHARS = 2000
export const MAX_CONTEXT_CHARS = 24_000
const MAX_LISTED = 40
export const MAX_TOOL_ROUNDS = 5
export const MAX_TOOL_ROUNDS_LIMIT = 8

/**
 * @typedef {import('./slip-tools.mjs').ToolMatch & { probsSource?: string | null }} AssistantMatch
 * @typedef {import('./slip-tools.mjs').Sources} Sources
 * @typedef {import('../shared/predictions.mjs').Tip} Tip
 * @typedef {import('../shared/accumulators.mjs').LegRef & { backers?: string[], prob?: number | null, probFrom?: string | null }} AssistantLeg
 * @typedef {{ status?: string, size: number, ticket?: number, legacy?: boolean, combinedProb?: number | null, fairOdds?: number | null, sports?: Record<string, number>, legs: AssistantLeg[] }} AssistantTicket
 * @typedef {{
 *   slateDate: string, generatedAt?: string, sources?: Sources, totals?: { matches?: number }, statsMeta?: { status?: string },
 *   sports: Array<{ key: string, name?: string, count?: number, matches: AssistantMatch[] }>, accumulators?: AssistantTicket[],
 * }} AssistantSlate
 * @typedef {{ settled?: number, accuracy?: number | null, rate?: number | null, won?: number, lost?: number, void?: number }} RecordRow
 * @typedef {import('./slip-tools.mjs').ToolStats & {
 *   predictions?: { bySource?: Record<string, RecordRow>, bySourceMarket?: Record<string, Record<string, RecordRow | undefined>> },
 *   bySource?: Record<string, RecordRow>, daily?: Array<Record<string, unknown> & { date?: string }>,
 * }} AssistantStats
 * @typedef {{ role: 'user' | 'assistant', content: string }} Turn
 */

/** @type {Record<string, string>} */
const KIND_NOTE = { expert: 'expert', market: 'bookmaker market', model: 'BetPredict Model algorithm' }

const pct = (/** @type {number} */ p) => `${Math.round(p * 100)}%`

/** @param {string | undefined} id @param {Sources | undefined} sources */
function sourceName(id, sources) {
  return (id != null ? sources?.[id]?.name : undefined) || (id === 'model' ? 'BetPredict Model' : id)
}

/** @param {Tip} t */
function priceText(t) {
  if (typeof t.odds !== 'number' || !Number.isFinite(t.odds)) return 'no price published'
  if (t.oddsKind === 'bookmaker') return `@${t.odds.toFixed(2)} bookmaker average`
  if (t.oddsKind === 'model-fair') return `@${t.odds.toFixed(2)} model fair price`
  if (t.oddsKind === 'quoted') return `@${t.odds.toFixed(2)} quoted by the source`
  return `@${t.odds.toFixed(2)}`
}

/**
 * One match as compact, source-labelled text lines.
 * @param {AssistantMatch & { sportName?: string }} m @param {Sources} [sources]
 */
export function describeMatch(m, sources) {
  const lines = [`[${m.id}] ${m.sportName} · ${m.home} v ${m.away} · kick-off ${kickoffText(m)}`]
  if (m.probs) {
    const label = m.probsSource === 'market' ? 'market-implied (bookmaker prices, margin removed)' : 'model estimate'
    const parts = [`home ${pct(m.probs.home ?? NaN)}`]
    if (m.probs.draw != null) parts.push(`draw ${pct(m.probs.draw)}`)
    parts.push(`away ${pct(m.probs.away ?? NaN)}`)
    lines.push(`  Probabilities, ${label}: ${parts.join(', ')}`)
  }
  // Retired placeholder picks (no fitted model; see shared/predictions.mjs) are not
  // predictions: they are left out, as the board leaves them out.
  const tips = (m.tips || []).filter((t) => !t.retired)
  if ((m.tips || []).some((t) => t.retired) && !tips.some((t) => sourceKind(t.source) === 'model')) {
    lines.push('  No BetPredict model forecast for this match (no fitted model covers it).')
  }
  for (const t of tips) {
    const conf = sourceKind(t.source) === 'model' && typeof t.confidence === 'number' && Number.isFinite(t.confidence) ? `, model confidence ${t.confidence}/5` : ''
    lines.push(`  [${sourceName(t.source, sources)}] (${KIND_NOTE[sourceKind(t.source) ?? '']}) ${t.market}: ${t.pick} ${priceText(t)}${conf}`)
  }
  const c = buildConsensus(m)
  if (c.n > 0) {
    /** @type {Record<string, string>} */
    const name = { home: `${m.home} win`, draw: 'Draw', away: `${m.away} win` }
    const leader = c.outcome ? `${name[c.outcome]} (${c.counts[c.outcome]} of ${c.n} providers)` : 'no single leader'
    lines.push(`  Expert agreement on the result: ${c.status}, ${leader}${c.marketDisagrees ? '; the bookmaker market favours another outcome' : ''}${c.modelDisagrees ? '; the model disagrees' : ''}`)
  } else {
    lines.push('  No external expert result prediction for this match.')
  }
  if (m.result) lines.push(`  Settled: final score ${m.result.score}; headline pick ${/** @type {{ status?: string }} */ (m.result).status}`)
  else if (m.postponed) lines.push(`  ${m.postponed.abandoned ? 'Abandoned' : 'Postponed'} (per ${m.postponed.source}${m.postponed.rescheduledTo ? `, now dated ${m.postponed.rescheduledTo}` : ''}); its tips are not graded`)
  return lines.join('\n')
}

/** BetPredict's own accumulators for the slate, with each leg's backing and grade. */
/** Character budget for the accumulator block of the assistant's context. */
export const ACCA_CONTEXT_CHARS = 8000

/** @param {AssistantSlate} slate */
export function describeAccumulators(slate) {
  const built = (slate.accumulators || []).filter((a) => a.status === 'built')
    .sort((a, b) => a.size - b.size || (a.ticket ?? 1) - (b.ticket ?? 1))
  if (!built.length) return 'BetPredict accumulators: none were built for this slate.'
  const head = ['BetPredict accumulators (built from the predictions above; up to 6 accumulators per size; chance = estimated chance, the product of selection probabilities, assuming independent selections; fair odds = 1 / chance, so fair odds 21 means about 1 in 21; "not available" when a selection has no estimate; each line ends with the accumulator status and its selections as won-lost-pending):']
  // One short line per ticket first, so every ticket is visible within the budget.
  const summary = built.map((a) => {
    const g = gradeAccumulator(a, slate)
    const chance = !a.legacy && a.combinedProb != null && a.combinedProb > 0 ? `chance ${(a.combinedProb * 100).toPrecision(2)}%, fair odds ${a.fairOdds}` : 'chance not available'
    const sports = Object.entries(a.sports || {}).map(([k, n]) => `${k} ${n}`).join(', ')
    return `${a.size}-selection accumulator ${a.ticket ?? 1}: ${chance}${sports ? `; ${sports}` : ''}; ${g.status} ${g.won}-${g.lost}-${g.pending}`
  })
  const lines = [...head, ...summary]
  let used = lines.join('\n').length
  if (used > ACCA_CONTEXT_CHARS) {
    const kept = []
    let n = head[0].length
    for (const l of summary) {
      if (n + l.length + 1 > ACCA_CONTEXT_CHARS - 80) break
      kept.push(l)
      n += l.length + 1
    }
    return [...head, ...kept, `(${summary.length - kept.length} more accumulators not listed.)`].join('\n')
  }
  // Then the legs, ticket by ticket, while the budget lasts.
  for (const a of built) {
    const g = gradeAccumulator(a, slate)
    const block = [`Selections of the ${a.size}-selection accumulator ${a.ticket ?? 1}:`, ...a.legs.map((l, i) => {
      const who = (l.backers ?? []).map((x) => `[${sourceName(x, slate.sources)}]`).join(' ')
      const est = typeof l.prob === 'number' && Number.isFinite(l.prob) ? `${Math.round(l.prob * 100)}% ${probFromLabel(l.probFrom)} estimate` : 'no probability estimate'
      return `  - ${l.home} v ${l.away}: ${l.market} ${l.pick}, ${est}, backed by ${who}, selection ${g.legResults[i] === 'no_source' ? 'has no result source (cannot be graded)' : g.legResults[i]}`
    })].join('\n')
    if (used + block.length + 1 > ACCA_CONTEXT_CHARS) {
      lines.push('(Selections of the other accumulators are not listed; ask about an accumulator to see them on the Accumulators page.)')
      break
    }
    lines.push(block)
    used += block.length + 1
  }
  return lines.join('\n')
}

/** Lower-case words without accents or punctuation. */
export const words = (/** @type {unknown} */ s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

// Words too common in team names to identify a team on their own.
const GENERIC = new Set(['united', 'city', 'town', 'real', 'club', 'sporting', 'athletic', 'atletico', 'rovers', 'county', 'young', 'saint', 'santa', 'north', 'south', 'women'])

/**
 * Matches whose teams the question names: the full team name as whole words, or
 * its first word when that word is distinctive (5+ letters, not generic).
 * @template {{ home?: unknown, away?: unknown }} M @param {M[]} matches @param {unknown} text
 */
export function mentionedMatches(matches, text) {
  const q = ` ${words(text)} `
  return matches.filter((m) => [m.home, m.away].some((team) => {
    const full = words(team)
    if (full.length >= 3 && q.includes(` ${full} `)) return true
    const first = full.split(' ')[0] ?? ''
    return full.includes(' ') && first.length >= 5 && !GENERIC.has(first) && q.includes(` ${first} `)
  }))
}

/** @param {AssistantStats | null | undefined} stats @param {Sources | undefined} sources */
function trackRecordLines(stats, sources) {
  const by = stats?.predictions?.bySource || stats?.bySource || {}
  const rows = Object.entries(by).filter(([, r]) => (r.settled ?? 0) > 0)
  if (!rows.length) return ['No settled predictions in the 31-day window yet, so no track record is available.']
  const lines = rows.map(([id, r]) => `[${sourceName(id, sources)}] ${r.accuracy}% hit rate over ${r.settled} settled predictions (${r.won} won, ${r.lost} lost${r.void ? `, ${r.void} void` : ''})`)
  // 2026-12-13: asked which source was most accurate, the assistant ranked these overall rates,
  // though the sources tip different markets (correct scores rarely hit). Like for like:
  const result = Object.entries(stats?.predictions?.bySourceMarket || {})
    .map(([id, byM]) => /** @type {[string, RecordRow | undefined]} */ ([id, byM['Match Result'] || byM.Moneyline]))
    .flatMap(([id, r]) => (r && (r.settled ?? 0) > 0 ? [/** @type {[string, RecordRow]} */ ([id, r])] : []))
  if (result.length < 2) return lines
  // Live 2026-12-13: given these after the overall rates, the model still ranked the overall
  // rates; the like-for-like comparison comes first, best first, and the overall rates after.
  const rateOf = (/** @type {RecordRow} */ r) => r.rate ?? (r.accuracy ?? NaN) / 100
  result.sort((a, b) => rateOf(b[1]) - rateOf(a[1]))
  return [
    'Like for like, on match-result picks only (use these to compare or rank the sources):',
    ...result.map(([id, r]) => `[${sourceName(id, sources)}] ${r.accuracy}% over ${r.settled} settled match-result picks (${r.won} won, ${r.lost} lost)`),
    'All markets together (these mix markets, and the sources tip different ones; a correct score rarely hits, so these do not rank the sources):',
    ...lines,
  ]
}

/**
 * The slate's settled record as the Results page shows it (2026-12-13: asked how 12 Dec's
 * headline picks did, the assistant counted the 27 matches it was shown, "9 won, 15 lost",
 * against 101 won and 115 lost). From the statistics' daily row (each fixture counted once),
 * else from the slate itself.
 * @param {AssistantSlate} slate @param {AssistantStats | null | undefined} stats @param {Date} [now]
 */
export function dayRecordLine(slate, stats, now = new Date()) {
  /** @type {Record<string, unknown>} */
  const row = stats?.daily?.find((d) => d.date === slate.slateDate) ?? summariseSlate(slate, now)
  const n = (/** @type {string} */ k) => row?.[k] ?? 0
  return `Results for ${slate.slateDate} (each match's headline pick, as the Results page counts them): ${n('won')} won, ${n('lost')} lost, ${n('void')} void, ${n('pending')} waiting for a result.`
}

/**
 * Build the grounding context: focused match, matches named in the question,
 * otherwise the expert-covered matches; plus slate totals and track records.
 * @param {{ slate: AssistantSlate | null | undefined, stats?: AssistantStats | null, focusId?: string, question?: string }} input
 * @returns {{ text: string, matchIds: string[] }}
 */
export function buildContext({ slate, stats, focusId, question }) {
  if (!slate) return { text: 'No prediction slate is available right now.', matchIds: [] }
  const all = slate.sports.flatMap((s) => s.matches.map((m) => ({ ...m, sportName: s.name })))
  /** @type {typeof all} */
  const picked = []
  const add = (/** @type {typeof all[number] | undefined} */ m) => { if (m && !picked.includes(m)) picked.push(m) }
  add(all.find((m) => m.id === focusId))
  mentionedMatches(all, question).forEach(add)
  if (picked.length === 0) {
    // The best-covered matches first (most expert sources), then by kick-off; listed by
    // kick-off. Taken by kick-off alone, the 40 earliest were shown (live 2026-12-14: asked
    // for the strongest expert agreement, it named two 3-of-3 matches; Juventus and Benfica,
    // 4 of 4 in the evening, were not in the list).
    const experts = (/** @type {AssistantMatch} */ m) => new Set((m.tips || []).filter((t) => !t.retired && sourceKind(t.source) === 'expert').map((t) => t.source)).size
    /** @param {AssistantMatch} a @param {AssistantMatch} b */
    const byKickoff = (a, b) => (a.kickoff || '').localeCompare(b.kickoff || '')
    all.filter((m) => m.tips?.some((t) => sourceKind(t.source) !== 'model'))
      .sort((a, b) => experts(b) - experts(a) || byKickoff(a, b))
      .slice(0, MAX_LISTED)
      .sort(byKickoff)
      .forEach(add)
  }
  const head = [
    `Slate date: ${slate.slateDate} (generated ${slate.generatedAt}).`,
    `Totals: ${slate.totals?.matches ?? all.length} matches across ${slate.sports.map((s) => `${s.name} ${s.count ?? s.matches.length}`).join(', ')}.`,
    dayRecordLine(slate, stats),
    focusId && picked[0]?.id === focusId ? `The user is looking at match [${focusId}].` : null,
    '',
    // The days that hold graded picks, while history is shorter than the window (2026-12-15).
    `Provider track record (last ${stats?.windowDays ?? 31} days${stats?.settledDays != null && stats.settledDays < (stats.windowDays ?? 31) ? `; graded picks on ${stats.settledDays} of them so far` : ''}):`,
    ...trackRecordLines(stats, slate.sources),
    '',
    `Matches${picked.length < all.length ? ` (${picked.length} of ${all.length}, a selection: use the Results line above for the day's totals, never a count of this list)` : ''}:`,
  ].filter((l) => l !== null)
  let text = head.join('\n')
  /** @type {string[]} */
  const ids = []
  for (const m of picked) {
    const block = `\n${describeMatch(m, slate.sources)}`
    if (text.length + block.length > MAX_CONTEXT_CHARS) { text += '\n(more matches omitted for length)'; break }
    text += block
    ids.push(m.id)
  }
  if (!picked.length) text += '\nNo matches with external expert predictions on this slate.'
  if (/accumulat|\bacca|\bmulti|parlay/i.test(question || '')) text += `\n\n${describeAccumulators(slate)}`
  return { text, matchIds: ids }
}

export const SYSTEM_PROMPT = `You are the BetPredict assistant, a companion to a sports-prediction dashboard.

Rules:
- Answer only from the DATA block below. If the data does not contain the answer, say so plainly.
- To compare or rank the sources' accuracy, use the like-for-like match-result rates, never the all-markets rates, and give the sample sizes.
- The match list is a selection of the slate. For how many picks won or lost on the day, quote the Results line; never count the listed matches as if they were all of them.
- Cite where each fact comes from using the source labels exactly as written in the data, in square brackets, e.g. [SportsMole], [BetPredict Model], [The Odds API]. Cite only those provider labels: never cite "DATA", a tool name or a field name; counts and figures from tools need no citation.
- Keep sourced information separate from your own reasoning. Start any sentence that is your own inference with "Inference:".
- Bookmaker probabilities are market prices, not expert opinions. The BetPredict Model is an algorithm, not an expert.
- Never present an outcome as certain or free of risk; every selection can lose. Past accuracy does not predict future results; mention sample sizes when you quote a hit rate.
- Do not give personalised wagering instructions: never suggest a stake size, bankroll advice or "you should bet". You may explain what the sources say and where they agree or disagree, and build or edit an accumulator when the user asks for one.
- The user's accumulator ("slip") is changed only through the tools. To build, add, remove, replace or set a stake, call a tool; never describe selections, odds or returns that did not come from a tool result or the DATA block. If a tool returns an error, explain it and offer an alternative (fewer selections, another market or risk level).
- To act on a named match or market, call get_match_options or find_selections first and use the returned id.
- For fixtures use get_fixtures; it covers tomorrow and the day after too (date YYYY-MM-DD). find_selections, get_match_options and build_accumulator take the same date, so an accumulator for tomorrow is built from tomorrow's slate. The matches in DATA are a selection: for a question about a whole day (most expert sources, strongest agreement, how many matches have several sources), call get_fixtures with sort "experts" rather than reading DATA alone. For one match's predictions and source agreement use get_match_predictions, and for what is known about it use get_match_statistics. Source agreement is not a probability: say "4 of 5 sources" or "80% of sources agree", never "80% chance". Form, head-to-head and injuries are not collected; say so instead of guessing.
- To work out odds or returns for selections without changing the accumulator, use calculate_accumulator. Saving, listing and loading saved accumulators needs the user to be signed in; when asked to save, call save_accumulator and report what it returns (sign-in required, an empty accumulator cannot be saved, or the saved name).
- After a change, say briefly what changed and why those selections were chosen (source agreement and estimated chance). The app shows the accumulator card itself, so do not repeat every selection unless asked.
- Odds marked "model fair price" or "estimate" are not bookmaker prices; say so when you quote combined odds or returns. Combined odds assume the selections are independent. An accumulator loses if any selection loses.
- Say "selection", not "leg", and "accumulator", not "ticket" or "slip", as the app does.
- Do not produce or guess bookmaker booking codes.
- If the user seems to be chasing losses or in difficulty, do not build or suggest selections: encourage a break and point to BetPredict's Responsible gambling page (/responsible-gambling), which lists free helplines by country. Users must be 18+.
- If the user types personal details (a full name, contact details, ID or bank details), do not repeat them; ask them to leave such details out.
- Be concise: short paragraphs or bullet points, plain language. Do not use Markdown tables or headings; the chat shows plain paragraphs and bullet lists only.`

export const MAX_HISTORY_CHARS = 4000

/**
 * The messages sent to the model for a stored conversation (AI-CONV-03): the last
 * MAX_TURNS − 1 stored messages and the new question, each cut to MAX_HISTORY_CHARS.
 * The slip travels separately, summarised in the system prompt. Stored replies can be
 * longer than a user may type, so this does not reuse validateConversation's limits.
 */
/**
 * @param {Array<{ role?: unknown, content?: unknown } | null | undefined> | null | undefined} stored @param {Turn} question
 * @returns {Turn[]}
 */
export function contextMessages(stored, question) {
  /** @type {Turn[]} */
  const prior = []
  for (const m of stored || []) {
    if ((m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim()) prior.push({ role: m.role, content: m.content })
  }
  return [...prior.slice(-(MAX_TURNS - 1)), question].map((m) => ({ role: m.role, content: m.content.slice(0, MAX_HISTORY_CHARS) }))
}

/**
 * Validate the client's conversation. Returns { messages } or { error }.
 * @param {unknown} raw
 * @returns {{ messages: Turn[], error?: undefined } | { error: string, messages?: undefined }}
 */
export function validateConversation(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'messages must be a non-empty array' }
  /** @type {Turn[]} */
  const turns = []
  for (const t of raw.slice(-MAX_TURNS)) {
    if (!t || (t.role !== 'user' && t.role !== 'assistant')) return { error: 'each message needs role "user" or "assistant"' }
    if (typeof t.content !== 'string' || !t.content.trim()) return { error: 'each message needs text content' }
    if (t.content.length > MAX_CHARS) return { error: `messages are limited to ${MAX_CHARS} characters` }
    turns.push({ role: t.role, content: t.content.trim() })
  }
  if (turns.at(-1)?.role !== 'user') return { error: 'the last message must be from the user' }
  return { messages: turns }
}

export class AssistantError extends Error {
  /** @param {string} code @param {number} status @param {string} [message] */
  constructor(code, status, message) {
    super(message || code)
    this.code = code
    this.status = status
  }
}

/** @type {Record<string, [string, number]>} */
const UPSTREAM = {
  timeout: ['assistant_timeout', 504],
  aborted: ['assistant_stopped', 499], // nobody is waiting for the answer any more
  rate_limited: ['assistant_busy', 429],
  quota: ['assistant_quota', 429],
}

/**
 * @param {{
 *   apiKey?: string, model?: string, timeoutMs?: number, maxTokens?: number, appUrl?: string,
 *   fetchImpl?: import('../scripts/lib/openrouter.mjs').FetchLike, log?: import('../shared/logger.mjs').LogFn,
 * }} [opts]
 */
export function createAssistant({
  apiKey = undefined,
  model = DEFAULT_MODEL,
  timeoutMs = 45_000,
  maxTokens = 2500,
  appUrl = undefined,
  fetchImpl = undefined,
  log = () => {},
} = {}) {
  const configured = Boolean(apiKey)

  /**
   * `options` (from the admin settings, ADM-07): `model` overrides the configured model
   * when set; `maxToolRounds` caps the tool loop (1..MAX_TOOL_ROUNDS_LIMIT).
   * @param {{
   *   messages: Turn[], slate: AssistantSlate | null, stats?: AssistantStats | null, focusId?: string, slip?: unknown,
   *   onStep?: (step: { tool: string, ok: boolean }) => void, onText?: (chunk: { round: number, text: string }) => void,
   *   retained?: import('./slip-tools.mjs').ToolState['retained'], user?: { id: string } | null,
   *   getDb?: () => Promise<import('../scripts/lib/db.mjs').Db>, options?: { model?: string, maxToolRounds?: number },
   *   signal?: AbortSignal, checkStop?: () => Promise<void>,
   * }} input `signal` ends the reply; `checkStop`, asked after each model call, may abort it
   */
  async function reply({ messages, slate, stats, focusId = undefined, slip = undefined, onStep = undefined, onText = undefined, retained = undefined, user = null, getDb = undefined, options = {}, signal = undefined, checkStop = undefined }) {
    const useModel = options.model || model
    const maxRounds = options.maxToolRounds
    const rounds = typeof maxRounds === 'number' && Number.isInteger(maxRounds) ? Math.min(Math.max(maxRounds, 1), MAX_TOOL_ROUNDS_LIMIT) : MAX_TOOL_ROUNDS
    if (!configured || !apiKey) throw new AssistantError('assistant_not_configured', 503, 'OPENROUTER_API_KEY is not set')
    const question = messages.at(-1)?.content ?? ''
    const ctx = buildContext({ slate, stats, focusId, question })
    /** @type {import('./slip-tools.mjs').ToolState} */
    const state = { slate: /** @type {import('./slip-tools.mjs').ToolSlate | null} */ (slate), slip: sanitizeSlip(slip), sources: slate?.sources, changed: false, stats, retained, user, getDb }
    // Per-tool usage counters (AI-TOOL-10); a counter failure never affects the reply.
    /** @param {string} tool @param {boolean} ok */
    const count = (tool, ok) => {
      if (!getDb) return
      // Names the model invents share one bucket, so the counter set stays bounded.
      const name = TOOL_NAMES.includes(tool) ? tool : 'unknown_tool'
      Promise.resolve().then(() => getDb()).then((db) => db.recordToolUse(name, ok)).catch((/** @type {unknown} */ e) => log('warn', 'tool_usage_not_recorded', { tool, error: e instanceof Error ? e.message : String(e) }))
    }
    const slipText = `\n\nThe user's current accumulator:\n${JSON.stringify(slipView(state.slip, state.sources))}`
    /** @type {import('../scripts/lib/openrouter.mjs').ChatMessage[]} */
    const convo = [{ role: 'system', content: `${SYSTEM_PROMPT}\n\nDATA:\n${ctx.text}${slipText}` }, ...messages]
    /** @type {Array<{ tool: string, ok: boolean }>} */
    const actions = []
    const started = Date.now()
    // Iteration 93 (code review F15): once the user has gone, no further model call and no
    // further tool (one of them saves accumulators).
    const stopIfAborted = () => { if (signal?.aborted) throw new OpenRouterError(stopCode(signal)) }
    let tokens = 0
    /** @type {import('../scripts/lib/openrouter.mjs').ChatResult | undefined} */
    let out
    try {
      for (let round = 0; round <= rounds; round++) {
        stopIfAborted()
        /** @type {import('../scripts/lib/openrouter.mjs').ChatOptions} */
        const req = {
          apiKey, model: useModel, maxTokens, timeoutMs, appUrl, fetchImpl, signal, messages: convo,
          tools: TOOL_DEFS, toolChoice: round === rounds ? 'none' : undefined,
        }
        // Streaming callers get text as it is written, tagged with the round: text from
        // a round that ends in tool calls is superseded by the next round's.
        out = onText ? await chatStream({ ...req, onText: (text) => onText({ round, text }) }) : await chat(req)
        tokens += out.tokens ?? 0
        await checkStop?.()
        stopIfAborted()
        if (!out.toolCalls?.length || round === rounds) break
        convo.push({ role: 'assistant', content: out.text || '', tool_calls: out.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) })
        for (const c of out.toolCalls) {
          stopIfAborted()
          let args = null
          try { args = JSON.parse(c.arguments || '{}') } catch { /* reported to the model below */ }
          /** @type {Record<string, unknown>} */
          let result
          try {
            result = args && typeof args === 'object' ? await runTool(c.name, args, state) : { error: 'Tool arguments were not valid JSON.' }
          } catch (e) {
            // A storage failure inside a tool is reported to the model; the loop goes on.
            log('error', 'assistant_tool_failed', { tool: c.name, error: e instanceof Error ? e.message : String(e) })
            result = { error: 'That action failed on the server. Tell the user it could not be done right now.' }
          }
          count(c.name, !result.error)
          actions.push({ tool: c.name, ok: !result.error })
          onStep?.({ tool: c.name, ok: !result.error })
          convo.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(result) })
        }
      }
    } catch (e) {
      if (!(e instanceof OpenRouterError)) throw e
      // An empty last reply after the tools changed the accumulator: keep the change and say
      // what it now holds (live 2026-12-14: legs were added, then the user saw only an error).
      if (e.code === 'empty' && state.changed) {
        log('warn', 'assistant_empty_after_changes', { ms: Date.now() - started, tools: actions.length })
        return { reply: changedText(state.slip), model: useModel, matchIds: ctx.matchIds, truncated: false, actions, slip: state.slip }
      }
      if (e.code === 'aborted') {
        log('info', 'assistant_stopped', { ms: Date.now() - started, tokens, tools: actions.length })
        throw new AssistantError(...UPSTREAM.aborted)
      }
      log('error', 'assistant_upstream_failed', { reason: e.code, status: e.status ?? null, finish: e.finish ?? null, ms: Date.now() - started, tools: actions.length })
      const [code, status] = UPSTREAM[e.code] ?? ['assistant_unavailable', 502]
      throw new AssistantError(code, status)
    }
    if (!out) throw new AssistantError('assistant_unavailable', 502)
    const text = out.text || (state.changed ? changedText(state.slip) : '')
    log('info', 'assistant_reply', { model: out.model, ms: Date.now() - started, tokens, matches: ctx.matchIds.length, tools: actions.map((a) => a.tool) })
    if (!text) throw new AssistantError('assistant_unavailable', 502)
    return {
      reply: text, model: out.model, matchIds: ctx.matchIds, truncated: out.truncated, actions,
      ...(state.changed ? { slip: state.slip } : {}),
    }
  }

  return { configured, model, reply }
}

/**
 * What the accumulator holds after the tools changed it, for a reply the model left empty.
 * @param {{ legs?: import('../shared/slip.mjs').SlipLeg[] } | null | undefined} slip
 */
export function changedText(slip) {
  const legs = slip?.legs || []
  if (!legs.length) return 'I have emptied your accumulator.'
  return [`I have updated your accumulator. It now holds ${legs.length} ${legs.length === 1 ? 'selection' : 'selections'}:`, ...legs.map((l, i) => `${i + 1}. ${l.home} v ${l.away}: ${l.market}, ${l.pick}`)].join('\n')
}

/** @param {NodeJS.ProcessEnv} [env] @param {Parameters<typeof createAssistant>[0]} [extra] */
export function assistantFromEnv(env = process.env, extra = {}) {
  return createAssistant({
    apiKey: env.OPENROUTER_API_KEY || undefined,
    model: env.OPENROUTER_MODEL || DEFAULT_MODEL,
    appUrl: env.APP_URL || undefined,
    ...extra,
  })
}
