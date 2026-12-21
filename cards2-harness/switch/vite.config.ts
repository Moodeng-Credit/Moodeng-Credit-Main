import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

// Runtime switch harness (not part of the app build). No VITE_CARDS_V2 / VITE_WHICH_LOAN_CARD_ENABLED here: the
// look comes only from the card_switches answer. Supabase points at a made-up host Playwright answers.
// Run from the repo root: vite --config cards2-harness/switch/vite.config.ts
export default defineConfig({
   root: __dirname,
   publicDir: path.resolve(__dirname, '../../public'),
   plugins: [react()],
   envDir: __dirname,
   define: {
      'import.meta.env.VITE_CARDS_V2': JSON.stringify(''),
      'import.meta.env.VITE_WHICH_LOAN_CARD_ENABLED': JSON.stringify(''),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://mock-supabase.test'),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('sb_publishable_harness_only')
   },
   css: { postcss: path.resolve(__dirname, '../..') },
   resolve: {
      alias: [
         { find: /^@\/i18n$/, replacement: path.resolve(__dirname, '../i18nStub.ts') },
         { find: '@', replacement: path.resolve(__dirname, '../../src') }
      ]
   },
   server: { port: 4318, strictPort: true, host: '127.0.0.1' }
});
