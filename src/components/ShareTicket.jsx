// "Share link" on a BetPredict accumulator (iteration 156): the phone's own share sheet where there
// is one, else the link is copied.
import { useState } from 'react'
import { Check, Share2 } from 'lucide-react'
import { ICON } from './ui.jsx'
import { sharePath, shareTitle } from '../../shared/share.mjs'

/** @param {{ ticket: import('../../shared/share.mjs').SharedTicket }} props */
export default function ShareTicket({ ticket }) {
  const [msg, setMsg] = useState('')
  const url = new URL(sharePath(ticket), window.location.origin).href
  const share = async () => {
    // A desktop's share window is slower than a copied link.
    if (typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches) {
      try { await navigator.share({ title: shareTitle(ticket), url }); return } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return // closed without sharing
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      setMsg('Link copied')
    } catch { setMsg('Copying is not available here. The link is:') }
  }
  const done = msg === 'Link copied'
  return (
    <>
      <button type="button" className="btn" onClick={share}>{done ? <Check {...ICON} /> : <Share2 {...ICON} />} {done ? 'Link copied' : 'Share link'}</button>
      <span className="sr-only" role="status">{msg}</span>
      {msg && !done && <span className="acca-note">{msg} <a href={url}>{url}</a></span>}
    </>
  )
}
