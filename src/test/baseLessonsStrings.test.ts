import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BASE_PATTERNS, BASE_STRINGS, baseCopy, baseLangOf, LOST_LINE } from '@/views/baseLessons/strings';

const DIR = join(__dirname, '..', 'views', 'baseLessons');

describe('Base lesson strings', () => {
   it('every key has English and Filipino, both non-empty', () => {
      for (const [key, v] of Object.entries(BASE_STRINGS)) {
         expect(v.en.trim(), key).not.toBe('');
         expect(v.fil.trim(), key).not.toBe('');
      }
      for (const [key, v] of Object.entries(BASE_PATTERNS)) {
         expect(typeof v.en, key).toBe('function');
         expect(typeof v.fil, key).toBe('function');
      }
   });
   it('the Filipino is a translation, not a copy (brand and network names excepted)', () => {
      const same = Object.entries(BASE_STRINGS)
         .filter(([, v]) => v.en === v.fil)
         .map(([k]) => k);
      expect(same.sort()).toEqual(['basket']);
   });
   it('the consequence line is exactly the owner\'s line', () => {
      expect(LOST_LINE).toBe("Wrong network = money lost. We can't get it back.");
      expect(BASE_STRINGS.lost.en).toBe(LOST_LINE);
   });
   it('never the word "wallet" in borrower copy (either language, patterns too)', () => {
      const all = [
         ...Object.values(BASE_STRINGS).flatMap((v) => [v.en, v.fil]),
         ...Object.values(BASE_PATTERNS).flatMap((v) => [(v.en as (...a: string[]) => string)('X', 'Y'), (v.fil as (...a: string[]) => string)('X', 'Y')])
      ];
      for (const s of all) expect(s.toLowerCase(), s).not.toMatch(/wallet|pitaka|loan shark/);
   });
   it('no "wallet" anywhere in the lesson components either (alt texts, labels)', () => {
      for (const f of readdirSync(DIR).filter((n) => /\.(tsx|ts|css)$/.test(n))) {
         const src = readFileSync(join(DIR, f), 'utf8')
            .split('\n')
            .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
            .join('\n');
         expect(src.toLowerCase(), f).not.toContain('wallet');
      }
   });
   it('patterns fill in names in both languages', () => {
      expect(BASE_PATTERNS.notNetLost.en('Polygon')).toBe('Not Polygon. Money sent there is lost. Try again.');
      expect(BASE_PATTERNS.notNetLost.fil('Polygon')).toBe('Hindi Polygon. Mawawala ang perang ipapadala doon. Ulitin.');
      expect(BASE_PATTERNS.notCoinLost.en('plain USDC', 'Ethereum')).toBe('Not plain USDC. That is Ethereum. Money sent there is lost.');
      expect(BASE_PATTERNS.checkNofThree.fil(2)).toBe('Check 2 sa 3');
   });
   it('fil locale -> Taglish, every other locale -> English', () => {
      expect(baseLangOf('fil')).toBe('fil');
      for (const l of ['en', 'id', 'th', 'vi', undefined, null]) expect(baseLangOf(l)).toBe('en');
      expect(baseCopy('fil').continue).toBe('Tuloy');
      expect(baseCopy('en').continue).toBe('Continue');
   });
});
