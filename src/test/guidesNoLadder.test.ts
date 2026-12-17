import { createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { LocalizationProvider } from '@/i18n';
import { getAccountFaqsForLocale } from '@/views/account/data/accountFaqs';
import CreditLevelingGuide from '@/views/creditLevelingGuide/CreditLevelingGuide';
import { HELP_TOPICS } from '@/views/help/helpTopics';
import { getFaqsForLocale } from '@/views/support/data/faqs';
import { getGuidesForLocale } from '@/views/support/data/guides';
import HowCreditLevelsWork from '@/views/support/HowCreditLevelsWork';
import PublicGuidesIndex from '@/views/support/PublicGuidesIndex';
import WhyUsdc from '@/views/support/WhyUsdc';

// The ladder gate opened 2026-12-01. Limits no longer grow in fixed $10 steps, so no page names a ladder of amounts;
// until 2026-12-17 signed-out readers still got the old "$15 → $25 → $35" pages.

const REPO = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(REPO, path), 'utf8');
const sha256 = (path: string) =>
   createHash('sha256')
      .update(readFileSync(join(REPO, path)))
      .digest('hex');

describe('static pages: the release versions are published (ladder gate opened 2026-12-01)', () => {
   const open = 'docs/ladder-gate-open/public';
   it('/credit-levels and the Messenger "how to borrow" cards are the release versions', () => {
      for (const file of ['landing/credit-levels.html', 'landing/credit-levels.js'])
         expect(read(`public/${file}`), file).toBe(read(`${open}/${file}`));
      for (const file of ['cards/how-to-borrow-en.png', 'cards/how-to-borrow-fil.png'])
         expect(sha256(`public/${file}`), file).toBe(sha256(`${open}/${file}`));
      expect(read('public/landing/credit-levels.html')).toContain('Your Dashboard shows the best days to pay');
   });

   it("the phone home page FAQ answer is the release's (little by little); the rest of the page stays staging's", () => {
      const html = read('public/landing/old-mobile.html');
      expect(html).toContain('<b>little by little</b>');
      expect(html).not.toContain('<b>step by step</b>');
      expect(html).toContain('Not an illegal OLA.');
   });
});

describe('guides, help and FAQs: no fixed ladder for anyone (George, 2026-12-17: "Yes, remove it")', () => {
   // "$15 → $25", "$15, then $25", "$15 limit to start", "+$10 each step": the amounts of one fixed ladder.
   const LADDER =
      /\$(25|35|45|55|60)\b|\$15 (→|start|microloans)|[sS]tarts? (you |everyone )?at (only )?\$15|with a \$15 (borrowing )?limit|\$10 more/;

   it('the texts, in every language', () => {
      const texts = [
         HELP_TOPICS,
         ...['en', 'fil', 'id', 'th', 'vi'].flatMap((locale) => [
            getFaqsForLocale(locale),
            getGuidesForLocale(locale),
            getAccountFaqsForLocale(locale, false)
         ])
      ];
      for (const text of texts) expect(JSON.stringify(text)).not.toMatch(LADDER);
   });

   /** The page as someone signed out reads it (no user in the store). */
   const signedOut = (element: ReturnType<typeof createElement>) => {
      const store = {
         getState: () => ({ auth: { user: {} }, loans: { loans: { gloans: [] } } }),
         subscribe: () => () => undefined,
         dispatch: (a: unknown) => a
      };
      return renderToStaticMarkup(
         createElement(Provider, {
            store: store as never,
            children: createElement(
               QueryClientProvider,
               { client: new QueryClient() },
               createElement(LocalizationProvider, null, createElement(MemoryRouter, null, element))
            )
         })
      );
   };

   it('/credit-leveling-guide, signed out', () => {
      const html = signedOut(createElement(CreditLevelingGuide));
      expect(html).toContain('…and a bit more for each level after that.');
      expect(html).not.toMatch(LADDER);
   });

   it('/learn/how-credit-levels-work, signed out', () => {
      const html = signedOut(createElement(HowCreditLevelsWork, { variant: 'public' }));
      expect(html).toContain('Why does the limit start small?');
      expect(html).not.toMatch(LADDER);
   });

   it('the WhyUsdc guide and the /learn list, signed out', () => {
      for (const page of [WhyUsdc, PublicGuidesIndex]) expect(signedOut(createElement(page))).not.toMatch(LADDER);
   });
});
