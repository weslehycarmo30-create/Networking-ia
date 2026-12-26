import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { chunkFor } from './vite.chunks'

// GitHub Pages serves this repository's site at /Networking-ia/. The dev server keeps '/'.
// The Android app (mode 'android', OLIMPO-104) serves the files from its own root, so it uses '/'.
export default defineConfig(({ command, mode }) => ({
  base: command === 'build' && mode !== 'android' ? '/Networking-ia/' : '/',
  plugins: [react()],
  build: { rollupOptions: { output: { manualChunks: chunkFor } } },
}))
