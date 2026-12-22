import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { LADDER5_FROM } from '@/config/creditTiers';
import { loadScreenCoverage } from '@/i18n/coverage';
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

   // Owner, 2026-12-22: a raise is "probably", in every language. No help page may promise it ("raises your limit").
   it('no help page promises a bigger limit', () => {
      const PROMISES =
         />Can grow<|(?<!which one )raises your (?:credit )?limit|(?<!what )unlocks (?:the next|a new|a higher)|steps (?:up|your limit up)|your limit (?:goes up|grows (?:a little|after)|can grow)|\bon time and it can grow|puwedeng lumaki ang limit|(?<!malamang )(?<!na )\btataas ang (?:credit |current borrowing )?limit mo|maa-unlock ang (?:susunod|mas mataas)|nagpapataas ng limit mo|limit kamu naik|menaikkan limit (?:kamu dan|mu dan)|membuka (?:level|Level Kredit) (?:baru|berikutnya)\.|วงเงินของคุณจะเพิ่มขึ้น|เพิ่มขึ้น \$|sẽ (?:nâng hạn mức|mở khóa (?:hạng|hạn mức))|hạn mức của bạn (?:sẽ )?tăng/i;
      for (const old of [
         '<dd>Can grow</dd>',
         'Repaying one on time raises your limit and unlocks the next Credit Level.',
         'your limit steps up automatically',
         'Pay on time and it can grow, little by little.',
         'on time, at puwedeng lumaki ang limit mo.',
         'on time, tataas ang limit mo at maa-unlock ang susunod na level.',
         'tepat waktu, limit kamu naik dan level berikutnya terbuka.',
         'วงเงินของคุณจะเพิ่มขึ้น $10',
         'hạn mức của bạn sẽ tăng thêm một chút'
      ])
         expect(old).toMatch(PROMISES);
      const found = (name: string, text: string) => {
         const hit = PROMISES.exec(text);
         return hit ? `${name}: ${text.slice(Math.max(0, hit.index - 80), hit.index + 80)}` : null;
      };
      const hits = (['en', 'fil', 'id', 'th', 'vi'] as const).flatMap((locale) => [
         found(`${locale} FAQ`, JSON.stringify(getFaqsForLocale(locale))),
         found(`${locale} guides`, JSON.stringify(getGuidesForLocale(locale))),
         found(`${locale} Account FAQ`, JSON.stringify([getAccountFaqsForLocale(locale, false), getAccountFaqsForLocale(locale, true)]))
      ]);
      hits.push(found('help topics', JSON.stringify(HELP_TOPICS)), found('timing', JSON.stringify(TIMING_COPY)));
      for (const file of [
         'src/views/support/HowCreditLevelsWork.tsx',
         'src/views/creditLevelingGuide/CreditLevelingGuide.tsx',
         'src/views/academy/AcademyGuide.tsx',
         'src/views/academy/MoneyGuide.tsx',
         'src/views/academy/moneyGuideTopics.tsx',
         'public/landing/credit-levels.html',
         'public/landing/credit-levels.js'
      ])
         hits.push(found(file, read(file)));
      expect(hits.filter(Boolean)).toEqual([]);
   });

   // A sentence that opens with a phrase we translate on its own ("Repay a full-limit loan") came out half English.
   it.each(['fil', 'id', 'th', 'vi'] as const)('%s: the "probably" lines on Credit Levels are whole sentences', async (locale) => {
      const words = await loadScreenCoverage(locale);
      const page = read('src/views/support/HowCreditLevelsWork.tsx');
      const lines = [
         'Repay a full-limit loan on time and your limit will probably go up.',
         'Repay a full-limit loan on time, and your limit will probably go up.',
         'Everyone starts small. Repay a Credit-Building Loan on time and your limit will probably go up.',
         'Probably goes up'
      ];
      for (const line of lines) {
         expect(page, line).toContain(line);
         expect(words[line], `${locale}: ${line}`).toBeTruthy();
         expect(words[line]).not.toMatch(/probably|on time and your limit/i);
      }
   });

   it('the tier rule reads the same neutral words as a signed-out reader', () => {
      const ladder = { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5, step: 5, prizes: [1, 2], earlyDays: 7 } as const;
      const now = LADDER5_FROM + 24 * 3_600_000;
      expect(getTimingRule({ signedIn: true, ceilingKnown: true, ladder, loans: [], now })).toBe('neutral');
      expect(JSON.stringify(TIMING_COPY.neutral)).not.toMatch(A_RULE);
   });
});
