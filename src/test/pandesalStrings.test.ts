import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { BAKERY_STRINGS, HUB_STRINGS } from '@/views/pandesal/strings';

// The bakery and hub copy tables: both languages, the same placeholders, no banned word, no number baked into a
// sentence about Pandesal (every amount and price comes from the server).

const TABLES = { bakery: BAKERY_STRINGS, hub: HUB_STRINGS } as const;
const all = Object.entries(TABLES).flatMap(([t, table]) =>
   Object.entries(table as Record<string, { en: string; fil: string }>).map(([k, v]) => ({ id: `${t}.${k}`, ...v }))
);
const BANNED = /\b(wallet|loan shark|bets?|betting|gambl\w*|jackpot|cashback|win money|tiers?|levels?|limited)\b/i;
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('pandesal strings', () => {
   it('every key has English and Filipino', () => {
      for (const s of all) {
         expect(s.en.trim(), s.id).not.toBe('');
         expect(s.fil.trim(), s.id).not.toBe('');
      }
      expect(all.length).toBeGreaterThan(120);
   });
   it('both languages use the same placeholders', () => {
      for (const s of all) expect(holes(s.fil), s.id).toEqual(holes(s.en));
   });
   it('no banned word in either language (whole words: "Better" is fine)', () => {
      for (const s of all) {
         expect(s.en, s.id).not.toMatch(BANNED);
         expect(s.fil, s.id).not.toMatch(BANNED);
      }
      expect('Better').not.toMatch(BANNED);
      expect('Place a bet').toMatch(BANNED);
   });
   it('no Pandesal amount or price is written into a sentence', () => {
      for (const s of all) {
         expect(s.en, s.id).not.toMatch(/\d+\s*Pandesal/i);
         expect(s.fil, s.id).not.toMatch(/\d+\s*Pandesal/i);
      }
   });
   it('decisions: no "Save for next month" in the bakery; "Back next month" instead', () => {
      for (const s of Object.values(BAKERY_STRINGS)) expect(s.en).not.toMatch(/save/i);
      expect(BAKERY_STRINGS.backNext.en).toBe('Back next month');
      // The "+$1 for sure" bar is gone (2026-12-06): no bar words left, and a missed lucky try says only this.
      for (const key of ['barT', 'barLocked', 'justFilled', 'winUp', 'claim', 'month']) expect(Object.keys(HUB_STRINGS)).not.toContain(key);
      expect(BAKERY_STRINGS.luckyMiss).toEqual({ en: 'Not this time.', fil: 'Hindi pa ngayon.' });
   });
   it('no voucher wording, no other borrower names on the board', () => {
      for (const s of all) expect(`${s.en} ${s.fil}`, s.id).not.toMatch(/voucher|grabmart/i);
      expect(Object.keys(HUB_STRINGS)).not.toContain('boardSample');
   });
   it('the page sources carry no banned word in visible text (aria / alt included)', () => {
      for (const f of ['BakeryPage.tsx', 'WaitHubPage.tsx', 'entry.tsx', 'art.tsx']) {
         const src = readFileSync(`src/views/pandesal/${f}`, 'utf8');
         // JSX text and quoted attribute values only (comments and identifiers are not shown to anyone).
         const shown = [...src.matchAll(/>([^<>{}]+)</g), ...src.matchAll(/(?:aria-label|alt|title)="([^"]*)"/g)].map((m) => m[1]).join(' ');
         expect(shown, f).not.toMatch(BANNED);
      }
   });
});
