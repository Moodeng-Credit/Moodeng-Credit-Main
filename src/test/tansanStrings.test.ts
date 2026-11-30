import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { RIVALS } from '@/views/tansan/config';
import { BANNED_WORDS, TANSAN_STRINGS, tansanText } from '@/views/tansan/strings';

const DIR = join(__dirname, '..', 'views', 'tansan');
const SPEC_BANNED = /\b(bet|gamble|jackpot|cashback|win money)\b/i;

describe('Tansan strings', () => {
   it('every key has English and Filipino, both non-empty', () => {
      for (const [key, v] of Object.entries(TANSAN_STRINGS)) {
         expect(v.en.trim(), key).not.toBe('');
         expect(v.fil.trim(), key).not.toBe('');
      }
   });
   it('placeholders match between the languages', () => {
      const ph = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
      for (const [key, v] of Object.entries(TANSAN_STRINGS)) expect(ph(v.fil), key).toBe(ph(v.en));
   });
   it('never a banned word (spec 0 addendum: bet, gamble, jackpot, cashback, win money; plus wallet, odds, sugal, taya…)', () => {
      for (const [key, v] of Object.entries(TANSAN_STRINGS)) {
         expect(BANNED_WORDS.test(v.en), `${key}: ${v.en}`).toBe(false);
         expect(BANNED_WORDS.test(v.fil), `${key}: ${v.fil}`).toBe(false);
      }
      expect(BANNED_WORDS.test('Place your bet')).toBe(true);
      expect(BANNED_WORDS.test('jackpot')).toBe(true);
      expect(BANNED_WORDS.test('get cashback')).toBe(true);
      expect(BANNED_WORDS.test('win money now')).toBe(true);
   });
   it('no banned word in any borrower-facing literal in the tansan sources either', () => {
      for (const f of readdirSync(DIR, { recursive: true }) as string[]) {
         if (!/\.(tsx?|css)$/.test(f)) continue;
         const src = readFileSync(join(DIR, f), 'utf8')
            .split('\n')
            .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
            .join('\n');
         const lits = src.match(/'[^'\n]*'|"[^"\n]*"|`[^`\n]*`|>[^<>{}\n]+</g) ?? [];
         for (const s of lits) expect(SPEC_BANNED.test(s), `${f}: ${s}`).toBe(false);
      }
   });
   it('fills {n} and keeps the native-check note', () => {
      expect(tansanText('fil', 'plays', { n: 2 })).toBe('2 laro pa ngayong araw');
      expect(readFileSync(join(DIR, 'strings.ts'), 'utf8')).toMatch(/NATIVE CHECK NEEDED/);
   });
   it('rivals are the three characters, never people', () => {
      expect(Object.values(RIVALS).map((r) => r.name)).toEqual(['Pawikan Pio', 'Kalabaw Kiko', 'Tarsier Tala']);
   });
});
