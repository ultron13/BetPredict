// Live 2026-12-15: a shared link showed no title, text or image (no Open Graph tags), and a phone's
// "Add to Home Screen" found no icon (/apple-touch-icon.png answered 404).
import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'

const root = process.cwd()
const png = async (name) => {
  const b = await readFile(`${root}/public/${name}`)
  expect(b.subarray(1, 4).toString()).toBe('PNG')
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
}
const meta = (html, attr, key) => new RegExp(`<meta ${attr}="${key}" content="([^"]+)"`).exec(html)?.[1]

describe('link previews and the home-screen icon', () => {
  it('index.html carries the Open Graph and Twitter tags, with absolute URLs', async () => {
    const html = await readFile(`${root}/index.html`, 'utf8')
    expect(meta(html, 'property', 'og:title')).toMatch(/BetPredict/)
    expect(meta(html, 'property', 'og:description')).toMatch(/18\+/)
    expect(meta(html, 'property', 'og:image')).toBe('https://betpredict-xi.vercel.app/og-image.png')
    expect(meta(html, 'property', 'og:url')).toMatch(/^https:\/\//)
    expect(meta(html, 'name', 'twitter:card')).toBe('summary_large_image')
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />')
    expect(html.match(/<meta name="theme-color"/g)).toHaveLength(2)
  })
  it('the images exist at the sizes the tags state', async () => {
    expect(await png('og-image.png')).toEqual({ w: 1200, h: 630 })
    expect(await png('apple-touch-icon.png')).toEqual({ w: 180, h: 180 })
  })
})
