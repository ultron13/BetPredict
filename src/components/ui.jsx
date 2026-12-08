// Small presentation primitives shared by every page.
import { createContext, useContext } from 'react'
import { RefreshCw, TriangleAlert, Inbox, ExternalLink } from 'lucide-react'
import { ciText, nText } from '../lib/analytics.js'

export const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true }

/** Icon-only button with an accessible name and a visible tooltip on hover/focus. */
export function IconButton({ icon: Icon, label, onClick, active, className = '', ...rest }) {
  return (
    <button
      type="button"
      className={`icon-btn ${active ? 'is-active' : ''} ${className}`}
      aria-label={label}
      data-tip={label}
      onClick={onClick}
      {...rest}
    >
      <Icon {...ICON} />
    </button>
  )
}

/** External link rendered as an icon (or icon + text) that opens in a new tab. */
export function ExternalAnchor({ href, label, children, className = '' }) {
  if (!href || href === '#') return null
  return (
    <a className={`ext-link ${className}`} href={href} target="_blank" rel="noreferrer noopener" aria-label={children ? undefined : label} data-tip={children ? undefined : label}>
      {children}
      <ExternalLink {...ICON} size={14} />
    </a>
  )
}

// The heading level for a title inside the current section: 2 under a page's h1, 3 inside a
// titled panel (whose own title is an h2).
const HeadingLevel = createContext(2)

export function Panel({ title, meta, actions, children, className = '', id }) {
  return (
    <section className={`panel ${className}`} aria-labelledby={id}>
      {(title || actions) && (
        <header className="panel-head">
          <div>
            {title && <h2 id={id} className="panel-title">{title}</h2>}
            {meta && <p className="panel-meta">{meta}</p>}
          </div>
          {actions && <div className="panel-actions">{actions}</div>}
        </header>
      )}
      {title ? <HeadingLevel.Provider value={3}>{children}</HeadingLevel.Provider> : children}
    </section>
  )
}

export function EmptyState({ title, children, action }) {
  const H = useContext(HeadingLevel) === 3 ? 'h3' : 'h2'
  return (
    <div className="state state--empty" role="status">
      <Inbox {...ICON} size={22} />
      <H className="state-title">{title}</H>
      {children && <p className="state-body">{children}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ title = 'Data could not be loaded', error, onRetry }) {
  return (
    <div className="state state--error" role="alert">
      <TriangleAlert {...ICON} size={22} />
      <p className="state-title">{title}</p>
      <p className="state-body">
        Neither the live API nor the static snapshot responded{error?.details?.length ? ` (${error.details.length} attempts)` : ''}.
        Check that the API server is running, or that the daily job has written <code>public/data</code>.
      </p>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          <RefreshCw {...ICON} size={14} /> Try again
        </button>
      )}
    </div>
  )
}

export function LoadingSkeleton({ rows = 6, label = 'Loading' }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton-row" />)}
    </div>
  )
}

/** Labelled figure: value, label, optional supporting line. */
export function Figure({ label, value, note, tone }) {
  return (
    <div className={`figure ${tone ? `figure--${tone}` : ''}`}>
      <dt className="figure-label">{label}</dt>
      <dd className="figure-value">{value}</dd>
      {note && <dd className="figure-note">{note}</dd>}
    </div>
  )
}

/** Sample-size aware accuracy text: "61.5% n = 39 · 95% CI 46–76%" or "No settled sample". */
export function AccuracyText({ row }) {
  if (!row || !row.settled) return <span className="muted">No settled sample</span>
  return (
    <span>
      <strong className="num">{row.accuracy}%</strong> <span className="muted num">{nText(row.settled)}{ciText(row) && ` · ${ciText(row)}`}</span>
    </span>
  )
}
