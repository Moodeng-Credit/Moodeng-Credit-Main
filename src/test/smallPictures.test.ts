import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Big PNG pictures got a small WebP copy, drawn at the same size. Two things must stay true: every picture a page asks
// for is there, and the PNGs that emails, link previews and notifications point at are still there too.
const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const inPublic = (path: string) => resolve(root, 'public', path.replace(/^\//, ''));
const picturesIn = (path: string) => [...new Set(read(path).match(/(?<![\w.])\/[\w./-]+\.(?:png|webp|jpe?g)(?=['"?)])/g) ?? [])];

const APP_SCREENS = [
   'src/app/auth/verify-code/page.tsx',
   'src/app/auth/confirm/page.tsx',
   'src/app/auth-success/page.tsx',
   'src/app/forgot-password/page.tsx',
   'src/app/reset-password/page.tsx',
   'src/app/creator/page.tsx',
   'src/app/screen/page.tsx',
   'src/app/account-restricted/page.tsx',
   'src/components/OpenInBrowserPrompt.tsx',
   'src/components/MenuGuide.tsx',
   'src/components/BrandedVideo.tsx',
   'src/components/aboutYou/AboutYouStep.tsx',
   'src/components/aboutYou/HouseholdPledgeStep.tsx',
   'src/components/feeDiscount/FeeDiscountLine.tsx',
   'src/components/invite/InviteCodeStep.tsx',
   'src/components/privacy/PrivacyConsentCard.tsx',
   'src/views/account/AccountSettings.tsx',
   'src/views/dashboard/RequestBoard.tsx',
   'src/views/dashboard/components/LoanRequestModal.tsx',
   'src/views/dashboard/components/WalletLastStep.tsx',
   'src/views/indonesia/steps/WaltStep.tsx',
   'src/views/indonesia/ui.tsx',
   'src/views/onboarding/ConnectBeforeKyc.tsx',
   'src/views/onboarding/ConnectWallet.tsx',
   'src/views/onboarding/WalletFaceCheck.tsx',
   'src/views/repay/DirectRepay.tsx',
   'src/views/withdraw/Withdraw.tsx',
   'public/landing/open-in-browser.js'
];

const LANDING_PAGES = ['index', 'old-mobile', 'how-it-works', 'how-to-repay', 'how-to-cash-out', 'credit-levels', 'for-lenders', 'about'];
/** What the page itself draws; not comments, link previews, or the phone page's block that phones hide (never downloaded). */
const drawnBy = (html: string) =>
   [...html.replace(/<!--[\s\S]*?-->|<section class="sec-honesty"[\s\S]*?<\/section>/g, '').matchAll(/<img\b[^>]*?\bsrc="(\/[^"?]+)/g)].map(
      (match) => match[1]
   );

describe('small pictures', () => {
   it.each(APP_SCREENS)('%s asks only for pictures that exist and are under 100 KB', (path) => {
      const pictures = picturesIn(path);
      expect(pictures.length).toBeGreaterThan(0);
      for (const picture of pictures) {
         expect(existsSync(inPublic(picture)), picture).toBe(true);
         expect(statSync(inPublic(picture)).size, picture).toBeLessThan(100_000);
      }
   });

   it.each(LANDING_PAGES.map((name) => `public/landing/${name}.html`))(
      '%s draws only pictures that exist, screenshots and icons under 300 KB',
      (path) => {
         const pictures = drawnBy(read(path));
         expect(pictures.length).toBeGreaterThan(0);
         for (const picture of pictures) {
            expect(existsSync(inPublic(picture)), picture).toBe(true);
            if (!/\.jpe?g$/.test(picture)) expect(statSync(inPublic(picture)).size, picture).toBeLessThan(300_000);
         }
      }
   );

   it('the tab icon is a small file; shared links keep the big logo', () => {
      const html = read('index.html');
      const icon = /<link rel="icon"[^>]*href="([^"]+)"/.exec(html)?.[1] ?? '';
      expect(statSync(inPublic(icon)).size).toBeLessThan(10_000);
      expect(html).toContain('property="og:image" content="https://moodeng.app/brand/moodeng-logo.png"');
   });

   it('the PNGs that others link to stay: emails, link previews, notifications', () => {
      const linked = [
         ...picturesIn('scripts/update-supabase-auth-email-templates.mjs'),
         '/hippos/hippo-purple-envelope-email.png', // loan emails (supabase/functions/_shared/loanNotifications.ts)
         '/moodenglogo.png', // public/sw.js
         '/landing/assets/credit-levels/earned-progress.png', // og:image of /credit-levels and two articles
         '/brand/moodeng-logo.png' // og:image and the company's logo for search engines
      ];
      for (const picture of linked) expect(existsSync(inPublic(picture)), picture).toBe(true);
   });
});
