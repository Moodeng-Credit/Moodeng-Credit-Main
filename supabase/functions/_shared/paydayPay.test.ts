import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { paydayPayAll, paydayPayPhp, paydaysIn } from './paydayPay.ts';

// Synthetic rows only (no real borrower data). Shaped like the 2026-12-01 statement that was misread: pay arrives
// as a transfer of a different amount each payday, with friends' transfers and small own transfers around it.
const rows = [
   { date: '2026-11-01', amount: 2000 },
   { date: '2026-11-02', amount: 5000 },
   { date: '2026-11-06', amount: 1170 },
   { date: '2026-11-12', amount: 1000 },
   { date: '2026-11-14', amount: 16811 },
   { date: '2026-11-17', amount: 1000 },
   { date: '2026-11-19', amount: 3000 },
   { date: '2026-11-20', amount: -20000 },
   { date: '2026-11-30', amount: 8520 },
   { date: '2026-12-01', amount: 1170 }
];

Deno.test('paydays: the 15th and 30th (the last day in February), or the month end', () => {
   assertEquals(paydaysIn('2026-11-01', '2026-12-01', 'd1530'), ['2026-11-15', '2026-11-30']);
   assertEquals(paydaysIn('2027-02-01', '2027-03-20', 'd1530'), ['2027-02-15', '2027-02-28', '2027-03-15']);
   assertEquals(paydaysIn('2026-11-01', '2026-12-01', 'end'), ['2026-11-30']);
   assertEquals(paydaysIn('2026-12-01', '2026-11-01', 'end'), []);
});

Deno.test('payday pay: the biggest deposit near each payday, not all the money in', () => {
   assertEquals(paydayPayPhp(rows, '2026-11-01', '2026-12-01', 'd1530'), 25331);
   assertEquals(paydayPayPhp(rows, '2026-11-01', '2026-12-01', 'end'), 8520);
   assertEquals(paydayPayAll(rows, '2026-11-01', '2026-12-01'), { d1530: 25331, end: 8520 });
   // No dates given: the rows' own first and last day.
   assertEquals(paydayPayPhp(rows, null, null, 'd1530'), 25331);
});

Deno.test('payday pay: a payday with no deposit counts as none, unless the statement ends before its window does', () => {
   const noSecond = rows.filter((r) => r.date !== '2026-11-30' && r.date !== '2026-12-01');
   // Nov 30's window (27th to Dec 3) runs past Dec 1: maybe not on the statement yet, so only the 15th counts.
   assertEquals(paydayPayPhp(noSecond, '2026-11-01', '2026-12-01', 'd1530'), 33622);
   // A statement running to Dec 10 covers that window: the missing payday halves the month.
   assertEquals(paydayPayPhp(noSecond, '2026-11-01', '2026-12-10', 'd1530'), 16811);
});

Deno.test('payday pay: a ₱1,000+ transfer near a payday counts when the pay itself is missing', () => {
   // Without the Nov 30 pay, the ₱1,170 on Dec 1 is the biggest deposit in that payday's window.
   assertEquals(
      paydayPayPhp(
         rows.filter((r) => r.date !== '2026-11-30'),
         '2026-11-01',
         '2026-12-01',
         'd1530'
      ),
      17981
   );
});

Deno.test('payday pay: small deposits are not pay; nothing on any payday is no figure', () => {
   assertEquals(
      paydayPayPhp(
         [
            { date: '2026-11-15', amount: 600 },
            { date: '2026-11-30', amount: 900 }
         ],
         '2026-11-01',
         '2026-11-30',
         'd1530'
      ),
      null
   );
   assertEquals(paydayPayPhp([{ date: '2026-11-08', amount: 9000 }], '2026-11-01', '2026-11-30', 'd1530'), null);
   assertEquals(paydayPayPhp([], null, null, 'end'), null);
});

Deno.test('payday pay: one deposit counts for one payday only', () => {
   // Feb 15 and Feb 28 are 13 days apart; a deposit on the 21st is near neither. A deposit on the 26th is near the 28th only.
   const feb = [
      { date: '2027-02-14', amount: 9000 },
      { date: '2027-02-26', amount: 9000 }
   ];
   assertEquals(paydayPayPhp(feb, '2027-02-01', '2027-02-28', 'd1530'), 18000);
});
