// deno test --no-lock supabase/functions/_shared/agentTextLook.test.ts
// Invented rows only.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import type { SiteRow } from './agentProof.ts';
import { textLook, withoutMixedWays } from './agentTextLook.ts';

const SITES = ['Play Zone', 'Casino Plus', 'Casino'];
const TODAY = '2026-12-31';
const of = (...lines: string[]) => textLook(lines, SITES, TODAY).map((r) => [r.way, r.php, r.who, r.day, r.at]);
const both = (php: number, day: string, at: string | null, who = 'Play Zone') => [
   ['out', php, who, day, at],
   ['in', php, who, day, at]
];

Deno.test('a row of the PDF: the amount both ways, never the balance', () => {
   assertEquals(of('2026-12-04 01:49 AM Payment to Play Zone 0000123456789 10.00 7.00'), both(10, '2026-12-04', '01:49'));
   // The layout of a PDF, and a column that prints its zero.
   assertEquals(
      of('  2026-12-04 01:49 PM    Payment to PLAYZONE    0000123456789   0.00   1,250.00    1,257.00'),
      both(1250, '2026-12-04', '13:49')
   );
});

Deno.test('one number on the line is the amount', () => {
   assertEquals(of('2026-12-04 Payment to Play Zone 25.50'), both(25.5, '2026-12-04', null));
});

Deno.test('the way the day and the time are written', () => {
   assertEquals(of('12/04/2026 01:49 AM Payment to Play Zone 10.00 7.00'), both(10, '2026-12-04', '01:49'));
   assertEquals(of('Dec 4, 2026 1:49 pm Play Zone 10.00 7.00'), both(10, '2026-12-04', '13:49'));
   // A clock of 24 hours: the P of Payment is not PM.
   assertEquals(of('2026-12-04 01:49 Payment to Play Zone 10.00 7.00'), both(10, '2026-12-04', '01:49'));
   assertEquals(of('2026-12-04 14:05:10 Payment to Play Zone 10.00 7.00'), both(10, '2026-12-04', '14:05'));
});

Deno.test('a line that is no row for us', () => {
   assertEquals(
      of(
         'Date and Time Description Reference No. Debit Credit Balance',
         'Payment to Play Zone on 2026-12-04 01:49 AM 10.00 7.00',
         '2026-12-04 01:49 AM Payment to Sari Store 0000123456789 10.00 7.00',
         '2026-12-04 01:49 AM Payment to Casino Store 0000123456789 10.00 7.00',
         '2026-12-04 01:49 AM Payment to Play Zone 0000123456789',
         '2027-01-04 01:49 AM Payment to Play Zone 0000123456789 10.00 7.00',
         ''
      ),
      []
   );
});

Deno.test('two looks that saw another direction: the text leaves that payment out, and only that one', () => {
   const row = (way: 'in' | 'out', php: number, at: string | null): SiteRow => ({ way, php, who: 'Play Zone', day: '2026-12-04', at });
   const text = [row('out', 10, '01:49'), row('in', 10, '01:49'), row('out', 20, '02:00'), row('in', 20, '02:00')];
   assertEquals(
      withoutMixedWays(text, [row('out', 10, '01:49'), row('in', 10, null), row('out', 20, '02:00'), row('in', 20, '05:00')]),
      text.slice(2)
   );
   assertEquals(withoutMixedWays(text, []), text);
});
