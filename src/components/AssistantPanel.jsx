// The AI assistant: a companion panel beside the board (a resizable bottom sheet
// on small screens). It answers about the slate on screen, and about the match
// the user last expanded.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X, Send, RotateCcw, Maximize2, Minimize2, Sparkles, Calculator, Undo2, History, Copy, Save, ArrowRight } from 'lucide-react'
import { IconButton, ICON } from './ui.jsx'
import { useAssistant } from '../hooks/useAssistant.js'
import { toBlocks, toInline, errorText, stepText, mentionedFixtures } from '../lib/assistant.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { useSlipContext } from '../hooks/useSlip.js'
import { slipSummary, legOdds } from '../../shared/slip.mjs'
import { slipText, INDEPENDENCE_NOTE } from '../../shared/selections.mjs'
import { oneIn } from '../../shared/accumulators.mjs'
import { fmtProb } from '../lib/format.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { RgLink } from './rg.jsx'
import { useAuth } from '../hooks/useAuth.js'
import ConversationHistory from './ConversationHistory.jsx'

export { AssistantFocusContext } from '../lib/assistantFocus.js'

/**
 * @typedef {import('../../shared/slip.mjs').SlipLeg} SlipLeg
 * @typedef {{ legs: SlipLeg[], stake?: number | null, currency?: string }} AssistantSlip the accumulator after a reply
 * @typedef {import('../lib/matches.js').ViewMatch} ViewMatch
 */

/** @param {{ line: string }} props */
function Inline({ line }) {
  return toInline(line).map((tok, i) => {
    if (tok.t === 'strong') return <strong key={i}>{tok.v}</strong>
    if (tok.t === 'cite') return <cite key={i} className="ai-cite">{tok.v}</cite>
    if (tok.t === 'inference') return <em key={i} className="ai-inference">Inference:</em>
    return <span key={i}>{tok.v}</span>
  })
}

/** @param {{ text: unknown }} props */
export function Reply({ text }) {
  return toBlocks(text).map((b, i) =>
    b.type === 'ul'
      ? <ul key={i}>{b.lines.map((l, j) => <li key={j}><Inline line={l} /></li>)}</ul>
      : <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Inline line={l} /></span>)}</p>,
  )
}

/** @param {number} n @param {string | undefined} c */
const money = (n, c) => `${c || ''}${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** @param {AssistantSlip | null | undefined} a @param {AssistantSlip | null | undefined} b */
const sameLegs = (a, b) => Boolean(a && b) && a?.legs.length === b?.legs.length && Boolean(a?.legs.every((l, i) => l.key === b?.legs[i]?.key))

/**
 * The accumulator the assistant produced, as it was after that reply. Copy copies this
 * version; Save saves the builder's accumulator, so it is offered only while that is
 * still this version (same legs, in order).
 */
/**
 * @param {{ slip: AssistantSlip, latest?: boolean, onUndo?: () => void, onOpenBuilder?: () => void,
 *   current?: AssistantSlip | null, onSave?: (() => unknown) | null }} props
 */
export function SlipCard({ slip, latest, onUndo, onOpenBuilder, current, onSave }) {
  const fmtOdds = useFmtOdds()
  const sum = slipSummary(slip)
  const [note, setNote] = useState('')
  const cardRef = useRef(/** @type {HTMLElement | null} */ (null))
  const focusAfter = useFocusAfter()
  /** The button goes when nothing is left to undo. */
  const undo = (/** @type {import('react').MouseEvent<HTMLElement>} */ e) => {
    const button = e.currentTarget
    focusAfter(() => (button.isConnected ? null : cardRef.current))
    onUndo?.()
  }
  const canSave = onSave != null && sum.legs > 0 && sameLegs(slip, current)
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(slipText(slip, { currency: slip.currency, fmtOdds }))
      setNote('Copied the selections.')
    } catch {
      setNote('Copying is not available in this browser.')
    }
  }
  return (
    <section ref={cardRef} className="chat-slip" aria-label="Accumulator from the assistant">
      <p className="chat-slip-head"><Calculator {...ICON} size={14} /> <strong>{sum.legs}-selection accumulator</strong></p>
      {sum.legs > 0 ? (
        <>
          <ol className="chat-slip-legs">
            {slip.legs.map((l) => (
              <li key={l.key}>
                <span>{l.home} v {l.away}: <span className="muted">{l.market}</span> {String(l.pick ?? '')}</span>
                <span className="num">{fmtOdds(legOdds(l))} · {fmtProb(l.prob)}</span>
              </li>
            ))}
          </ol>
          <p className="chat-slip-sum num">
            Odds {sum.combinedOdds != null ? fmtOdds(sum.combinedOdds) : '—'}
            {sum.returns != null && sum.stake != null && <> · {money(sum.stake, slip.currency)} returns {money(sum.returns, slip.currency)}</>}
            {sum.chance != null && <> · {oneIn(sum.chance)} ({sum.riskBand})</>}
          </p>
          {sum.warnings.some((w) => w.code === 'estimated_prices') && <p className="chat-slip-note">Prices are model or estimated fair prices, not bookmaker odds.</p>}
          {sum.warnings.some((w) => w.code === 'same_match') && <p className="chat-slip-note">Some selections share a match, so they win or lose together more often than the odds suggest.</p>}
          <p className="chat-slip-note">{INDEPENDENCE_NOTE}</p>
        </>
      ) : <p className="muted">The accumulator is empty.</p>}
      <div className="chat-slip-actions">
        {onOpenBuilder && <button type="button" className="btn" onClick={onOpenBuilder}><Calculator {...ICON} size={14} /> Open builder</button>}
        {sum.legs > 0 && <button type="button" className="btn btn--ghost" onClick={copy}><Copy {...ICON} size={14} /> Copy</button>}
        {canSave && <button type="button" className="btn btn--ghost" onClick={() => setNote(onSave?.() ? 'Saved to your accumulators.' : 'Nothing to save.')}><Save {...ICON} size={14} /> Save</button>}
        {latest && onUndo && <button type="button" className="btn btn--ghost" onClick={undo}><Undo2 {...ICON} size={14} /> Undo this change</button>}
      </div>
      <p className="chat-slip-status" role="status">{note}</p>
    </section>
  )
}

/** Fixtures a reply names, each linking to its row on the Predictions page. */
/** @param {{ matches: ViewMatch[], onOpenMatch?: (m: ViewMatch) => void }} props */
export function FixtureCards({ matches, onOpenMatch }) {
  if (!matches.length) return null
  return (
    <ul className="chat-fixtures" aria-label="Fixtures in this answer">
      {matches.map((m) => (
        <li key={`${m.sportKey}:${m.id}`} className="chat-fixture">
          <span className="chat-fixture-teams"><strong>{m.home} v {m.away}</strong></span>
          <span className="chat-fixture-meta">
            {[m.league || m.sportName, m.time ? [m.kickoffDay, m.time].filter(Boolean).join(' ') : m.kickoff, m.headline ? `Top pick: ${String(m.headline.pick ?? '')}` : 'No prediction'].filter(Boolean).join(' · ')}
          </span>
          {onOpenMatch && (
            <button type="button" className="btn btn--ghost chat-fixture-open" onClick={() => onOpenMatch(m)} aria-label={`Show ${m.home} v ${m.away} in predictions`}>
              Show in predictions <ArrowRight {...ICON} size={14} />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * @param {{ open: boolean, onClose: () => void, date?: string, focus?: import('../lib/assistantFocus.js').FocusMatch | null,
 *   onClearFocus?: () => void, onOpenBuilder?: () => void, matches?: ViewMatch[],
 *   onOpenMatch?: (m: ViewMatch) => void, quotaUntil?: string | null }} props
 */
export default function AssistantPanel({ open, onClose, date, focus, onClearFocus, onOpenBuilder, matches = [], onOpenMatch, quotaUntil = null }) {
  const slipApi = useSlipContext()
  const slipRef = useRef(slipApi?.slip)
  useEffect(() => { slipRef.current = slipApi?.slip }, [slipApi?.slip])
  const getSlip = useCallback(() => {
    const s = slipRef.current
    return s ? { legs: s.legs, stake: s.stake, currency: s.currency } : undefined
  }, [])
  const applySlip = slipApi?.applySlip
  const reloadSaved = slipApi?.reloadSaved
  const onActions = useCallback((/** @type {unknown[]} */ actions) => {
    if (actions.some((a) => Boolean(a) && typeof a === 'object' && /** @type {{ ok?: unknown }} */ (a).ok && /** @type {{ tool?: unknown }} */ (a).tool === 'save_accumulator')) reloadSaved?.()
  }, [reloadSaved])
  const user = useAuth()?.user ?? null
  const { messages, pending, error, steps, draft: answerDraft, send, retry, stop, reset, open: openConversation, loading, conversationId } = useAssistant({ getSlip, onSlip: applySlip, onActions, user })
  const [history, setHistory] = useState(false)
  const showHistory = history && Boolean(user)
  const lastSlipAt = messages.findLastIndex((m) => m.slip)
  const [draft, setDraft] = useState('')
  const [tall, setTall] = useState(false)
  const inputRef = useRef(/** @type {HTMLTextAreaElement | null} */ (null))
  const logRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const opts = { date, focusId: focus?.id }

  // Focus goes to the input on open, and back to what opened the panel on close (live
  // 2026-12-14: closing it left focus on <body>). Not if the user has moved focus elsewhere.
  // Focus moves in before the panel is painted, so an Escape right away closes it (iteration 129).
  const openerRef = useRef(/** @type {Element | null} */ (null))
  useLayoutEffect(() => {
    if (!open) return
    openerRef.current = document.activeElement
    inputRef.current?.focus()
  }, [open])
  useEffect(() => {
    if (!open) return undefined
    return () => {
      const opener = openerRef.current
      const lost = !document.activeElement || document.activeElement === document.body
      if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [open])
  // Closing the panel only hides it, so the answer is ended here (iteration 93).
  useEffect(() => { if (!open) stop() }, [open, stop])
  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, pending, error])

  if (!open) return null

  const submit = (text = draft) => {
    if (!text.trim() || pending) return
    send(text, opts)
    setDraft('')
  }
  const suggestions = [
    focus && `Summarise the predictions for ${focus.home} v ${focus.away}`,
    slipApi && 'Build a 2-selection football accumulator and show its chance',
    (slipApi?.slip.legs.length ?? 0) > 0 && 'Remove the weakest selection from my accumulator',
    'Where do the expert sources disagree today?',
    'Which source has the best track record, and over how many picks?',
  ].filter((s) => typeof s === 'string')

  return (
    <aside
      className={`assistant ${tall ? 'is-tall' : ''}`}
      aria-label="AI assistant"
      onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
    >
      <header className="assistant-head">
        <Sparkles {...ICON} />
        <h2>AI assistant</h2>
        <div className="assistant-tools">
          {user && <IconButton icon={History} label={showHistory ? 'Back to the conversation' : 'Conversation history'} active={showHistory} aria-pressed={showHistory} onClick={() => setHistory((h) => !h)} />}
          {messages.length > 0 && <IconButton icon={RotateCcw} label="New conversation" onClick={() => { reset(); setHistory(false) }} />}
          <IconButton icon={tall ? Minimize2 : Maximize2} label={tall ? 'Shrink panel' : 'Expand panel'} className="assistant-size" onClick={() => setTall((t) => !t)} />
          <IconButton icon={X} label="Close assistant" onClick={onClose} />
        </div>
      </header>

      <p className="assistant-disclaimer">
        AI answers drawn from BetPredict's data. It can be wrong, cannot guarantee any result and does not give betting
        instructions. Do not type personal details: questions go to an outside AI service, which may keep them. 18+. <RgLink>Responsible gambling</RgLink>.
      </p>

      {focus && (
        <p className="assistant-focus">
          <span>Asking about <strong>{focus.home} v {focus.away}</strong></span>
          <IconButton icon={X} label="Stop asking about this match" onClick={onClearFocus} />
        </p>
      )}

      {showHistory && (
        <div className="assistant-log">
          <ConversationHistory
            activeId={conversationId}
            onOpen={(id) => { setHistory(false); openConversation(id) }}
            onDeleted={(id) => { if (id === conversationId) reset() }}
          />
        </div>
      )}
      <div className="assistant-log" ref={logRef} role="log" aria-live="polite" aria-busy={pending || loading} hidden={showHistory}>
        {loading && <p className="history-note" role="status">Opening the conversation…</p>}
        {messages.length === 0 && !loading && (
          <div className="assistant-empty">
            <p>Ask about today's fixtures, where sources agree or disagree, or a source's track record.</p>
            {user && <p className="muted">Conversations are saved to your account; open them again from the history.</p>}
            <ul className="assistant-suggest">
              {suggestions.map((s) => (
                <li key={s}><button type="button" className="btn btn--ghost" onClick={() => submit(s)}>{s}</button></li>
              ))}
            </ul>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`msg msg--${m.role}`}>
            <span className="sr-only">{m.role === 'user' ? 'You:' : 'Assistant:'}</span>
            {m.role === 'user' ? <p>{m.content}</p> : <Reply text={m.content} />}
            {m.slip ? (
              <SlipCard
                // The reply's accumulator, as the server sent it (useAssistant keeps it as received).
                slip={/** @type {AssistantSlip} */ (m.slip)}
                latest={i === lastSlipAt && slipApi?.canUndo}
                onUndo={slipApi?.undo}
                onOpenBuilder={onOpenBuilder}
                current={i === lastSlipAt ? slipApi?.slip : null}
                onSave={slipApi?.save ? () => slipApi.save() : null}
              />
            ) : null}
            {m.role === 'assistant' && !m.slip && <FixtureCards matches={mentionedFixtures(m.content, matches)} onOpenMatch={onOpenMatch} />}
            {m.truncated ? <p className="msg-note">The answer was cut short. Ask a narrower question for the rest.</p> : null}
          </div>
        ))}
        {pending && (
          <div className="msg msg--pending" role="status">
            <p>{answerDraft ? 'Writing the answer…' : steps.length ? 'Working on it…' : 'Checking the matches…'}</p>
            {steps.length > 0 && (
              <ol className="assistant-steps" aria-label="Steps so far">
                {steps.map((s, i) => (
                  <li key={i} className={s.ok ? 'is-ok' : 'is-failed'}>
                    <span aria-hidden="true">{s.ok ? '✓' : '✕'}</span> {stepText(String(s.tool))}{s.ok ? '' : ' (not possible)'}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
        {pending && answerDraft && (
          // The streamed draft is visual only; the finished reply is announced once.
          <div className="msg msg--assistant msg--streaming" aria-hidden="true">
            <Reply text={answerDraft} />
          </div>
        )}
        {quotaUntil && !error && (
          // Said before a question is typed (2026-12-14: only an answer to one said so).
          <div className="msg msg--error" role="status">
            <p>{errorText('assistant_quota')}</p>
          </div>
        )}
        {error && (
          <div className="msg msg--error" role="alert">
            <p>{errorText(error)}</p>
            {messages.at(-1)?.role === 'user' && error !== 'assistant_not_configured' && (
              <button type="button" className="btn" onClick={() => retry(opts)}>Try again</button>
            )}
          </div>
        )}
      </div>

      <form className="assistant-form" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <label htmlFor="assistant-input" className="sr-only">Ask the assistant</label>
        <textarea
          id="assistant-input"
          ref={inputRef}
          rows={2}
          maxLength={2000}
          value={draft}
          placeholder={quotaUntil ? 'Available again after midnight UTC' : 'Ask about these matches…'}
          disabled={Boolean(quotaUntil)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
        />
        <button type="submit" className="icon-btn assistant-send" aria-label="Send question" data-tip="Send" disabled={pending || !draft.trim() || Boolean(quotaUntil)}>
          <Send {...ICON} />
        </button>
      </form>
    </aside>
  )
}
