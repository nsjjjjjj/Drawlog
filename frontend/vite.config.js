import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    // Screens import "#data". `vite --mode mock` swaps in the in-memory version.
    alias: { '#data': fileURLToPath(new URL(`./src/data/${mode === 'mock' ? 'mock' : 'index'}.js`, import.meta.url)) },
  },
}));
