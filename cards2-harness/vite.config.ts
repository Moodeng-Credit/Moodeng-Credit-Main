import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

// Cards v2 harness (not part of the app build): the presentational cards with made-up props, for the
// Playwright pass at phone sizes. Run from the repo root: vite --config cards2-harness/vite.config.ts
export default defineConfig({
   root: __dirname,
   publicDir: path.resolve(__dirname, '../public'),
   plugins: [react()],
   define: { 'import.meta.env.VITE_CARDS_V2': JSON.stringify('true') },
   css: { postcss: path.resolve(__dirname, '..') },
   resolve: {
      alias: [
         { find: /^@\/i18n$/, replacement: path.resolve(__dirname, 'i18nStub.ts') },
         { find: '@', replacement: path.resolve(__dirname, '../src') }
      ]
   },
   server: { port: 4317, strictPort: true, host: '127.0.0.1' }
});
