// Minimal OpenRouter chat client shared by the API assistant and the pipeline.
// Never logs prompts, replies or the key.

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl:free'

/**
 * A chat message as OpenRouter takes it (OpenAI format); tool results and calls included.
 * @typedef {{ role: string, content?: string | null, tool_calls?: unknown[], tool_call_id?: string, name?: string }} ChatMessage
 * @typedef {{ id: string, name: string, arguments: string }} ToolCall
 * @typedef {{ text: string, model: string, tokens: number | null, truncated: boolean, toolCalls: ToolCall[] }} ChatResult
 * @typedef {(input: string, init: RequestInit) => Promise<Response>} FetchLike
 * @typedef {{
 *   apiKey: string, model?: string, messages: ChatMessage[], maxTokens?: number, temperature?: number,
 *   timeoutMs?: number, appUrl?: string | null, tools?: unknown[], toolChoice?: unknown, fetchImpl?: FetchLike,
 *   signal?: AbortSignal,
 * }} ChatOptions `signal` ends the call early: 'aborted', or 'timeout' when its reason is a TimeoutError
 */

/** @param {unknown} e */
const isAbort = (e) => typeof e === 'object' && e !== null && 'name' in e && e.name === 'AbortError'
/** The code for a failed request: the caller's signal first, then this call's own time limit. @param {unknown} e @param {AbortSignal | undefined} signal */
const failCode = (e, signal) => (signal?.aborted ? stopCode(signal) : isAbort(e) ? 'timeout' : 'network')
/** @param {AbortSignal} signal */
export const stopCode = (signal) => (signal.reason?.name === 'TimeoutError' ? 'timeout' : 'aborted')

export class OpenRouterError extends Error {
  /**
   * @param {string} code timeout | aborted | network | rate_limited | quota | upstream | empty
   * @param {{ status?: unknown, finish?: string | null }} [detail]
   */
  constructor(code, detail = {}) {
    super(code)
    this.code = code
    /** The HTTP or in-stream error status, when there was one. @type {unknown} */
    this.status = undefined
    /** Why an empty reply stopped (finish_reason). @type {string | null | undefined} */
    this.finish = undefined
    Object.assign(this, detail)
  }
}

/**
 * The code for an error OpenRouter returned: 'quota' when the account's free-model allowance
 * for the day is used up (live 2026-12-13: 50 a day, every model refused until midnight UTC,
 * which a retry or another model cannot help), 'rate_limited' for a short-term 429.
 */
/** @param {unknown} status @param {{ metadata?: { limit_source?: unknown }, message?: unknown } | null | undefined} error */
export function errorCode(status, error) {
  if (status !== 429) return 'upstream'
  const src = String(error?.metadata?.limit_source ?? '')
  return /daily/.test(src) || /per-day/.test(String(error?.message ?? '')) ? 'quota' : 'rate_limited'
}

/**
 * One chat completion. Resolves { text, model, tokens, truncated, toolCalls }.
 * Reasoning is kept short and not returned: only the answer is used. With `tools`,
 * the reply may be tool calls instead of text (`toolCalls`: [{ id, name, arguments }]).
 * @param {ChatOptions} opts
 * @returns {Promise<ChatResult>}
 */
export async function chat({
  apiKey, model = DEFAULT_MODEL, messages, maxTokens = 2500, temperature = 0.3,
  timeoutMs = 45_000, appUrl, tools, toolChoice, signal, fetchImpl = (input, init) => fetch(input, init),
}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  /** @type {Response} */
  let res
  try {
    res = await fetchImpl(OPENROUTER_URL, {
      method: 'POST',
      signal: signal ? AbortSignal.any([ctrl.signal, signal]) : ctrl.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Title': 'BetPredict',
        ...(appUrl ? { 'HTTP-Referer': appUrl } : {}),
      },
      body: JSON.stringify({ model, temperature, max_tokens: maxTokens, reasoning: { effort: 'low', exclude: true }, messages, ...(tools?.length ? { tools, ...(toolChoice ? { tool_choice: toolChoice } : {}) } : {}) }),
    })
  } catch (e) {
    clearTimeout(timer)
    throw new OpenRouterError(failCode(e, signal))
  }
  // The response body as OpenRouter documents it; every field is checked before use.
  /** @type {{ error?: { code?: unknown, metadata?: { limit_source?: unknown }, message?: unknown }, model?: string, usage?: { total_tokens?: number }, choices?: Array<{ finish_reason?: string, message?: { content?: unknown, tool_calls?: unknown } }> } | null} */
  let json = null
  try {
    json = await res.json()
  } catch (e) {
    // The time limit covers the body too; anything else is a non-JSON body.
    if (signal?.aborted || isAbort(e)) throw new OpenRouterError(failCode(e, signal))
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok || json?.error) {
    const status = res.ok ? json?.error?.code : res.status
    throw new OpenRouterError(errorCode(status, json?.error), { status })
  }
  const choice = json?.choices?.[0]
  const text = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : ''
  /** @type {Array<{ id?: unknown, type?: unknown, function: { name: string, arguments?: unknown } }>} */
  const rawCalls = (Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [])
    .filter((c) => c?.type === 'function' && typeof c.function?.name === 'string')
  const toolCalls = rawCalls
    .map((c) => ({ id: String(c.id ?? ''), name: c.function.name, arguments: typeof c.function.arguments === 'string' ? c.function.arguments : '{}' }))
  if (!text && !toolCalls.length) throw new OpenRouterError('empty', { finish: choice?.finish_reason ?? null })
  return { text, model: json?.model || model, tokens: json?.usage?.total_tokens ?? null, truncated: choice?.finish_reason === 'length', toolCalls }
}

/**
 * Streaming variant of chat(): same request and the same resolved shape, but text
 * arrives through onText(delta) as the model writes it. Tool calls are assembled
 * from their streamed fragments. An error object inside the stream is an upstream error.
 * @param {ChatOptions & { onText?: (delta: string) => void }} opts
 * @returns {Promise<ChatResult>}
 */
export async function chatStream({
  apiKey, model = DEFAULT_MODEL, messages, maxTokens = 2500, temperature = 0.3,
  timeoutMs = 45_000, appUrl, tools, toolChoice, onText, signal, fetchImpl = (input, init) => fetch(input, init),
}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    /** @type {Response} */
    let res
    try {
      res = await fetchImpl(OPENROUTER_URL, {
        method: 'POST',
        signal: signal ? AbortSignal.any([ctrl.signal, signal]) : ctrl.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'BetPredict',
          ...(appUrl ? { 'HTTP-Referer': appUrl } : {}),
        },
        body: JSON.stringify({ model, temperature, max_tokens: maxTokens, stream: true, reasoning: { effort: 'low', exclude: true }, messages, ...(tools?.length ? { tools, ...(toolChoice ? { tool_choice: toolChoice } : {}) } : {}) }),
      })
    } catch (e) {
      throw new OpenRouterError(failCode(e, signal))
    }
    if (!res.ok || !res.body) {
      let err = null
      try { err = (await res.json())?.error } catch { /* non-JSON body */ }
      throw new OpenRouterError(errorCode(res.status, err), { status: res.status })
    }

    let text = ''
    let served = model
    /** @type {number | null} */
    let tokens = null
    /** @type {string | null} */
    let finish = null
    /** @type {ToolCall[]} */
    const calls = []
    const decoder = new TextDecoder()
    let buf = ''
    const handle = (/** @type {string} */ line) => {
      if (!line.startsWith('data:')) return // comments (": OPENROUTER PROCESSING") and blank lines
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') return
      let json
      try { json = JSON.parse(payload) } catch { return }
      if (json.error) throw new OpenRouterError(errorCode(json.error.code, json.error), { status: json.error.code })
      if (json.model) served = json.model
      if (json.usage?.total_tokens != null) tokens = json.usage.total_tokens
      const choice = json.choices?.[0]
      if (!choice) return
      if (choice.finish_reason) finish = choice.finish_reason
      const delta = choice.delta ?? {}
      if (typeof delta.content === 'string' && delta.content) {
        text += delta.content
        onText?.(delta.content)
      }
      for (const tc of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
        const i = Number.isInteger(tc.index) ? tc.index : calls.length
        const c = (calls[i] ??= { id: '', name: '', arguments: '' })
        if (tc.id) c.id = String(tc.id)
        if (tc.function?.name) c.name += tc.function.name
        if (typeof tc.function?.arguments === 'string') c.arguments += tc.function.arguments
      }
    }
    const reader = res.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        let nl
        while ((nl = buf.indexOf('\n')) !== -1) {
          handle(buf.slice(0, nl).replace(/\r$/, ''))
          buf = buf.slice(nl + 1)
        }
      }
      if (buf) handle(buf)
    } catch (e) {
      if (e instanceof OpenRouterError) throw e
      throw new OpenRouterError(failCode(e, signal))
    }
    const toolCalls = calls.filter((c) => c && c.name).map((c) => ({ id: c.id, name: c.name, arguments: c.arguments || '{}' }))
    text = text.trim()
    if (!text && !toolCalls.length) throw new OpenRouterError('empty', { finish })
    return { text, model: served, tokens, truncated: finish === 'length', toolCalls }
  } finally {
    clearTimeout(timer)
  }
}
