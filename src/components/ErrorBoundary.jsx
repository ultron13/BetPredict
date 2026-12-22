// Page-level error boundary: a rendering error in one page shows a message there, while
// the navigation, top bar and assistant keep working. App keys it by path, so moving to
// another page starts fresh.
import { Component } from 'react'
import { logger } from '../../shared/logger.mjs'
import { reportClientError } from '../lib/clientErrors.js'

/**
 * A page's code could not be loaded (2026-12-13): after a deploy the previous bundle's files
 * are gone, so a tab opened before it fails to load a page it had not opened yet. Chrome,
 * Firefox and Safari word it differently; Vite's preload helper says "Unable to preload CSS".
 */
/** @param {unknown} error */
export const isChunkLoadError = (error) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError/i.test(`${errorText(error, 'name')} ${errorText(error, 'message')}`)

/** A text field of a thrown value, or '' (anything can be thrown). @param {unknown} error @param {'name' | 'message'} field */
const errorText = (error, field) => {
  const v = error && typeof error === 'object' ? /** @type {Record<string, unknown>} */ (error)[field] : undefined
  return typeof v === 'string' ? v : ''
}

/** @extends {Component<{ children?: import('react').ReactNode, onHome?: () => void }, { error: unknown }>} */
export default class ErrorBoundary extends Component {
  /** @param {{ children?: import('react').ReactNode, onHome?: () => void }} props */
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  /** @param {unknown} error */
  static getDerivedStateFromError(error) {
    return { error }
  }

  /** @param {unknown} error @param {import('react').ErrorInfo} info */
  componentDidCatch(error, info) {
    // One structured line (shared/logger.mjs), with the page, so a report can be matched to it.
    logger('error', 'page_render_failed', { error, page: typeof window !== 'undefined' ? window.location.pathname : null, componentStack: info?.componentStack ?? null })
    // And to the server log (POST /api/client-errors): a stale page's code after a deploy as 'chunk'.
    void reportClientError(isChunkLoadError(error) ? 'chunk' : 'render', error, { componentStack: info?.componentStack ?? null })
  }

  render() {
    if (!this.state.error) return this.props.children
    if (isChunkLoadError(this.state.error)) {
      return (
        <div className="state state--error" role="alert">
          <p className="state-title">BetPredict has been updated</p>
          <p className="state-body">This page is part of the new version. Reload to open it.</p>
          <p className="state-actions">
            <button type="button" className="btn" onClick={() => window.location.reload()}>Reload the page</button>
          </p>
        </div>
      )
    }
    return (
      <div className="state state--error" role="alert">
        <p className="state-title">This page could not be shown</p>
        <p className="state-body">Something in its data was not as expected. The other pages still work.</p>
        <p className="state-actions">
          <button type="button" className="btn" onClick={() => window.location.reload()}>Reload the page</button>{' '}
          {this.props.onHome && <button type="button" className="btn btn--ghost" onClick={this.props.onHome}>Go to overview</button>}
        </p>
      </div>
    )
  }
}
