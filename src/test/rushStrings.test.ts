import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { RUSH_STRINGS, rushText } from '@/views/tansan/rush/strings';
import { BANNED_WORDS } from '@/views/tansan/strings';

const DIR = join(__dirname, '..', 'views', 'tansan', 'rush');
/** Nothing about limits, fees, money or how anything grows. */
const NEVER = /\b(limit|limits|fee|fees|loan|loans|utang|bayad|credit|score|money|pera|cash|voucher|raise|grow|grows|boost)\b|[$₱]/i;

describe('Morning Rush strings', () => {
   it('every key has English and Filipino with the same placeholders', () => {
      const holes = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
      for (const [key, v] of Object.entries(RUSH_STRINGS)) {
         expect(Object.keys(v), key).toEqual(['en', 'fil']);
         expect(v.en.trim() && v.fil.trim(), key).toBeTruthy();
         expect(holes(v.fil), key).toBe(holes(v.en));
      }
   });
   it('never a word about limits, fees or money, and none of the banned ones', () => {
      for (const [key, v] of Object.entries(RUSH_STRINGS))
         for (const s of [v.en, v.fil]) {
            expect(NEVER.test(s), `${key}: ${s}`).toBe(false);
            expect(BANNED_WORDS.test(s), `${key}: ${s}`).toBe(false);
         }
   });
   it('fills in numbers, and reads English for the other languages', () => {
      expect(rushText('fil', 'served', { n: 3, m: 10 })).toBe('Nasilbihan: 3 sa 10');
      expect(rushText('th', 'served', { n: 3, m: 10 })).toBe('Served 3 of 10');
   });
   it('no sentence for the borrower is written in a screen instead of here', () => {
      for (const f of readdirSync(DIR).filter((x) => x.endsWith('.tsx'))) {
         const src = readFileSync(join(DIR, f), 'utf8').replace(/^\s*(\/\/|\*|\/\*|\{\/\*).*$/gm, '');
         expect(
            [...src.matchAll(/>\s*([A-Z][a-z]+ [a-z][^<>{}\n]*)</g)].map((m) => m[1]),
            f
         ).toEqual([]);
      }
   });
});
