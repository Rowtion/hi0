import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const repoRoot = resolve(import.meta.dirname, '..', '..');

export default defineConfig({
  resolve: {
    alias: {
      '@hi0/tokens.css': resolve(repoRoot, 'apps/space-console/src/styles/generated-tokens.css'),
    },
  },
  server: {
    fs: {
      allow: [repoRoot],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  plugins: [react()],
});
