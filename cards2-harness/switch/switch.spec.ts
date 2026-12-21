import { expect, type Page, type Route, test } from '@playwright/test';
import path from 'path';

import { CARDS2_BANNED } from '../../src/components/cards2/copy';

// The runtime switches end to end: the real screen components, the real switch loader and Supabase client, and a
// made-up Supabase answered here. card_switches ON = cards v2 (+ the which-loan card); OFF = today's cards.
// Every card fits the phone (no sideways scroll), no picture is broken, and no banned word is on screen (text,
// alt and aria-label, EN + FIL). SWITCH_SHOTS=<dir> saves the pictures. Made-up user and numbers only.

type Mode = 'on' | 'off' | 'which-only';
const SWITCHES: Record<Mode, { cards_v2: boolean; which_loan_card: boolean }> = {
   on: { cards_v2: true, which_loan_card: true },
   off: { cards_v2: false, which_loan_card: false },
   'which-only': { cards_v2: false, which_loan_card: true }
};

const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString();
const DAY = 86_400_000;

/** What the made-up Supabase answers, per scenario. Anything not listed = null. */
function answers(scenario: string): Record<string, unknown> {
   const base: Record<string, unknown> = {
      my_limit_ceiling: { ceiling: 35, mode: 'step', source: 'sign_up' },
      my_limit_claims: { total: 0 },
      my_unseen_limit_spin: null,
      my_next_limit_spin: null
   };
   switch (scenario) {
      case 'claim':
         return {
            ...base,
            my_limit_ceiling: { ceiling: 60, mode: 'step', source: 'sign_up' },
            my_limit_claims: { total: 10, items: [{ what: 'step', amount: 10 }] },
            claim_limit_increase: { claimed: 10, new_limit: 35, remaining: 0 }
         };
      case 'claim-held':
         return {
            ...base,
            my_limit_ceiling: { ceiling: 60, mode: 'step', source: 'sign_up' },
            my_limit_claims: { total: 10, items: [{ what: 'step', amount: 10 }] },
            claim_limit_increase: { claimed: 0, remaining: 10, waiting: true, reason: 'hold' }
         };
      case 'spin-bonus':
         return {
            ...base,
            my_unseen_limit_spin: { id: 'spin-3', from_limit: 15, to_limit: 19, drawn: 3, bonus: 1, kind: null },
            mark_limit_spin_seen: true
         };
      case 'spin':
         return {
            ...base,
            my_unseen_limit_spin: { id: 'spin-1', from_limit: 15, to_limit: 18, drawn: 3, kind: null },
            mark_limit_spin_seen: true
         };
      case 'spin-lost':
         return {
            ...base,
            my_limit_ceiling: {
               ceiling: 35,
               mode: 'budget',
               source: 'sign_up',
               budget: 10,
               budget_left: 5,
               step: 5,
               prizes: [1, 2],
               notches: 2,
               notches_for: 5
            },
            my_unseen_limit_spin: { id: 'spin-2', from_limit: 25, to_limit: 25, drawn: 0, kind: 'early' },
            mark_limit_spin_seen: true
         };
      case 'resting':
         return { ...base, my_next_limit_spin: { unlocks_at: iso(3 * DAY) } };
      case 'paid-early':
         return { ...base, my_fee_discount: { enabled: true, available: true, earned_at: iso(-5_000), earned_amount: 1 } };
      case 'earn':
         return {
            ...base,
            get_my_invite_code: 'SAMPLE00000',
            get_my_interest_refunds: { isAffiliate: true, stamps: 3, bonusEvery: 10, bonusUsd: 20, rewardUsd: 2, friends: [] }
         };
      case 'at-top-steps':
         return { ...base, my_limit_ceiling: { ceiling: 60, mode: 'step', source: 'sign_up' }, my_limit_claims: { total: 0, banked: 2 } };
      default:
         return base;
   }
}

async function mockSupabase(page: Page, scenario: string, mode: Mode, switchDelayMs = 0) {
   const table = answers(scenario);
   let claimed = false;
   await page.route('https://mock-supabase.test/**', async (route: Route) => {
      const url = new URL(route.request().url());
      const rpc = url.pathname.match(/\/rest\/v1\/rpc\/([a-z_0-9]+)/)?.[1];
      let body: unknown = null;
      if (rpc === 'card_switches') {
         if (switchDelayMs) await new Promise((r) => setTimeout(r, switchDelayMs));
         body = SWITCHES[mode];
      } else if (rpc === 'claim_limit_increase') {
         claimed = true;
         body = table[rpc] ?? null;
      } else if (rpc === 'my_limit_claims' && claimed && scenario !== 'claim-held') {
         body = { total: 0 };
      } else if (rpc) {
         body = rpc in table ? table[rpc] : null;
      } else if (url.pathname.startsWith('/rest/v1/')) {
         body = [];
      } else if (url.pathname.startsWith('/auth/v1/')) {
         return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ message: 'no session (harness)' }) });
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
   });
   // Nothing leaves the machine: any other outside request is refused.
   await page.route(/^https?:\/\/(?!127\.0\.0\.1|mock-supabase\.test)/, (route) => route.abort());
}

async function open(page: Page, scenario: string, mode: Mode, lang: 'en' | 'fil' = 'en') {
   await mockSupabase(page, scenario, mode);
   const switched = page.waitForResponse((r) => r.url().includes('/rpc/card_switches'));
   await page.goto(`/?s=${scenario}&lang=${lang}`);
   await switched;
   await page.waitForLoadState('networkidle');
   await settle(page);
}

async function settle(page: Page) {
   await page.evaluate(() =>
      Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))))
   );
   // every card plays once when seen (the longest, at the top, about 4.5 s): shoot the end state
   await page.waitForTimeout(5_000);
}

/** Text, alt and aria-label a borrower can read inside the card. */
const readable = (page: Page, scenario: string) =>
   page.locator(`[data-h="${scenario}"]`).evaluate((el) => {
      const bits = [(el as HTMLElement).innerText];
      el.querySelectorAll('[alt],[aria-label]').forEach((n) => bits.push(n.getAttribute('alt') ?? '', n.getAttribute('aria-label') ?? ''));
      return bits.join(' \n ');
   });

const shotsDir = process.env.SWITCH_SHOTS;
async function shot(page: Page, project: string, mode: Mode, name: string) {
   if (!shotsDir) return;
   const primary = project === 'chromium-390';
   const dir = path.join(shotsDir, primary ? '' : path.join('more', project), mode === 'off' ? 'off' : '');
   await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true, animations: 'disabled' });
}

type Shot = { name: string; scenario: string; tap?: RegExp; cardsV2: boolean };
const SHOTS: Shot[] = [
   { name: '01-limit-grew-claim', scenario: 'claim', cardsV2: true },
   { name: '02-limit-grew-after-claim', scenario: 'claim', tap: /^(Claim|Kunin)/, cardsV2: true },
   { name: '02b-limit-grew-claim-held', scenario: 'claim-held', tap: /^(Claim|Kunin)/, cardsV2: true },
   { name: '03-spin-ready', scenario: 'spin', cardsV2: true },
   { name: '04-spin-landed', scenario: 'spin', tap: /^(Spin|I-spin)\b/, cardsV2: true },
   { name: '04b-spin-shark-bonus-landed', scenario: 'spin-bonus', tap: /^(Spin|I-spin)\b/, cardsV2: true },
   { name: '05-spin-lost-ready', scenario: 'spin-lost', cardsV2: true },
   { name: '06-spin-lost-landed', scenario: 'spin-lost', tap: /^(Spin|I-spin)\b/, cardsV2: true },
   { name: '07-spin-resting', scenario: 'resting', cardsV2: true },
   { name: '08-paid-early', scenario: 'paid-early', cardsV2: true },
   { name: '09-earn', scenario: 'earn', cardsV2: true },
   { name: '10-which-loan-grow', scenario: 'which-grow', cardsV2: true },
   { name: '11-which-loan-spin', scenario: 'which-spin', cardsV2: true },
   { name: '12-which-loan-top', scenario: 'which-top', cardsV2: true },
   { name: '13-at-the-top-steps', scenario: 'at-top-steps', cardsV2: true },
   { name: '14-at-the-top-flag', scenario: 'at-top-flag', cardsV2: true },
   { name: '15-fee-line', scenario: 'fee', cardsV2: true }
];

for (const mode of ['on', 'off'] as const) {
   test.describe(`switch ${mode}`, () => {
      for (const s of SHOTS) {
         test(s.name, async ({ page }, info) => {
            await open(page, s.scenario, mode);
            const card = page.locator(`[data-h="${s.scenario}"]`);
            const isWhich = s.scenario.startsWith('which-');
            if (mode === 'on') {
               await expect(card.locator('.c2').first()).toBeVisible();
            } else {
               await expect(card.locator('.c2')).toHaveCount(0);
               if (isWhich) await expect(card).toBeEmpty();
            }
            if (s.tap) {
               const button = card.getByRole('button', { name: s.tap }).first();
               await button.click();
               await settle(page);
            }
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            expect(overflow).toBeLessThanOrEqual(0);
            const broken = await page.evaluate(() => [...document.images].filter((img) => !img.naturalWidth).map((img) => img.src));
            expect(broken).toEqual([]);
            if (mode === 'on') {
               const words = await readable(page, s.scenario);
               for (const banned of CARDS2_BANNED) expect(words, `${s.name}: ${banned}`).not.toMatch(banned);
            }
            await shot(page, info.project.name, mode, s.name);
         });
      }
   });
}

test('which-loan switch alone: today’s which-loan card, no cards v2', async ({ page }, info) => {
   await open(page, 'which-grow', 'which-only');
   const card = page.locator('[data-h="which-grow"]');
   await expect(card).toContainText('Which loan do you want?');
   await expect(card.locator('.c2')).toHaveCount(0);
   await shot(page, info.project.name, 'on', '16-which-loan-switch-only');
});

test('Filipino: no banned word on any cards v2 card', async ({ page }) => {
   test.skip(test.info().project.name !== 'chromium-390', 'one browser is enough for words');
   test.setTimeout(240_000);
   for (const scenario of [...new Set(SHOTS.map((s) => s.scenario))]) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await open(page, scenario, 'on', 'fil');
      await expect(page.locator(`[data-h="${scenario}"] .c2`).first()).toBeVisible();
      const words = await readable(page, scenario);
      for (const banned of CARDS2_BANNED) expect(words, `${scenario}: ${banned}`).not.toMatch(banned);
   }
});

test('a late answer swaps the card in place (old look first, then cards v2)', async ({ page }) => {
   test.skip(!test.info().project.name.endsWith('390'), 'one size is enough');
   await mockSupabase(page, 'fee', 'on', 1_500);
   await page.goto('/?s=fee&lang=en');
   const line = page.locator('[data-h="fee"] [data-testid="fee-discount-line"]');
   await expect(line).toBeVisible();
   await expect(page.locator('[data-h="fee"] .c2')).toHaveCount(0);
   await expect(page.locator('[data-h="fee"] .c2 [data-testid="fee-discount-line"]')).toBeVisible({ timeout: 5_000 });
});
