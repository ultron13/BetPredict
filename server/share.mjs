// GET /share: the page behind an accumulator's share link (shared/share.mjs). A chat app reads its
// title and picture; a browser runs /share.js, which opens the ticket. It reads nothing from the
// database, so a preview costs little and cannot show a prediction to someone on a break.
import { SHARE_TEXT, readShare, sharePath, sharedAppPath, shareTitle } from '../shared/share.mjs'

const esc = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** @param {import('../shared/share.mjs').SharedTicket} ticket @param {string} siteUrl */
export function sharePage(ticket, siteUrl) {
  const at = (/** @type {string} */ path) => esc(new URL(path, siteUrl).href)
  const title = esc(shareTitle(ticket))
  const text = esc(SHARE_TEXT)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<meta name="description" content="${text}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BetPredict">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${text}">
<meta property="og:url" content="${at(sharePath(ticket))}">
<meta property="og:image" content="${at('/og-image.png')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script src="/share.js" defer></script>
</head>
<body>
<h1>${title}</h1>
<p>${text}</p>
<p><a id="open" href="${esc(sharedAppPath(ticket))}">Open the accumulator</a></p>
</body>
</html>
`
}

/** @param {{ siteUrl: string }} options @returns {import('express').RequestHandler} */
export const shareRoute = ({ siteUrl }) => (req, res) => {
  const ticket = readShare(req.query)
  // A damaged link still leads somewhere useful.
  if (!ticket) return res.set('Cache-Control', 'no-store').redirect(302, '/accumulators')
  res.set('Cache-Control', 'public, max-age=3600').type('html').send(sharePage(ticket, siteUrl))
}
