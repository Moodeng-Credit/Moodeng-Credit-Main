import { describe, expect, it, vi } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, normalizePhrase, translateKnownPhrases } from '@/i18n/phraseTranslation';

// The translator as it was before 2026-12-23: every phrase's pattern compiled up front and run on every text. Kept here
// only as the reference: the faster one must give the same words. Since 2026-12-24 a sentence with English left over stays
// whole in English (phraseTranslation.test.ts), so the reference is for the texts that are still swapped.
const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const oldPattern = (phrase: string) => {
   const start = /^[A-Za-z0-9]/.test(phrase) ? '(^|[^\\p{L}\\p{N}])' : '()';
   const end = /[A-Za-z0-9]$/.test(phrase) ? '($|[^\\p{L}\\p{N}])' : '()';
   return new RegExp(`${start}(${escapePattern(phrase).replace(/\s+/g, '\\s+')})${end}`, 'gu');
};
const oldTranslator = (phraseMap: Map<string, string>) => {
   const patterns = [...phraseMap.entries()]
      .filter(([english, translated]) => english.length >= 4 && english !== translated && /\s/.test(english))
      .sort(([left], [right]) => right.length - left.length)
      .map(([english, translated]): [RegExp, string] => [oldPattern(english), translated]);
   return (value: string) => {
      if (normalizePhrase(value).length > 96) return null;
      // Kept apart until the end: it used to translate its own words again ("mula sa ang ang authenticator app").
      const done: string[] = [];
      let out = value;
      for (const [pattern, translated] of patterns) {
         out = out.replace(
            pattern,
            (_match, before: string, _phrase, after: string) => `${before}\uE010${done.push(translated) - 1}\uE011${after}`
         );
      }
      out = out.replace(/\uE010(\d+)\uE011/g, (_match, at: string) => done[Number(at)]);
      return out === value ? null : out;
   };
};

/** Plain facts, odd spacing, phrases inside other text, two phrases together, phrases glued to letters. */
const samples = (phraseMap: Map<string, string>, step: number) => {
   const phrases = [...phraseMap.keys()];
   const list = [
      '',
      ' ',
      'maria_s 12',
      '$35.00',
      'Dec 23',
      '₱6,720',
      '  Pay  $5 now ',
      'Loan\nHistory xx',
      'Loan\u00a0History',
      'x'.repeat(97)
   ];
   for (let i = 0; i < phrases.length; i += step) {
      const phrase = phrases[i];
      const other = phrases[(i * 7 + 3) % phrases.length];
      list.push(
         `${phrase} 7`,
         `Hi ${phrase}!`,
         `${phrase} ${other}`,
         `${other}, ${phrase}`,
         `${phrase.replace(/ /g, '  ')}.`,
         ` ${phrase.replace(/ /g, '\n')} `,
         `x${phrase}y`,
         phrase.toUpperCase()
      );
   }
   return list;
};

describe('the faster translator says what the old one said', () => {
   it.each([
      ['fil', 23],
      ['id', 71],
      ['th', 71],
      ['vi', 71]
   ] as const)(
      '%s',
      async (locale, step) => {
         const phraseMap = buildPhraseMap(locale, await loadScreenCoverage(locale));
         const old = oldTranslator(phraseMap);
         const list = samples(phraseMap, step);
         // One sentence each: with two, one may be swapped and the other not.
         const oneSentence = list.filter((value) => !/[.!?…]\s/.test(value));
         const now = oneSentence
            .map((value) => [value, translateKnownPhrases(phraseMap, value)] as const)
            .filter(([, words]) => words !== null);
         expect(now.map(([, words]) => words)).toEqual(now.map(([value]) => old(value)));
         expect(now.length).toBeGreaterThan(100);
         // Nothing new is swapped that the old one left alone.
         for (const value of list) if (old(value) === null) expect(translateKnownPhrases(phraseMap, value)).toBeNull();
      },
      240_000
   );

   it('compiles a pattern only for a phrase the text really has', async () => {
      const phraseMap = buildPhraseMap('fil', await loadScreenCoverage('fil'));
      const RealRegExp = globalThis.RegExp;
      let compiled = 0;
      vi.stubGlobal(
         'RegExp',
         class extends RealRegExp {
            constructor(pattern: string | RegExp, flags?: string) {
               super(pattern, flags);
               compiled += 1;
            }
         }
      );
      try {
         expect(translateKnownPhrases(phraseMap, 'maria_s 12')).toBeNull();
         expect(compiled).toBe(0);
      } finally {
         vi.unstubAllGlobals();
      }
   });
});
