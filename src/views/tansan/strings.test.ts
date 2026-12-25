import { describe, expect, it } from 'vitest';

import { BANNED_WORDS, TANSAN_MORE, TANSAN_STRINGS, type TansanKey, tansanLangOf, tansanText } from '@/views/tansan/strings';

describe('the bottle-cap game in Indonesian, Thai and Vietnamese', () => {
   const holes = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();

   it('keeps the placeholders of the English and has no banned word', () => {
      for (const list of Object.values(TANSAN_MORE)) {
         for (const [key, text] of Object.entries(list)) {
            expect(holes(text), key).toBe(holes(TANSAN_STRINGS[key as TansanKey].en));
            expect(BANNED_WORDS.test(text), key).toBe(false);
         }
      }
   });

   it("picks the reader's language, English for anything else", () => {
      expect(tansanText(tansanLangOf('id'), 'plays', { n: 2 })).toBe('Sisa 2 kali main hari ini');
      expect(tansanText(tansanLangOf('de'), 'plays', { n: 2 })).toBe('2 plays left today');
   });
});
