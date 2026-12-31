import { afterEach, describe, expect, it } from 'vitest';

import { currentSentences, SENTENCES } from '@/i18n/sentences';
import { SUPPORTED_LOCALES } from '@/i18n/translations';

describe('SENTENCES', () => {
   afterEach(() => {
      document.documentElement.lang = 'en';
   });

   it.each(SUPPORTED_LOCALES.map((l) => l.code))('%s keeps the number and the name', (code) => {
      const s = SENTENCES[code];
      expect(s.uniqueLenders(3)).toContain('3');
      for (const say of [s.lettersMissing, s.lettersMissingEnglish, s.lettersLeft]) expect(say(7)).toContain('7');
      expect(s.fundLoanTitle('Maria')).toContain('Maria');
      expect(s.fundedLoanBody('Maria')).toContain('Maria');
      expect(s.lenderSpread('juan')).toMatch(/(^|\s)juan('s|[\s.])/);
      expect(s.emailConfirmed('maria@example.com')).toContain('maria@example.com');
      expect(s.transferAddress('Binance')).toContain('Binance');
      expect(s.quizRestartConfirm.length).toBeGreaterThan(10);
      expect(s.requestBy.length).toBeGreaterThan(0);
   });

   it('keeps the original English', () => {
      expect(SENTENCES.en.uniqueLenders(1)).toBe('1 Unique Lender');
      expect(SENTENCES.en.lettersMissing(12)).toBe('12 more letters');
      expect(SENTENCES.en.lettersMissing(1)).toBe('1 more letter');
      expect(SENTENCES.en.lettersMissingEnglish(12)).toBe('12 more letters, in English.');
      expect(SENTENCES.en.lenderSpread('Ana')).toBe("Shows how Ana's funded loan history is spread across moo-lenders.");
      expect(SENTENCES.en.fundLoanTitle('Ana')).toBe('Fund Ana’s loan');
   });

   it('reads the current language for plain helpers', () => {
      document.documentElement.lang = 'id';
      expect(currentSentences()).toBe(SENTENCES.id);
   });
});
