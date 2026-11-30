import { defineConfig, devices } from '@playwright/test';

// Cards v2 harness pass: chromium + webkit at 320×568, 375×667 and 390×844. Headless.
// pnpm exec playwright test -c cards2-harness/playwright.config.ts
const sizes = [
   { name: '320', viewport: { width: 320, height: 568 } },
   { name: '375', viewport: { width: 375, height: 667 } },
   { name: '390', viewport: { width: 390, height: 844 } }
];

export default defineConfig({
   testDir: '.',
   testMatch: /cards2\.spec\.ts$/,
   timeout: 60_000,
   workers: 4,
   outputDir: process.env.CARDS2_OUT ?? '../test-results/cards2',
   use: { baseURL: 'http://127.0.0.1:4317', hasTouch: true },
   webServer: {
      command: 'pnpm exec vite --config cards2-harness/vite.config.ts',
      cwd: '..',
      url: 'http://127.0.0.1:4317',
      reuseExistingServer: false,
      timeout: 60_000
   },
   projects: sizes.flatMap((size) => [
      { name: `chromium-${size.name}`, use: { ...devices['Desktop Chrome'], viewport: size.viewport } },
      { name: `webkit-${size.name}`, use: { ...devices['Desktop Safari'], viewport: size.viewport } }
   ])
});
