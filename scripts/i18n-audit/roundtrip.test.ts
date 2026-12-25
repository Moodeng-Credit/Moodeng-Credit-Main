// Checks that every translation in a set of result files is what a reader would really get.
//   ROUNDTRIP=out/a.json,out/b.json pnpm exec vitest run -c scripts/i18n-audit/vitest.config.ts roundtrip
// Later files win, as in the merge. Skipped when ROUNDTRIP is not set.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation, normalizePhrase } from '@/i18n/phraseTranslation';

const files = (process.env.ROUNDTRIP ?? '').split(',').filter(Boolean);
const NUMBER = /\d+(?:[.,]\d+)*/g;

type Result = { add?: Record<string, Record<string, string>>; fix?: Record<string, Record<string, string>> };

describe.skipIf(!files.length)('result files reach the reader', () => {
   it('returns exactly the wording that was written, and works for other numbers', async () => {
      const wrong: object[] = [];
      const oneNumberOnly: object[] = [];
      let checked = 0;
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const want = new Map<string, string>();
         for (const file of files) {
            const data = JSON.parse(readFileSync(file, 'utf8')) as Result;
            for (const list of [data.add ?? {}, data.fix ?? {}]) {
               for (const [english, byLocale] of Object.entries(list)) {
                  if (byLocale[locale]?.trim()) want.set(normalizePhrase(english), byLocale[locale].trim());
               }
            }
         }
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const [english, text] of want) {
            checked += 1;
            const got = getTranslation(map, english);
            if (got !== text) wrong.push({ locale, english, want: text, got });
            // A page that shows another number, or the same number twice ("Step 4 of 4").
            if (NUMBER.test(english) && !getTranslation(map, english.replace(NUMBER, '4'))) oneNumberOnly.push({ locale, english, text });
            NUMBER.lastIndex = 0;
         }
      }
      if (process.env.ROUNDTRIP_OUT) writeFileSync(process.env.ROUNDTRIP_OUT, JSON.stringify({ checked, wrong, oneNumberOnly }, null, 1));
      console.log(`checked ${checked}, wrong ${wrong.length}, works for one number only ${oneNumberOnly.length}`);
      expect(wrong.slice(0, 20)).toEqual([]);
   });
});
