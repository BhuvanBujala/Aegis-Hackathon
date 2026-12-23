import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  base: './',
  plugins: [react()],
  // three.js is one lazy file, loaded after the page's words
  build: { chunkSizeWarningLimit: 600, rollupOptions: { input: { home: page('index.html'), app: page('app/index.html') } } },
  test: { environment: 'jsdom', globals: true },
})
