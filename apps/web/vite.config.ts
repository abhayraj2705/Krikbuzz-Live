import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Writes /asset-list.json: the files the build put in /assets, lazy chunks and fonts included, which
 * index.html alone does not name. The service worker saves them all, so the app opens with no network.
 */
function assetList(): Plugin {
  return {
    name: 'krikbuzz-asset-list',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle)
        .filter((file) => file.startsWith('assets/'))
        // Fonts: only the Latin woff2 files. Every browser that runs the app reads woff2, and other scripts
        // still load online, where the service worker keeps them once used.
        .filter((file) => !/\.(woff2?|ttf)$/.test(file) || (file.endsWith('.woff2') && file.includes('-latin-') && !file.includes('-latin-ext-')))
        .map((file) => `/${file}`)
        .sort();
      this.emitFile({ type: 'asset', fileName: 'asset-list.json', source: JSON.stringify(assets) });
    },
  };
}

// In development, /api and /ws go to the local Compose stack, so the app runs on one origin as in production.
const backend = process.env.VITE_BACKEND ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react(), tailwindcss(), assetList()],
  server: {
    proxy: {
      '/api': backend,
      '/ws': { target: backend, ws: true },
    },
  },
  test: {
    name: 'web',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
