import { copyFileSync, mkdirSync, renameSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const consoleRoot = import.meta.dirname;
const repoRoot = resolve(consoleRoot, '..', '..');
const outDir = resolve(repoRoot, 'packages/design-system/dist');

function publishDesignSystemAssets(): Plugin {
  return {
    name: 'hi0-design-system-assets',
    closeBundle() {
      const builtHtml = resolve(outDir, 'design-system.html');
      const indexHtml = resolve(outDir, 'index.html');
      if (existsSync(builtHtml)) {
        renameSync(builtHtml, indexHtml);
      }
      const copies: Array<[string, string]> = [
        [resolve(consoleRoot, 'public/favicon.svg'), resolve(outDir, 'favicon.svg')],
        [resolve(consoleRoot, 'public/brand.md'), resolve(outDir, 'brand.md')],
        [resolve(consoleRoot, 'public/brand.json'), resolve(outDir, 'brand.json')],
        [resolve(repoRoot, 'container/configs/hi0-app.css'), resolve(outDir, 'sdk/hi0-app.css')],
        [resolve(repoRoot, 'packages/design-system/tokens.json'), resolve(outDir, 'tokens.json')],
      ];
      for (const [src, dest] of copies) {
        if (!existsSync(src)) continue;
        mkdirSync(resolve(dest, '..'), { recursive: true });
        copyFileSync(src, dest);
      }
      const deployConfig = {
        cleanUrls: true,
        rewrites: [{ source: '/design-system', destination: '/index.html' }],
        headers: [
          {
            source: '/brand.md',
            headers: [
              { key: 'Content-Type', value: 'text/markdown; charset=utf-8' },
              { key: 'Access-Control-Allow-Origin', value: '*' },
            ],
          },
          {
            source: '/(brand|tokens).json',
            headers: [
              { key: 'Content-Type', value: 'application/json; charset=utf-8' },
              { key: 'Access-Control-Allow-Origin', value: '*' },
            ],
          },
          {
            source: '/sdk/hi0-app.css',
            headers: [
              { key: 'Content-Type', value: 'text/css; charset=utf-8' },
              { key: 'Access-Control-Allow-Origin', value: '*' },
            ],
          },
        ],
      };
      writeFileSync(resolve(outDir, 'vercel.json'), `${JSON.stringify(deployConfig, null, 2)}\n`, 'utf8');
    },
  };
}

export default defineConfig({
  root: consoleRoot,
  publicDir: false,
  resolve: {
    alias: { '@': resolve(consoleRoot, 'src') },
  },
  build: {
    outDir,
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: resolve(consoleRoot, 'design-system.html'),
    },
  },
  plugins: [react(), publishDesignSystemAssets()],
});
