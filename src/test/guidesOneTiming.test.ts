import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { LADDER5_FROM } from '@/config/creditTiers';
import { getAccountFaqsForLocale } from '@/views/account/data/accountFaqs';
import { HELP_TOPICS } from '@/views/help/helpTopics';
import { getTimingRule, TIMING_COPY } from '@/views/support/creditLevelsTiming';
import { getFaqsForLocale } from '@/views/support/data/faqs';
import { getGuidesForLocale } from '@/views/support/data/guides';

// Help texts say ONE thing about when to pay (owner, 2026-12-17): pay on time and your limit can grow; the
// Dashboard shows the best days. They used to name different rules ("at least 7 days", "the 2nd half"), and
// neither is true for every borrower.
const A_RULE =
   /\b2nd half|second half of (?:the|your) loan|first half|unang kalahati|7 days after|7 araw matapos|paruh (?:kedua|pertama)|ครึ่ง(?:หลัง|แรก)|nửa (?:sau|đầu)/i;
const read = (file: string) => readFileSync(join(__dirname, '..', '..', file), 'utf8');

describe('help texts: one answer to "when should I pay?"', () => {
   it('the check sees the old wordings', () => {
      for (const old of [
         'pay in the 2nd half of your loan',
         'paying in the first half is okay',
         'Pay at least 7 days after you get the loan.',
         'hindi bababa sa 7 araw matapos mo itong makuha'
      ])
         expect(old).toMatch(A_RULE);
   });

   it.each(['en', 'fil', 'id', 'th', 'vi'] as const)('%s: FAQ, Account FAQ and guides', (locale) => {
      const texts = [
         getFaqsForLocale(locale),
         getGuidesForLocale(locale),
         getAccountFaqsForLocale(locale, false),
         getAccountFaqsForLocale(locale, true)
      ];
      for (const text of texts) expect(JSON.stringify(text)).not.toMatch(A_RULE);
   });

   it('help topics, the Credit Levels pages and what the support bot reads', () => {
      expect(JSON.stringify(HELP_TOPICS)).not.toMatch(A_RULE);
      for (const file of [
         'src/views/support/HowCreditLevelsWork.tsx',
         'src/views/creditLevelingGuide/CreditLevelingGuide.tsx',
         'public/landing/credit-levels.html',
         'public/landing/credit-levels.js',
         'tools/support-knowledge/site-map.md'
      ])
         expect(read(file), file).not.toMatch(A_RULE);
      // The one mention left tells the bot never to say it.
      const bot = read('supabase/functions/support-chat/knowledge.md').replace('("7 days", "the 2nd half")', '');
      expect(bot).not.toMatch(A_RULE);
   });

   // Owner, 2026-12-22: the chat said "pwedeng tumaas" in Filipino where English said "probably".
   it('the support bot says "probably" in Filipino too, and names the card that is on the home screen', () => {
      expect(read('supabase/functions/support-chat/index.ts')).toContain('malamang tataas ang limit mo');
      const bot = read('supabase/functions/support-chat/knowledge.md');
      expect(bot).toContain('at malamang tataas ang limit mo');
      expect(bot).not.toContain('**Your next loan**');
      expect(bot).toContain('**Next payment** card');
   });

   it('the tier rule reads the same neutral words as a signed-out reader', () => {
      const ladder = { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5, step: 5, prizes: [1, 2], earlyDays: 7 } as const;
      const now = LADDER5_FROM + 24 * 3_600_000;
      expect(getTimingRule({ signedIn: true, ceilingKnown: true, ladder, loans: [], now })).toBe('neutral');
      expect(JSON.stringify(TIMING_COPY.neutral)).not.toMatch(A_RULE);
   });
});
