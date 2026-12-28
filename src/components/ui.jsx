// Small presentation primitives shared by every page.
import { createContext, useContext, useLayoutEffect, useRef } from 'react'
import { RefreshCw, TriangleAlert, Inbox, ExternalLink } from 'lucide-react'
import { ciText, nText, ratePct, pricedText } from '../lib/analytics.js'

export const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true }

/** @typedef {import('react').ReactNode} Node */

/**
 * Icon-only button with an accessible name and a visible tooltip on hover/focus.
 * @param {{ icon: import('lucide-react').LucideIcon, label: string, onClick?: (e: import('react').MouseEvent<HTMLElement>) => void, active?: boolean, className?: string }
 *   & Omit<import('react').ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>} props
 */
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

/**
 * External link rendered as an icon (or icon + text) that opens in a new tab.
 * @param {{ href?: string | null, label?: string, children?: Node, className?: string }} props
 */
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

/** @param {{ title?: Node, meta?: Node, actions?: Node, children?: Node, className?: string, id?: string }} props */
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

/**
 * A heading at the level of the section it is in: h2 under the page title, h3 inside a titled
 * panel (2026-12-13: a match's details used h4 and h3 under the page's h1, skipping levels).
 */
/** @param {{ className?: string, children?: Node }} props */
export function SectionHeading({ className, children }) {
  const H = useContext(HeadingLevel) === 3 ? 'h3' : 'h2'
  return <H className={className}>{children}</H>
}

/** What stands under a SectionHeading: its own headings are one level down. */
/** @param {{ children?: Node }} props */
export const UnderHeading = ({ children }) => <HeadingLevel.Provider value={3}>{children}</HeadingLevel.Provider>

/** @param {{ title: Node, children?: Node, action?: Node }} props */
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

/** @param {{ title?: string, error?: { details?: unknown[] } | null, onRetry?: () => void }} props */
export function ErrorState({ title = 'Data could not be loaded', error, onRetry }) {
  return (
    <div className="state state--error" role="alert">
      <TriangleAlert {...ICON} size={22} />
      <p className="state-title">{title}</p>
      <p className="state-body">
        {/* For visitors, not operators (live 2026-12-15 said "Check that the API server is running, or
            that the daily job has written public/data"): what happened and what they can do. */}
        BetPredict&apos;s data service did not respond{error?.details?.length ? ` (${error.details.length} attempts)` : ''}.
        This is usually brief: try again in a minute. <a href="/health">Service status</a> shows which part is down.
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

/**
 * Labelled figure: value, label, optional supporting line.
 * @param {{ label: Node, value: Node, note?: Node, tone?: string | null }} props
 */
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
/** @param {{ row?: { settled?: number, accuracy?: number | null, won?: number, lost?: number, ci?: [number, number] | null, priced?: import('../lib/analytics.js').RateRow['priced'] } | null }} props */
export function AccuracyText({ row }) {
  if (!row || !row.settled) return <span className="muted">No settled sample</span>
  return (
    <span>
      <strong className="num">{ratePct(row)}</strong> <span className="muted num">{nText(row.settled)}{ciText(row) && ` · ${ciText(row)}`}{pricedText(row) && ` · ${pricedText(row)}`}</span>
    </span>
  )
}

/**
 * A table's horizontal scroll box (2026-12-13: on a 390 px screen the Accumulators, Results and
 * Sources tables scrolled sideways inside boxes a keyboard could not reach, as they held no
 * link or button; WCAG 2.1.1). While its content is wider than the box it is a focusable region
 * named after its table, so the arrow keys scroll it; otherwise it is a plain box and adds no
 * Tab stop.
 */
/** @param {{ className?: string, label?: string, children?: Node }} props */
export function TableScroll({ className = 'table-scroll', label, children }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null))
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    // Faded at the right edge while there is more that way (UX review U7).
    const more = () => el.toggleAttribute('data-more', el.scrollWidth - el.clientWidth - el.scrollLeft > 1)
    el.addEventListener('scroll', more, { passive: true })
    const update = () => {
      const table = el.querySelector('table')
      // Its table's label or caption; else the heading of the panel it sits in (live 2026-12-13:
      // most tables have neither, and their regions were all named "Table").
      const heading = el.closest('section, .panel')?.querySelector('h2, h3')?.textContent?.trim()
      const name = label ?? table?.getAttribute('aria-label') ?? (table?.querySelector('caption')?.textContent?.trim() || null) ?? heading ?? 'Table'
      more()
      if (el.scrollWidth > el.clientWidth + 1) {
        el.setAttribute('tabindex', '0')
        el.setAttribute('role', 'region')
        el.setAttribute('aria-label', `${name} (scrolls sideways)`)
      } else {
        el.removeAttribute('tabindex')
        el.removeAttribute('role')
        el.removeAttribute('aria-label')
      }
    }
    update()
    const off = () => el.removeEventListener('scroll', more)
    if (typeof ResizeObserver === 'undefined') return off
    const ro = new ResizeObserver(update)
    ro.observe(el)
    const table = el.querySelector('table')
    if (table) ro.observe(table)
    return () => { off(); ro.disconnect() }
  }, [label])
  return <div ref={ref} className={className}>{children}</div>
}
