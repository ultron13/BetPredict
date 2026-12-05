// Page-level error boundary: a rendering error in one page shows a message there, while
// the navigation, top bar and assistant keep working. App keys it by path, so moving to
// another page starts fresh.
import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('page_render_failed', error, info?.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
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
