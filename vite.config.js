import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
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
