import { createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { screenCoverage as filipinoCoverage } from '@/i18n/coverage/fil';
import { LIMIT_NOTICE_QUERY_KEY } from '@/lib/ladderGate';
import { getAccountFaqsForLocale } from '@/views/account/data/accountFaqs';
import CreditLevelingGuide from '@/views/creditLevelingGuide/CreditLevelingGuide';
import { getHelpTopics } from '@/views/help/helpTopics';
import { getFaqsForLocale } from '@/views/support/data/faqs';
import { getGuidesForLocale } from '@/views/support/data/guides';
import HowCreditLevelsWork from '@/views/support/HowCreditLevelsWork';

// Release fix 2026-11-30 (switches-off review V4, V5): while the LADDER GATE is closed the server runs staging's
// rules ($15 start, +$10 levels, pay in the 2nd half), so every page a borrower reads must say what today's
// website says. Static pages cannot read the gate: they ship staging's bytes tonight, and the release's versions
// wait in docs/ladder-gate-open/. In-app copy picks staging's wording until src/lib/ladderGate.ts says open.

const REPO = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(REPO, path), 'utf8');
const sha256 = (path: string) =>
   createHash('sha256')
      .update(readFileSync(join(REPO, path)))
      .digest('hex');

describe('static pages: staging bytes tonight, the release versions kept for the open gate', () => {
   it('/credit-levels keeps the $15 → $25 → $35 → $45 table and no "7 days" rule', () => {
      const html = read('public/landing/credit-levels.html');
      expect(html).toContain('<h2 id="loan-lab-title">Your current limit is $15.</h2>');
      expect(html).toContain('<li class="is-current"><span>Level 1</span><strong>$15</strong><small>Start here</small></li>');
      expect(html).toContain('<li><span>Level 2</span><strong>$25</strong>');
      expect(html).toContain('<li><span>Level 3</span><strong>$35</strong>');
      expect(html).toContain('<li><span>Level 4</span><strong>$45</strong>');
      expect(html).not.toMatch(/7 days|Two ways to borrow/);
      const js = read('public/landing/credit-levels.js');
      expect(js).toContain("limit: 'Still $15'");
      expect(js).toContain("title: 'A full-limit loan can unlock $25.'");
      expect(js).not.toContain('7 days');
   });

   it('the phone home page FAQ answer is staging\'s ("step by step")', () => {
      const html = read('public/landing/old-mobile.html');
      expect(html).toContain(
         '<p class="a">Starting small is how trust gets built on both sides. Each loan you repay on time can raise your limit, <b>step by step</b>.</p>'
      );
      expect(html).not.toContain('little by little');
   });

   it('the Messenger "how to borrow" cards are staging\'s exact images ("Ask for your first $15")', () => {
      // sha256 of `git show origin/staging:public/cards/how-to-borrow-{en,fil}.png` (staging 147c78503).
      expect(sha256('public/cards/how-to-borrow-en.png')).toBe('d3c4d1a8918cd6d543f3554791a6a18d8bcb9ecb1ad40d288f0ed4f2de01184f');
      expect(sha256('public/cards/how-to-borrow-fil.png')).toBe('2cff83d560fafcdb6554f793af3372d4607af8ecaadfd6e3eb2ef753c45b94c5');
   });

   it('the release versions wait in docs/ladder-gate-open/ (published when the gate opens)', () => {
      const open = 'docs/ladder-gate-open/public';
      for (const file of [
         'landing/credit-levels.html',
         'landing/credit-levels.js',
         'landing/old-mobile.html',
         'cards/how-to-borrow-en.png',
         'cards/how-to-borrow-fil.png'
      ])
         expect(existsSync(join(REPO, open, file)), file).toBe(true);
      expect(read(`${open}/landing/credit-levels.html`)).toContain('at least 7 days after you get the loan');
      expect(read(`${open}/landing/old-mobile.html`)).toContain('<b>little by little</b>');
      expect(sha256(`${open}/cards/how-to-borrow-en.png`)).not.toBe(sha256('public/cards/how-to-borrow-en.png'));
   });
});

describe("in-app copy: staging's wording while the gate is closed (the default), the release's once open", () => {
   it('Account FAQ: the "$15, then $25, then $35" sentence in fil / id / th / vi', () => {
      const staging: Record<string, string> = {
         fil: 'Bawat hakbang ay dagdag na $10: $15, tapos $25, tapos $35, at tuloy-tuloy.',
         id: 'Setiap langkah menambah $10: $15, lalu $25, lalu $35, dan seterusnya.',
         th: 'แต่ละขั้นเพิ่มขึ้น $10: $15 แล้ว $25 แล้ว $35',
         vi: 'Mỗi bậc cộng thêm $10: $15, rồi $25, rồi $35, và cứ thế tiếp tục.'
      };
      for (const [locale, sentence] of Object.entries(staging)) {
         const closed = JSON.stringify(getAccountFaqsForLocale(locale, false));
         const open = JSON.stringify(getAccountFaqsForLocale(locale, false, true));
         expect(closed, locale).toContain(sentence);
         expect(open, locale).not.toContain(sentence);
      }
   });

   it('help topics, FAQs and guides: "$15" start and no "7 days" or lucky try while closed', () => {
      const closed = JSON.stringify([
         getHelpTopics(),
         ...['en', 'fil', 'id', 'th', 'vi'].flatMap((locale) => [getFaqsForLocale(locale), getGuidesForLocale(locale)])
      ]);
      expect(closed).not.toMatch(/7 days|7 araw|lucky try/);
      expect(closed).toContain('Start at $15 and grow as you repay');
      expect(closed).toContain('You start at Level 1 with a $15 limit.');
      expect(closed).toContain('Everyone starts at Level 1 with a $15 limit.');
      expect(closed).toContain('in the 2nd half of the loan');
      const open = JSON.stringify([getHelpTopics(true), getFaqsForLocale('en', true), getGuidesForLocale('en', true)]);
      expect(open).toContain('at least 7 days after you get it');
      expect(open).not.toContain('Start at $15 and grow as you repay');
   });

   const render = (element: ReturnType<typeof createElement>, live: boolean) => {
      const client = new QueryClient();
      // The gate as src/lib/ladderGate.ts reads it: the ladder body of my_limit_notice always sends "late".
      if (live) client.setQueryData(LIMIT_NOTICE_QUERY_KEY, { show: false, late: false });
      // The gate is only read for a signed-in user (signed out = closed, no call): a minimal store with a user.
      const store = { getState: () => ({ auth: { user: { id: live ? 'u1' : '' } } }), subscribe: () => () => undefined, dispatch: (a: unknown) => a };
      return renderToStaticMarkup(
         createElement(
            Provider,
            { store: store as never },
            createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, element))
         )
      );
   };

   it("/learn/how-credit-levels-work renders staging's page while closed (also signed out)", () => {
      const html = render(createElement(HowCreditLevelsWork, { variant: 'public' }), false);
      expect(html).toContain('Everyone starts at $15');
      expect(html).toContain('Why does the limit start at only $15?');
      expect(html).not.toMatch(/7 days|Your first limit is small/);
   });

   it("/credit-leveling-guide renders staging's $15 → $25 → $35 → $45 while closed, the new page once open", () => {
      const closed = render(createElement(CreditLevelingGuide), false);
      expect(closed).toContain('$25');
      expect(closed).toContain('$45');
      expect(closed).toContain('…and $10 more for each level after that.');
      const open = render(createElement(CreditLevelingGuide), true);
      expect(open).toContain('…and a bit more for each level after that.');
      expect(open).not.toContain('$45');
   });

   it("staging's removed sentences still translate (i18n/coverage/ladderGateClosed.ts)", () => {
      expect(filipinoCoverage['Why does the limit start at only $15?']).toBe('Bakit $15 lang ang panimulang limit?');
      expect(filipinoCoverage['Direct Moo-lender-to-Borrower $15 microloans. Unlock more credit when you repay.']).toBeTruthy();
      // The release's own entries are still there and win on any overlap.
      expect(filipinoCoverage['Why does the limit start small?']).toBe('Bakit maliit ang panimulang limit?');
   });
});
