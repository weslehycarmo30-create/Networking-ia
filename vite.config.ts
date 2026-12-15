import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages serves this repository's site at /Networking-ia/. The dev server keeps '/'.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/Networking-ia/' : '/',
  plugins: [react()],
}))
