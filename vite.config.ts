import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readServerConfig } from './src/services/server-config'
import { chunkFor } from './vite.chunks'

// GitHub Pages serves this repository's site at /Networking-ia/. The dev server keeps '/'.
// The Android app (mode 'android', OLIMPO-104) serves the files from its own root, so it uses '/'.
export default defineConfig(({ command, mode }) => ({
  base: command === 'build' && mode !== 'android' ? '/Networking-ia/' : '/',
  plugins: [react()],
  // OLIMPO-112: null in the demo, and then the build leaves the server code out (docs/SERVIDOR.md).
  define: { __OLIMPO_SERVER__: JSON.stringify(readServerConfig(loadEnv(mode, '.', 'OLIMPO_'))) },
  build: { rollupOptions: { output: { manualChunks: chunkFor } } },
}))
