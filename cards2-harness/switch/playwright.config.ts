import { defineConfig, devices } from '@playwright/test';

// Runtime switch pass: chromium + webkit at 390×844 (DPR 3) and 320×568. Headless, sound off.
// pnpm exec playwright test -c cards2-harness/switch/playwright.config.ts
// SWITCH_SHOTS=<dir> saves one picture per card and state (switch on) and the same with it off under <dir>/off.
const chromium = { ...devices['Desktop Chrome'], launchOptions: { args: ['--mute-audio'] } };
const webkit = { ...devices['Desktop Safari'] };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 };
const small = { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 };

export default defineConfig({
   testDir: '.',
   testMatch: /switch\.spec\.ts$/,
   timeout: 120_000,
   // the painted cards at DPR 3 plus the dev server's first compile starve 4 browsers at once: 2 is reliable
   workers: 2,
   outputDir: process.env.SWITCH_OUT ?? '../../test-results/cards2-switch',
   use: { baseURL: 'http://127.0.0.1:4318', hasTouch: true, headless: true },
   webServer: {
      command: 'pnpm exec vite --config cards2-harness/switch/vite.config.ts',
      cwd: '../..',
      url: 'http://127.0.0.1:4318',
      reuseExistingServer: false,
      timeout: 60_000
   },
   projects: [
      { name: 'chromium-390', use: { ...chromium, ...phone } },
      { name: 'chromium-320', use: { ...chromium, ...small } },
      { name: 'webkit-390', use: { ...webkit, ...phone } },
      { name: 'webkit-320', use: { ...webkit, ...small } }
   ]
});
