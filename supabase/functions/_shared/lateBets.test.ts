// deno test --no-check -A supabase/functions/_shared/lateBets.test.ts
// The betting rows a late read keeps, and their sum. Made-up names and amounts only.
import { assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { betRows, lateBetOf, lateBetWords } from './lateBets.ts';
import type { PhotoMark } from './photoGambling.ts';
import type { GamblingHit } from './statementGambling.ts';

const hit = (name: string, amount: number | null, when: string | null, extra: Partial<GamblingHit> = {}): GamblingHit => ({
   name,
   line: `Payment to ${name}`,
   from: 'ai_read',
   amount,
   dir: 'out',
   when,
   ...extra
});
const mark = (...hits: GamblingHit[]): PhotoMark => ({ ok: true, bets: betRows(hits) });

Deno.test('a mark keeps names on our list, amounts, money back and the time; never the line itself', () => {
   assertEquals(betRows([hit('Lucky Reels', -50, 'Dec 3, 2026 9:10 PM'), hit('Spin Hall', 80, null, { dir: 'in' }), hit('Maybe Game', 10, null, { ai_only: true })]), [
      { n: 'Lucky Reels', a: 50, w: 'Dec 3, 2026 9:10 PM' },
      { n: 'Spin Hall', a: 80, in: true }
   ]);
   assertEquals([betRows(null), betRows(undefined)], [[], []]);
});

Deno.test('the sum over all photos: a row on two screenshots counts once, two bets on one screenshot count twice', () => {
   const nine = 'Dec 3, 2026 9:10 PM';
   const bet = lateBetOf([mark(hit('Lucky Reels', 100, nine), hit('Lucky Reels', 100, nine), hit('Spin Hall', 500, 'Dec 4, 2026 1:00 PM')), null, mark(hit('Spin Hall', 500, 'Dec 4, 2026 1:00 PM'), hit('Spin Hall', 500, 'Dec 5, 2026 1:00 PM'))]);
   assertEquals([bet?.php, bet?.open, bet?.names], [1200, 0, ['Spin Hall', 'Lucky Reels']]);
});

Deno.test('money won back is not added; an amount nobody could read is counted as open', () => {
   const bet = lateBetOf([mark(hit('Lucky Reels', 300, null), hit('Lucky Reels', 900, null, { dir: 'in' }), hit('Lucky Reels', null, null))]);
   assertEquals([bet?.php, bet?.open], [300, 1]);
});

Deno.test('no betting row kept is null, never zero pesos', () => {
   assertEquals([lateBetOf([]), lateBetOf([{ ok: true }, { ok: true, names: ['Lucky Reels'] }, null])], [null, null]);
});

Deno.test('news from 500 pesos more than the paper says', () => {
   assertEquals(lateBetWords({ php: 1699, open: 0 }, 1200), null);
   assertEquals(lateBetWords({ php: 1700, open: 0 }, 1200), '₱1,700 went to betting on these photos. Our first read said ₱1,200.');
   assertEquals(lateBetWords({ php: 600, open: 2 }, null), '₱600 or more went to betting on these photos.');
   assertEquals([lateBetWords({ php: 499, open: 0 }, null), lateBetWords(null, 1200)], [null, null]);
});
