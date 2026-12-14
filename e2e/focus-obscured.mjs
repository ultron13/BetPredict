// WCAG 2.2 SC 2.4.11 (Focus Not Obscured, Minimum): a control reached with the keyboard must
// not be entirely hidden by something else on the page, such as the sticky top bar or the
// assistant sheet. Presses `key` up to `presses` times and returns each focused control
// whose every probe point (centre and the four inset corners) is covered by another element.
export async function obscuredFocus(page, { key = 'Tab', presses = 60, within = null } = {}) {
  const hidden = []
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(key)
    const name = await page.evaluate((sel) => {
      const a = document.activeElement
      if (!a || a === document.body) return null
      if (sel && !a.closest(sel)) return null
      const e = a.getBoundingClientRect()
      if (!e.width || !e.height) return null
      const pts = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]
      const seen = pts.some(([fx, fy]) => {
        const x = e.left + e.width * fx, y = e.top + e.height * fy
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false
        const t = document.elementFromPoint(x, y)
        return !!t && (a.contains(t) || t.contains(a))
      })
      return seen ? null : (a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 50)
    }, within)
    if (name) hidden.push(name)
  }
  return [...new Set(hidden)]
}
