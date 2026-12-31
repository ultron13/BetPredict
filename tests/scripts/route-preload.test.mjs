// Route preloading (ENTERPRISE_PROGRESS.md, Phase 5, Core Web Vitals): a page opened directly
// starts downloading its lazy chunk with the HTML instead of after the main script has run.
import { readFileSync } from 'node:fs'
import { describe, it, expect, afterEach } from 'vitest'
import { runInNewContext } from 'node:vm'
import { pagePath, routeChunks, routePreloadScript, routePreload } from '../../scripts/lib/route-preload.mjs'
import { PAGE_PATHS } from '../../shared/pages.mjs'

const bundle = {
  'assets/index-a.js': { type: 'chunk', fileName: 'assets/index-a.js', isEntry: true, facadeModuleId: '/r/src/main.jsx', imports: [] },
  'assets/Analytics-b.js': { type: 'chunk', fileName: 'assets/Analytics-b.js', isDynamicEntry: true, facadeModuleId: '/r/src/pages/Analytics.jsx', imports: ['assets/index-a.js', 'assets/chart-c.js'] },
  'assets/ResponsibleGambling-d.js': { type: 'chunk', fileName: 'assets/ResponsibleGambling-d.js', isDynamicEntry: true, facadeModuleId: 'C:\\r\\src\\pages\\ResponsibleGambling.jsx' },
  'assets/value-e.js': { type: 'chunk', fileName: 'assets/value-e.js', isDynamicEntry: true, facadeModuleId: '/r/src/components/value.jsx' },
  'assets/Secret-f.js': { type: 'chunk', fileName: 'assets/Secret-f.js', isDynamicEntry: true, facadeModuleId: '/r/src/pages/Secret.jsx' },
  'assets/chart-c.js': { type: 'chunk', fileName: 'assets/chart-c.js', facadeModuleId: null, imports: [] },
  'assets/index.css': { type: 'asset', fileName: 'assets/index.css' },
}

describe('route preload', () => {
  it('maps page modules to their paths', () => {
    expect([pagePath('Sports'), pagePath('ResponsibleGambling'), pagePath('Overview')]).toEqual(['/sports', '/responsible-gambling', '/overview'])
  })

  it('lists each lazy page\'s chunk and its non-entry imports, for known paths only', () => {
    expect(routeChunks(bundle, ['/analytics', '/responsible-gambling'])).toEqual({
      '/analytics': ['/assets/Analytics-b.js', '/assets/chart-c.js'],
      '/responsible-gambling': ['/assets/ResponsibleGambling-d.js'],
    })
  })

  it('leaves out an import that is not in the build (a chunk that held only CSS)', () => {
    const page = { ...bundle['assets/Analytics-b.js'], imports: ['assets/cards-x.js', 'assets/chart-c.js'] }
    expect(routeChunks({ ...bundle, 'assets/Analytics-b.js': page }, ['/analytics'])['/analytics']).toEqual(['/assets/Analytics-b.js', '/assets/chart-c.js'])
  })

  describe('the emitted script', () => {
    const run = (pathname) => {
      const added = []
      const document = { createElement: () => ({}), head: { append: (l) => added.push({ rel: l.rel, href: l.href }) } }
      runInNewContext(routePreloadScript({ '/analytics': ['/assets/a.js', '/assets/b.js'] }), { window: { location: { pathname } }, document })
      return added
    }
    it('preloads the opened page\'s chunks, ignoring a trailing slash', () => {
      expect(run('/analytics/')).toEqual([{ rel: 'modulepreload', href: '/assets/a.js' }, { rel: 'modulepreload', href: '/assets/b.js' }])
    })
    it('does nothing on other pages', () => {
      expect(run('/')).toEqual([])
      expect(run('/nope')).toEqual([])
    })
  })

  describe('the Vite plugin', () => {
    /** The hooks as routePreload defines them: object hooks with a handler. */
    /** @type {{ apply?: unknown, transformIndexHtml: { handler: () => unknown }, generateBundle: { order?: string, handler: (this: object, ...args: unknown[]) => void } } | undefined} */
    let plugin
    afterEach(() => { plugin = undefined })
    it('emits the script and loads it from the page head, only in builds', () => {
      plugin = /** @type {NonNullable<typeof plugin>} */ (/** @type {unknown} */ (routePreload(['/analytics'])))
      expect(plugin.apply).toBe('build')
      expect(plugin.transformIndexHtml.handler()).toEqual([])
      const emitted = []
      expect(plugin.generateBundle.order).toBe('post') // after Vite removes the chunks that held only CSS
      plugin.generateBundle.handler.call({ emitFile: (f) => { emitted.push(f); return 'ref' }, getFileName: () => 'assets/route-preload-x.js' }, {}, bundle)
      expect(emitted[0].type).toBe('asset')
      expect(emitted[0].source).toContain('"/analytics":["/assets/Analytics-b.js","/assets/chart-c.js"]')
      expect(plugin.transformIndexHtml.handler()).toEqual([{ tag: 'script', attrs: { async: true, src: '/assets/route-preload-x.js' }, injectTo: 'head' }])
    })
  })
})

// Iteration 154: /numbers was first built from NumbersExplained.jsx, a name that matches no page path, so
// it was left out of the preload without a word.
describe('page file names', () => {
  it('every split page is named after its path, or it is never preloaded', () => {
    const app = readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8')
    const names = [...app.matchAll(/lazyPage\(\(\) => import\('\.\/pages\/([A-Za-z]+)\.jsx'\)/g)].map((m) => m[1] ?? '')
    expect(names).toContain('Numbers')
    // One file for the four legal pages.
    expect(names.filter((n) => n !== 'Legal' && !PAGE_PATHS.includes(pagePath(n)))).toEqual([])
  })
})
