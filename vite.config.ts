import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// `vite build --mode single` feeds scripts/single.mjs, which makes one HTML file that runs offline
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './', // works from any folder or sub-path
    resolve: { alias: single ? [{ find: /^\.\/spawn$/, replacement: at('./src/kernel/spawn.single.ts') }, { find: /^\.\/engine$/, replacement: at('./src/kernel/engine.single.ts') }] : [] },
    worker: { format: single ? 'iife' as const : 'es' as const },
    build: { target: 'es2022', chunkSizeWarningLimit: 1500, outDir: single ? 'dist-single' : 'dist', assetsInlineLimit: single ? 1e6 : 0, cssCodeSplit: !single },
    optimizeDeps: { exclude: ['replicad-opencascadejs'] },
  };
});
