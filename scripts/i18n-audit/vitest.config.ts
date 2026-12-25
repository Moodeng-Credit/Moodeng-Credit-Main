import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Only for scripts/i18n-audit: the normal `pnpm test` never runs these files.
export default defineConfig({
   resolve: { alias: { '@': path.resolve(__dirname, '../../src') } },
   test: {
      environment: 'node',
      include: ['scripts/i18n-audit/*.test.ts'],
      root: path.resolve(__dirname, '../..')
   }
});
