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
})
