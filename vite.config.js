/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { routePreload } from './scripts/lib/route-preload.mjs'
import { offlineWorker } from './scripts/lib/service-worker-plugin.mjs'
import { PAGE_PATHS } from './shared/pages.mjs'

// dist/404.html: the app shell, which Vercel serves with status 404 for any path that is not a
// page or a file (vercel.json rewrites only the page paths). The app then shows "Not found".
/** @returns {import('vite').Plugin} */
const notFoundPage = () => {
  let outDir = 'dist'
  return {
    name: 'betpredict-404-page',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir },
    closeBundle() { copyFileSync(join(outDir, 'index.html'), join(outDir, '404.html')) },
  }
}

export default defineConfig({
  plugins: [react(), notFoundPage(), routePreload(PAGE_PATHS), offlineWorker()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      // Forward API calls to the Node/Express server during development.
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          env: { HTTP_BACKOFF_MS: '1' },
          include: ['tests/{shared,scripts,server}/**/*.test.{js,mjs}'],
          // B-15: model fits and multi-request server flows take ~1 s alone but passed 5 s
          // inside the full parallel run on 4 cores (dixon-coles, admin, create-admin). A
          // wrong result still fails; only slowness is no longer reported as failure.
          testTimeout: 20_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'ui',
          environment: 'jsdom',
          // Kick-offs are shown in the viewer's time zone: fix it, so a run in Johannesburg
          // and one on CI (UTC) see the same times.
          env: { TZ: 'UTC' },
          include: ['tests/ui/**/*.test.{js,jsx}'],
          setupFiles: ['tests/ui/setup.js'],
          // Full-app renders under jsdom can exceed the 5 s default on a loaded machine; the
          // heaviest (large slates, many user-event steps) took ~15 s at load 5–6 on 4 cores.
          testTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{js,jsx}', 'shared/**/*.mjs', 'server/**/*.mjs', 'scripts/**/*.mjs'],
      // Process bootstraps only: they wire modules together and are exercised by the
      // production verification run (server start, pipeline run), not unit tests.
      exclude: ['src/main.jsx', 'server/index.mjs', 'tests/**'],
      reporter: ['text', 'json-summary', 'html'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
})
