import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation, translateKnownPhrases } from '@/i18n/phraseTranslation';

// Labels Indonesian-locale borrowers actually saw half-translated in the loan request (PostHog,
// Sep 2026). With no full translation of their own, they must stay in English rather than have
// single words swapped mid-sentence.
describe('translateKnownPhrases', () => {
   const indonesian = buildPhraseMap('id');

   it.each(['Make Your Request', 'Continue to application', 'Set Repayment Date', 'Verify Yourself >', 'Create An Account'])(
      'leaves "%s" readable instead of swapping single words',
      (label) => {
         expect(translateKnownPhrases(indonesian, label)).toBeNull();
      }
   );

   // Lines Filipino readers were shown half translated (2026-12-24).
   it.each([
      'Show us 1 month of your income.',
      'How much to pay',
      'Clears your loan',
      'Show your income to go higher ›',
      'Only to message you about your loan.',
      'Groceries and transport for the week',
      'Send USDC to Maya, sell for pesos there'
   ])('never leaves "%s" half in English', async (line) => {
      // Without the lines' own translations, so only the phrases inside them are left.
      const coverage = { ...(await loadScreenCoverage('fil')) };
      delete coverage[line];
      const filipino = buildPhraseMap('fil', coverage);
      expect(translateKnownPhrases(filipino, line)).toBeNull();
   });

   it('swaps a whole sentence next to one that has no translation', () => {
      const map = new Map([
         ['Try again.', 'Subukan ulit.'],
         ['your loan', 'loan mo']
      ]);
      expect(translateKnownPhrases(map, 'We lost your loan. Try again.')).toBe('We lost your loan. Subukan ulit.');
   });

   it('names, numbers and app buttons around a phrase may stay', () => {
      const map = new Map([
         ['Due in', 'Due sa loob ng'],
         ['Pay from', 'Bayad mula sa']
      ]);
      expect(translateKnownPhrases(map, '⏳ Pay from GCash')).toBe('⏳ Bayad mula sa GCash');
      expect(translateKnownPhrases(map, 'Due in 5')).toBe('Due sa loob ng 5');
      expect(translateKnownPhrases(map, 'GCash Pay from')).toBe('GCash Bayad mula sa');
      expect(translateKnownPhrases(map, 'Never Pay from')).toBeNull();
   });
});

describe('buildPhraseMap with lazily loaded coverage', () => {
   it('the video question about money that went out is translated for any day and amount, the older wording too', async () => {
      for (const locale of ['id', 'th', 'vi'] as const) {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         const now = getTranslation(map, 'On 18 December, ₱4,900 was sent out of your account. Where did it go?');
         expect(now).toContain('18');
         expect(now).toContain('₱4,900');
         expect(getTranslation(map, 'On 18 December, ₱4,900 left your account. What was it for?')).toContain('₱4,900');
      }
   });

   it('repay step 3: the pesos line is translated for any amount, in every language', async () => {
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const phraseMap = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const line of ['Top up at least', 'Send at least']) {
            const translated = getTranslation(phraseMap, `${line} ₱6,720`);
            expect(translated, `${locale}: ${line}`).toContain('₱6,720');
            expect(translated, `${locale}: ${line}`).not.toContain(line);
         }
         expect(getTranslation(phraseMap, 'Get USDC in GCash'), locale).toBeTruthy();
      }
   });

   it('repay steps: every line on the GCash and PDAX cards is translated in full', async () => {
      const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
      const source = read('src/views/repay/AppGuideSteps.tsx');
      const cards = source.slice(source.indexOf("if (appId === 'gcrypto') {"), source.indexOf("if (appId === 'moneybees') {"));
      const lines = [...cards.matchAll(/(?:title|text|doneLabel|danger): '([^']+)'/g)].map((m) => m[1]);
      expect(lines.length).toBeGreaterThan(20);
      // Split or shared lines, as they reach the screen.
      lines.push(
         'Copy this amount',
         'In GCrypto, paste it in the bottom box',
         'Copy amount',
         'Type this in pesos, then Buy',
         'Send on Base only'
      );
      lines.push("Wrong network = money lost. We can't get it back.", 'it looks like this:', 'steps done', 'Stuck? Ask us', 'All paid');
      lines.push('You have nothing to pay right now. Thank you!', 'Already in your wallet', 'GCrypto send fee');
      const onlyAppWords = new Set(['GCash → GCrypto → Top Up.']);
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const phraseMap = buildPhraseMap(locale, await loadScreenCoverage(locale));
         const missing = lines.filter((line) => !onlyAppWords.has(line) && !getTranslation(phraseMap, line));
         expect(missing, locale).toEqual([]);
      }
   });

   it('adds coverage phrases but lets screen translations win', () => {
      const phraseMap = buildPhraseMap('id', { 'A coverage-only phrase': 'Frasa cakupan', 'Transaction History': 'Salah' });
      expect(phraseMap.get('A coverage-only phrase')).toBe('Frasa cakupan');
      expect(phraseMap.get('Transaction History')).toBe(buildPhraseMap('id').get('Transaction History'));
   });

   it.each(['fil', 'id', 'th', 'vi'] as const)('loads the %s coverage chunk', async (locale) => {
      const { loadScreenCoverage } = await import('@/i18n/coverage');
      const coverage = await loadScreenCoverage(locale);
      Object.entries(coverage).forEach(([english, translated]) => {
         expect(translated.trim(), english).not.toBe('');
      });
   });
});

describe('getTranslation for a number with no translation of its own', () => {
   const map = buildPhraseMap('fil', {
      'Repay on time to reach Level 2 — up to $20.': 'Magbayad on time para maabot ang Level 2 — hanggang $20.',
      'Repay your $20 loan on time': 'Bayaran on time ang $20 loan mo',
      'Pay $5 on day 5': 'Magbayad ng $5 sa araw 5',
      'Only 3 left': 'Natitira: 3 at 2 pa'
   });

   it('reuses the translation written for another number', () => {
      expect(getTranslation(map, 'Repay on time to reach Level 3 — up to $35.')).toBe(
         'Magbayad on time para maabot ang Level 3 — hanggang $35.'
      );
      expect(getTranslation(map, 'Repay your $25 loan on time')).toBe('Bayaran on time ang $25 loan mo');
   });

   it('keeps an exact translation first', () => {
      expect(getTranslation(map, 'Repay your $20 loan on time')).toBe('Bayaran on time ang $20 loan mo');
   });

   it('does not guess when the numbers are ambiguous or the translation adds its own', () => {
      expect(getTranslation(map, 'Pay $6 on day 6')).toBeNull();
      expect(getTranslation(map, 'Only 4 left')).toBeNull();
      expect(getTranslation(map, 'Something else with 7')).toBeNull();
   });
});
