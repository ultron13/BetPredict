// S-11: WCAG 2.2 SC 2.5.8 Target Size (Minimum), Level AA, measured in the browser
// (https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html, read 2026-12-11).
// A pointer target passes when it is at least 24 × 24 CSS px, or meets an exception:
//   - spacing: a 24 px circle centred on its bounding box crosses no other target, and no
//     other undersized target's circle;
//   - inline: it sits in a sentence (an inline element among other text in its block);
//   - user agent control: a native control whose size the author has not changed (not
//     detected here; none is exempted);
//   - equivalent and essential: not used, so not detected.
// Visually hidden controls (1 × 1 px, clipped) are not pointer targets: their <label> is.

/** Runs in the page: the visible targets that fail, as `tag "name" W×H`. */
export function targetSizeFailures(page) {
  return page.evaluate(() => {
    const MIN = 24
    const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=checkbox], [role=switch]'
    const visible = (e) => {
      const s = getComputedStyle(e)
      if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false
      const r = e.getBoundingClientRect()
      return r.width > 1 && r.height > 1 && !e.closest('[aria-hidden="true"], [inert]')
    }
    const targets = [...document.querySelectorAll(sel)].filter(visible).map((e) => ({ e, r: e.getBoundingClientRect() }))
    const small = targets.filter(({ r }) => r.width < MIN || r.height < MIN)
    // Inline: rendered inline, and its block holds text beyond its own.
    const block = (e) => { let p = e.parentElement; while (p && getComputedStyle(p).display.startsWith('inline')) p = p.parentElement; return p }
    const inline = (e) => {
      if (!getComputedStyle(e).display.startsWith('inline') || getComputedStyle(e).display === 'inline-flex') return false
      const b = block(e)
      return Boolean(b) && b.textContent.replace(/\s+/g, ' ').trim().length > e.textContent.replace(/\s+/g, ' ').trim().length + 3
    }
    const centre = (/** @type {DOMRect} */ r) => /** @type {[number, number]} */ ([r.left + r.width / 2, r.top + r.height / 2])
    // Distance from a point to a rectangle (0 inside it).
    const dist = ([x, y], r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))
    const failures = []
    for (const t of small) {
      if (inline(t.e)) continue
      const c = centre(t.r)
      const crowded = targets.some((o) => o.e !== t.e && !o.e.contains(t.e) && !t.e.contains(o.e) && (
        dist(c, o.r) < MIN / 2 || // the circle crosses another target
        (small.includes(o) && Math.hypot(c[0] - centre(o.r)[0], c[1] - centre(o.r)[1]) < MIN))) // or another small target's circle
      if (!crowded) continue
      const name = (t.e.getAttribute('aria-label') || t.e.textContent || t.e.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 40)
      failures.push(`${location.pathname} ${t.e.tagName.toLowerCase()} "${name}" ${Math.round(t.r.width)}×${Math.round(t.r.height)}`)
    }
    return [...new Set(failures)]
  })
}
