// AI assistant client: API calls and a tiny, safe text formatter for replies.
// Replies are rendered as React text nodes only — never as HTML.

export const ERROR_TEXT = {
  assistant_busy: 'The assistant is busy right now. Try again in a minute.',
  rate_limited: 'Too many questions in a short time. Wait a minute and try again.',
  assistant_timeout: 'The assistant took too long to answer. Try a shorter question.',
  assistant_unavailable: 'The assistant could not answer just now. Try again shortly.',
  assistant_not_configured: 'The assistant is not set up on this server.',
  invalid_request: 'That question could not be sent. Try rephrasing it.',
  offline: 'The assistant needs the live BetPredict API, which is not reachable right now.',
}

export const errorText = (code) => ERROR_TEXT[code] ?? ERROR_TEXT.assistant_unavailable

/** Whether the server has an assistant configured. Never throws. */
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
export async function askAssistant({ messages, date, focusId, slip, signal }) {
  let res
  try {
    res = await fetch('/api/assistant', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })), date, focusId, ...(slip ? { slip } : {}) }),
    })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw Object.assign(new Error('offline'), { code: 'offline' })
  }
  const type = res.headers.get('content-type') || ''
  const body = type.includes('json') ? await res.json().catch(() => null) : null
  if (!res.ok || !body?.reply) {
    const code = body?.error ?? (type.includes('json') ? 'assistant_unavailable' : 'offline')
    throw Object.assign(new Error(code), { code })
  }
  return body
}

/**
 * Split a reply into blocks: { type: 'p' | 'ul', lines }. Handles the subset the
 * model uses: paragraphs, "-"/"*"/"•" bullets and "1." numbered items.
 */
export function toBlocks(text) {
  const blocks = []
  for (const raw of String(text).split('\n')) {
    const line = raw.trim()
    if (!line) { blocks.push(null); continue }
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
