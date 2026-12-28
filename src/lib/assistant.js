// AI assistant client: API calls and a tiny, safe text formatter for replies.
// Replies are rendered as React text nodes only — never as HTML.
import { readProblem } from '../../shared/problem.mjs'

/** @type {Record<string, string>} */
export const ERROR_TEXT = {
  assistant_busy: 'The assistant is busy right now. Try again in a minute.',
  assistant_quota: 'The assistant has used today\'s free allowance of questions. It is available again after midnight UTC.',
  rate_limited: 'Too many questions in a short time. Wait a minute and try again.',
  assistant_timeout: 'The assistant took too long to answer. Try a shorter question.',
  assistant_stopped: 'The answer was stopped because the assistant was closed.',
  assistant_unavailable: 'The assistant could not answer just now. Try again shortly.',
  assistant_not_configured: 'The assistant is not set up on this server.',
  invalid_request: 'That question could not be sent. Try rephrasing it.',
  offline: 'The assistant needs a connection to BetPredict, which cannot be reached right now.',
  history_unavailable: 'Your conversation history could not be loaded right now.',
  conversation_not_found: 'That conversation was deleted. Try again to ask it in a new conversation.',
  unauthenticated: 'You were signed out. Try again to continue without saving the conversation.',
}

/**
 * The next midnight UTC in the viewer's clock ("02:00"), when the free allowance resets.
 * @param {Date} [now] @param {string | null} [timeZone]
 */
export function quotaResetText(now = new Date(), timeZone = null) {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return next.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) })
}

export const errorText = (/** @type {string | null | undefined} */ code, now = new Date(), /** @type {string | null} */ timeZone = null) => (code === 'assistant_quota'
  ? `The assistant has used today's free allowance of questions. It is available again from ${quotaResetText(now, timeZone)} (midnight UTC).`
  : (code && ERROR_TEXT[code]) || ERROR_TEXT.assistant_unavailable)

/** What the assistant is doing, for each tool it can run (shown while it works). */
/** @type {Record<string, string>} */
export const STEP_TEXT = {
  find_selections: 'Searching selections for the day',
  get_match_options: 'Looking up a match',
  build_accumulator: 'Building your accumulator',
  add_selection: 'Adding a selection',
  remove_selection: 'Removing a selection',
  replace_selection: 'Replacing a selection',
  set_stake: 'Setting the stake',
  get_accumulator: 'Reading your accumulator',
  clear_accumulator: 'Clearing your accumulator',
  get_fixtures: 'Listing fixtures',
  get_match_predictions: 'Reading the predictions for a match',
  get_match_statistics: 'Reading what is known about a match',
  calculate_accumulator: 'Calculating odds and returns',
  save_accumulator: 'Saving your accumulator',
  list_saved_accumulators: 'Reading your saved accumulators',
  load_saved_accumulator: 'Opening a saved accumulator',
}
export const stepText = (/** @type {string} */ tool) => STEP_TEXT[tool] ?? 'Working'

// assistantStatus lives on its own so the main chunk, which asks it at start-up, does not carry
// the rest of this module (loaded with the assistant panel).
export { assistantStatus } from './assistantStatus.js'

/**
 * Ask a question. Sends only role + text for each turn, plus the user's current slip
 * so the assistant can change it. Resolves { reply, slip?, actions? } or rejects with err.code set.
 * @typedef {{ round: number, text: string }} Delta a piece of the reply as it streams, in its tool round (server/app.mjs)
 * @typedef {{ reply: string, slip?: unknown, actions?: unknown[], [k: string]: unknown }} Answer
 * @param {{ messages: Array<{ role: string, content: string }>, date?: string | null, focusId?: string | null, slip?: unknown,
 *   conversationId?: string | null, signal?: AbortSignal, onStep?: (step: Record<string, unknown>) => void, onDelta?: (delta: Delta) => void }} request
 * @returns {Promise<Answer>}
 */
export async function askAssistant({ messages, date, focusId, slip, conversationId, signal, onStep, onDelta }) {
  const askId = newAskId()
  if (!askId || !signal) return ask({ messages, date, focusId, slip, conversationId, signal, onStep, onDelta })
  const stop = () => stopAnswer(askId)
  signal.addEventListener('abort', stop, { once: true })
  try {
    return await ask({ messages, date, focusId, slip, conversationId, signal, onStep, onDelta, askId })
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

/** A random id for one question, so it can be stopped; null in a browser without randomUUID. */
const newAskId = () => globalThis.crypto?.randomUUID?.() ?? null

/** Tell the server nobody waits for this answer: closing the connection does not reach it on Vercel. */
function stopAnswer(/** @type {string} */ askId) {
  Promise.resolve().then(() => fetch('/api/assistant/stop', {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict' }, body: JSON.stringify({ askId }),
  })).catch(() => { /* the server's own time limit ends it */ })
}

/** @param {Parameters<typeof askAssistant>[0] & { askId?: string }} request @returns {Promise<Answer>} */
async function ask({ messages, date, focusId, slip, conversationId, signal, onStep, onDelta, askId }) {
  let res
  try {
    res = await fetch('/api/assistant', {
      method: 'POST',
      signal,
      // Ask for a stream only when this browser can read one; otherwise plain JSON (AI-STREAM-03).
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict', Accept: onStep && canStream() ? 'text/event-stream, application/json' : 'application/json' },
      body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })), date, focusId, ...(slip ? { slip } : {}), ...(conversationId ? { conversationId } : {}), ...(askId ? { askId } : {}) }),
    })
  } catch (e) {
    if (isAbort(e)) throw e
    throw Object.assign(new Error('offline'), { code: 'offline' })
  }
  const type = res.headers.get('content-type') || ''
  if (res.ok && type.includes('text/event-stream')) {
    // No readable body (some browsers and proxies): read the whole event stream at once.
    return readEvents(res.body ? bodyChunks(res.body) : wholeText(res), onStep, onDelta)
  }
  const body = type.includes('json') ? await res.json().catch(() => null) : null
  if (!res.ok || !body?.reply) {
    const code = readProblem(body).code ?? (type.includes('json') ? 'assistant_unavailable' : 'offline')
    throw Object.assign(new Error(code), { code })
  }
  return body
}

const fail = (/** @type {string} */ code) => Object.assign(new Error(code), { code })
/** @param {unknown} e */
const isAbort = (e) => Boolean(e) && typeof e === 'object' && /** @type {{ name?: unknown }} */ (e).name === 'AbortError'

/** Whether this browser can read a response as a stream. */
export const canStream = () => typeof ReadableStream !== 'undefined' && typeof TextDecoder !== 'undefined'

/** Text chunks of a response body as they arrive. @param {ReadableStream<Uint8Array>} stream */
async function* bodyChunks(stream) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  for (;;) {
    let chunk
    try {
      chunk = await reader.read()
    } catch (e) {
      if (isAbort(e)) throw e
      throw fail('assistant_unavailable')
    }
    if (chunk.done) return
    yield decoder.decode(chunk.value, { stream: true })
  }
}
/** The whole response text as one chunk. @param {Response} res */
async function* wholeText(res) {
  try {
    yield await res.text()
  } catch (e) {
    if (isAbort(e)) throw e
    throw fail('assistant_unavailable')
  }
}

/**
 * Parse Server-Sent Events: "delta" → onDelta, "step" → onStep; "done" resolves; "error" rejects.
 * @param {AsyncIterable<string>} chunks
 * @param {((step: Record<string, unknown>) => void) | undefined} onStep
 * @param {((delta: Delta) => void) | undefined} onDelta
 * @returns {Promise<Answer>}
 */
async function readEvents(chunks, onStep, onDelta) {
  let buf = ''
  for await (const text of chunks) {
    buf += text
    let cut
    while ((cut = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, cut)
      buf = buf.slice(cut + 2)
      const event = block.match(/^event: (.+)$/m)?.[1]
      const raw = block.match(/^data: (.*)$/m)?.[1]
      /** @type {Record<string, unknown> | null} */
      let data = null
      try {
        const parsed = raw ? JSON.parse(raw) : null
        data = parsed && typeof parsed === 'object' ? parsed : null
      } catch { /* ignore a malformed event */ }
      if (event === 'delta' && typeof data?.text === 'string') onDelta?.(/** @type {Delta} */ (data))
      else if (event === 'step' && data) onStep?.(data)
      else if (event === 'done' && data?.reply) return /** @type {Answer} */ (data)
      else if (event === 'error') throw fail(typeof data?.error === 'string' ? data.error : 'assistant_unavailable')
    }
  }
  // The stream ended without an answer (connection dropped).
  throw fail('assistant_unavailable')
}

/**
 * Split a reply into blocks: { type: 'p' | 'ul', lines }. Handles the subset the
 * model uses: paragraphs, "-"/"*"/"•" bullets and "1." numbered items.
 * @typedef {{ type: 'p' | 'ul', lines: string[] }} Block
 * @param {unknown} text
 * @returns {Block[]}
 */
export function toBlocks(text) {
  /** @type {Array<Block | null>} */
  const blocks = []
  for (const raw of String(text).split('\n')) {
    let line = raw.trim()
    if (!line) { blocks.push(null); continue }
    // Markdown table rows become bullets ("a · b · c"); separator rows are dropped.
    if (/^\|.*\|$/.test(line)) {
      if (/^\|[\s:|-]+\|$/.test(line)) continue
      line = `- ${line.slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(' · ')}`
    }
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/)
    const last = blocks.at(-1)
    if (bullet) {
      if (last?.type === 'ul') last.lines.push(bullet[1])
      else blocks.push({ type: 'ul', lines: [bullet[1]] })
    } else if (last?.type === 'p') {
      last.lines.push(line.replace(/^#+\s*/, ''))
    } else {
      blocks.push({ type: 'p', lines: [line.replace(/^#+\s*/, '')] })
    }
  }
  return blocks.filter(/** @returns {b is Block} */ (b) => b != null)
}

/**
 * Split one line into inline tokens: { t: 'text' | 'strong' | 'cite' | 'inference', v }.
 * "[Source]" citations and "Inference:" markers are surfaced so the UI can show
 * which statements are sourced and which are the model's own reasoning.
 * @param {string} line
 */
export function toInline(line) {
  /** @type {Array<{ t: 'text' | 'strong' | 'cite' | 'inference', v: string }>} */
  const out = []
  const re = /\*\*([^*]+)\*\*|\[([^\]\n]{1,60})\]|\b(Inference:)/g
  let i = 0
  let m
  while ((m = re.exec(line))) {
    if (m.index > i) out.push({ t: 'text', v: line.slice(i, m.index) })
    if (m[1] != null) {
      // "**[SportsMole]**" — a bold citation is still a citation.
      const inner = m[1].match(/^\[([^\]]+)\]$/)
      out.push(inner ? { t: 'cite', v: inner[1] } : { t: 'strong', v: m[1] })
    } else if (m[2] != null) out.push({ t: 'cite', v: m[2] })
    else out.push({ t: 'inference', v: 'Inference:' })
    i = re.lastIndex
  }
  if (i < line.length) out.push({ t: 'text', v: line.slice(i) })
  return out
}

const fold = (/** @type {unknown} */ s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const escapeRe = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/**
 * Fixtures a reply names: both team names appear in it as whole words (accents and
 * case ignored), in the order the reply first names them. Requiring both teams keeps
 * a club that plays twice in the window, or a city name, from matching on its own.
 * @template {{ home?: string | null, away?: string | null }} M
 * @param {unknown} text @param {M[]} matches @param {number} [max]
 * @returns {M[]}
 */
export function mentionedFixtures(text, matches, max = 4) {
  const t = fold(text)
  if (!t || !Array.isArray(matches)) return []
  const at = (/** @type {unknown} */ name) => {
    const n = fold(name).trim()
    if (n.length < 3) return -1
    const m = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, 'u').exec(t)
    return m ? m.index : -1
  }
  /** @type {Array<{ m: M, pos: number }>} */
  const hits = []
  for (const m of matches) {
    const h = at(m.home)
    const a = h < 0 ? -1 : at(m.away)
    if (h >= 0 && a >= 0) hits.push({ m, pos: Math.min(h, a) })
  }
  return hits.sort((x, y) => x.pos - y.pos).slice(0, max).map((x) => x.m)
}
