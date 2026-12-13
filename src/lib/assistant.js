// AI assistant client: API calls and a tiny, safe text formatter for replies.
// Replies are rendered as React text nodes only — never as HTML.

export const ERROR_TEXT = {
  assistant_busy: 'The assistant is busy right now. Try again in a minute.',
  assistant_quota: 'The assistant has used today\'s free allowance of questions. It is available again after midnight UTC.',
  rate_limited: 'Too many questions in a short time. Wait a minute and try again.',
  assistant_timeout: 'The assistant took too long to answer. Try a shorter question.',
  assistant_unavailable: 'The assistant could not answer just now. Try again shortly.',
  assistant_not_configured: 'The assistant is not set up on this server.',
  invalid_request: 'That question could not be sent. Try rephrasing it.',
  offline: 'The assistant needs the live BetPredict API, which is not reachable right now.',
  history_unavailable: 'Your conversation history could not be loaded right now.',
  conversation_not_found: 'That conversation was deleted. Try again to ask it in a new conversation.',
  unauthenticated: 'You were signed out. Try again to continue without saving the conversation.',
}

/** The next midnight UTC in the viewer's clock ("02:00"), when the free allowance resets. */
export function quotaResetText(now = new Date(), timeZone) {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return next.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) })
}

export const errorText = (code, now = new Date(), timeZone) => (code === 'assistant_quota'
  ? `The assistant has used today's free allowance of questions. It is available again from ${quotaResetText(now, timeZone)} (midnight UTC).`
  : ERROR_TEXT[code] ?? ERROR_TEXT.assistant_unavailable)

/** What the assistant is doing, for each tool it can run (shown while it works). */
export const STEP_TEXT = {
  find_selections: 'Searching selections on the slate',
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
export const stepText = (tool) => STEP_TEXT[tool] ?? 'Working'

/**
 * Whether the server has an assistant configured. Never throws.
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function assistantStatus({ signal } = {}) {
  try {
    const res = await fetch('/api/assistant', { signal, cache: 'no-store', headers: { Accept: 'application/json' } })
    const type = res.headers.get('content-type') || ''
    if (!res.ok || !type.includes('json')) return { configured: false }
    return await res.json()
  } catch {
    return { configured: false }
  }
}

/**
 * Ask a question. Sends only role + text for each turn, plus the user's current slip
 * so the assistant can change it. Resolves { reply, slip?, actions? } or rejects with err.code set.
 */
export async function askAssistant({ messages, date, focusId, slip, conversationId, signal, onStep, onDelta }) {
  let res
  try {
    res = await fetch('/api/assistant', {
      method: 'POST',
      signal,
      // Ask for a stream only when this browser can read one; otherwise plain JSON (AI-STREAM-03).
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BetPredict', Accept: onStep && canStream() ? 'text/event-stream, application/json' : 'application/json' },
      body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })), date, focusId, ...(slip ? { slip } : {}), ...(conversationId ? { conversationId } : {}) }),
    })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw Object.assign(new Error('offline'), { code: 'offline' })
  }
  const type = res.headers.get('content-type') || ''
  if (res.ok && type.includes('text/event-stream')) {
    // No readable body (some browsers and proxies): read the whole event stream at once.
    return readEvents(res.body ? bodyChunks(res.body) : wholeText(res), onStep, onDelta)
  }
  const body = type.includes('json') ? await res.json().catch(() => null) : null
  if (!res.ok || !body?.reply) {
    const code = body?.error ?? (type.includes('json') ? 'assistant_unavailable' : 'offline')
    throw Object.assign(new Error(code), { code })
  }
  return body
}

const fail = (code) => Object.assign(new Error(code), { code })

/** Whether this browser can read a response as a stream. */
export const canStream = () => typeof ReadableStream !== 'undefined' && typeof TextDecoder !== 'undefined'

/** Text chunks of a response body as they arrive. */
async function* bodyChunks(stream) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  for (;;) {
    let chunk
    try {
      chunk = await reader.read()
    } catch (e) {
      if (e.name === 'AbortError') throw e
      throw fail('assistant_unavailable')
    }
    if (chunk.done) return
    yield decoder.decode(chunk.value, { stream: true })
  }
}
/** The whole response text as one chunk. */
async function* wholeText(res) {
  try {
    yield await res.text()
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw fail('assistant_unavailable')
  }
}

/** Parse Server-Sent Events: "delta" → onDelta, "step" → onStep; "done" resolves; "error" rejects. */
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
      let data = null
      try { data = raw ? JSON.parse(raw) : null } catch { /* ignore a malformed event */ }
      if (event === 'delta' && typeof data?.text === 'string') onDelta?.(data)
      else if (event === 'step' && data) onStep?.(data)
      else if (event === 'done' && data?.reply) return data
      else if (event === 'error') throw fail(data?.error ?? 'assistant_unavailable')
    }
  }
  // The stream ended without an answer (connection dropped).
  throw fail('assistant_unavailable')
}

/**
 * Split a reply into blocks: { type: 'p' | 'ul', lines }. Handles the subset the
 * model uses: paragraphs, "-"/"*"/"•" bullets and "1." numbered items.
 */
export function toBlocks(text) {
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
  return blocks.filter(Boolean)
}

/**
 * Split one line into inline tokens: { t: 'text' | 'strong' | 'cite' | 'inference', v }.
 * "[Source]" citations and "Inference:" markers are surfaced so the UI can show
 * which statements are sourced and which are the model's own reasoning.
 */
export function toInline(line) {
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

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/**
 * Fixtures a reply names: both team names appear in it as whole words (accents and
 * case ignored), in the order the reply first names them. Requiring both teams keeps
 * a club that plays twice in the window, or a city name, from matching on its own.
 */
export function mentionedFixtures(text, matches, max = 4) {
  const t = fold(text)
  if (!t || !Array.isArray(matches)) return []
  const at = (name) => {
    const n = fold(name).trim()
    if (n.length < 3) return -1
    const m = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, 'u').exec(t)
    return m ? m.index : -1
  }
  const hits = []
  for (const m of matches) {
    const h = at(m.home)
    const a = h < 0 ? -1 : at(m.away)
    if (h >= 0 && a >= 0) hits.push({ m, pos: Math.min(h, a) })
  }
  return hits.sort((x, y) => x.pos - y.pos).slice(0, max).map((x) => x.m)
}
