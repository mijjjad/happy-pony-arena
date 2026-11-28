import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Build stamp.
 *
 * The thing the owner actually runs is the packaged desktop app, which loads
 * this site from his machine. When two AIs ship in parallel, the fastest way to
 * answer "am I looking at the newest UI or a stale build?" is to print the
 * version + build time in the footer. Version still comes from the repo's
 * package.json, which the release side owns — this only reads it.
 */
import pkg from '../package.json';

const builtAt = new Date().toISOString();

export default defineConfig({
  plugins: [react()],
  define: {
    __HPA_VERSION__: JSON.stringify(pkg.version),
    __HPA_BUILT_AT__: JSON.stringify(builtAt)
  },
  server: {
    port: 27312,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
