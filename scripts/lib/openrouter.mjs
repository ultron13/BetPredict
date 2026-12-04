// Minimal OpenRouter chat client shared by the API assistant and the pipeline.
// Never logs prompts, replies or the key.

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl:free'

export class OpenRouterError extends Error {
  /** code: timeout | network | rate_limited | upstream | empty */
  constructor(code, detail = {}) {
    super(code)
    this.code = code
    Object.assign(this, detail)
  }
}

/**
 * One chat completion. Resolves { text, model, tokens, truncated, toolCalls }.
 * Reasoning is kept short and not returned: only the answer is used. With `tools`,
 * the reply may be tool calls instead of text (`toolCalls`: [{ id, name, arguments }]).
 */
export async function chat({
  apiKey, model = DEFAULT_MODEL, messages, maxTokens = 2500, temperature = 0.3,
  timeoutMs = 45_000, appUrl, tools, toolChoice, fetchImpl = (...a) => fetch(...a),
}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res
  try {
    res = await fetchImpl(OPENROUTER_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Title': 'BetPredict',
        ...(appUrl ? { 'HTTP-Referer': appUrl } : {}),
      },
      body: JSON.stringify({ model, temperature, max_tokens: maxTokens, reasoning: { effort: 'low', exclude: true }, messages, ...(tools?.length ? { tools, ...(toolChoice ? { tool_choice: toolChoice } : {}) } : {}) }),
    })
  } catch (e) {
    throw new OpenRouterError(e.name === 'AbortError' ? 'timeout' : 'network')
  } finally {
    clearTimeout(timer)
  }
  let json = null
  try { json = await res.json() } catch { /* non-JSON body */ }
  if (!res.ok || json?.error) {
    const status = res.ok ? json.error.code : res.status
    throw new OpenRouterError(status === 429 ? 'rate_limited' : 'upstream', { status })
  }
  const choice = json?.choices?.[0]
  const text = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : ''
  const toolCalls = (Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [])
    .filter((c) => c?.type === 'function' && typeof c.function?.name === 'string')
    .map((c) => ({ id: String(c.id ?? ''), name: c.function.name, arguments: typeof c.function.arguments === 'string' ? c.function.arguments : '{}' }))
  if (!text && !toolCalls.length) throw new OpenRouterError('empty', { finish: choice?.finish_reason ?? null })
  return { text, model: json.model || model, tokens: json.usage?.total_tokens ?? null, truncated: choice.finish_reason === 'length', toolCalls }
}
