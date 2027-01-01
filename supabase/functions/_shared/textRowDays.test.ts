// deno test --no-lock supabase/functions/_shared/textRowDays.test.ts
// Invented rows only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { rowDaysInLines } from './textRowDays.ts';

const TODAY = '2026-12-31';
const of = (...lines: string[]) => rowDaysInLines(lines, TODAY);

Deno.test('a row starts with a date and has an amount: every way the date is written', () => {
   for (const date of ['2026-12-04', '2026/12/04', '12/04/2026', '04 Dec 2026', '4 December 2026', 'Dec 4, 2026', 'December 4, 2026'])
      assertEquals([date, of(`${date} 01:49 AM Payment to Shop A 0000123 10.00 1,007.00`)], [date, ['2026-12-04']]);
   // The layout of a PDF: spaces before the row and between its columns.
   assertEquals(of('   Dec  4, 2026    Payment to Shop A      1,234.56'), ['2026-12-04']);
});

Deno.test('a line that is no row does not count', () => {
   assertEquals(
      of(
         'Date and Time Description Reference No. Debit Credit Balance',
         'Statement period: 2026-12-01 to 2026-12-31',
         '2026-12-01 to 2026-12-31',
         '2026-12-04 01:49 AM Payment to Shop A 0000123',
         'Payment to Shop A on 2026-12-04 10.00',
         'STARTING BALANCE 7.00',
         ''
      ),
      []
   );
});

Deno.test('a day that does not exist, is still to come or is very old does not count', () => {
   assertEquals(of('25/12/2026 Payment to Shop A 10.00', '2026-02-30 Payment to Shop A 10.00'), []);
   assertEquals(of('2027-01-01 Payment to Shop A 10.00', '2024-12-04 Payment to Shop A 10.00'), []);
   assertEquals(of('2026-12-31 Payment to Shop A 10.00'), ['2026-12-31']);
});

Deno.test('the days come sorted, each once', () => {
   assertEquals(of('2026-12-09 Payment to Shop A 10.00', '2026-12-02 Cash in 50.00', '2026-12-09 Payment to Shop B 5.00'), ['2026-12-02', '2026-12-09']);
});
