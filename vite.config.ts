import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { chunkFor } from './vite.chunks'

// GitHub Pages serves this repository's site at /Networking-ia/. The dev server keeps '/'.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/Networking-ia/' : '/',
  plugins: [react()],
  build: { rollupOptions: { output: { manualChunks: chunkFor } } },
}))
