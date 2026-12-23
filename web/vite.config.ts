import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { rollupOptions: { input: { home: page('index.html'), investigation: page('investigation/index.html') } } },
  test: { environment: 'jsdom', globals: true },
})
