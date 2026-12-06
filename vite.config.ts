import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // 开始界面显示的版本号（来自 package.json）
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5173, host: '127.0.0.1' },
  build: {
    chunkSizeWarningLimit: 1500,
    // the offline single-file build must not reference any external file (e.g. the arm model)
    assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096,
    // Normal builds have two pages: the game (index.html) and the furniture sample viewer (sample.html).
    // `--mode single` builds only the game, as one bundle, for scripts/make-single-file.mjs.
    rollupOptions: mode === 'single' ? {} : { input: { main: 'index.html', sample: 'sample.html' } },
  },
}));
