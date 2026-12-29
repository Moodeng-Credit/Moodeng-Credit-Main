import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { keptPay, namedPayPhp, paydayPayAll, paydayPayPhp, paydaysIn, payOnDays, withoutOneTime } from './paydayPay.ts';

// Synthetic rows only (no real borrower data). Shaped like a statement that was misread: pay arrives
// as a transfer of a different amount each payday, with friends' transfers and small own transfers around it.
const rows = [
   { date: '2026-11-01', amount: 2000 },
   { date: '2026-11-02', amount: 5000 },
   { date: '2026-11-06', amount: 1260 },
   { date: '2026-11-12', amount: 1000 },
   { date: '2026-11-14', amount: 17240 },
   { date: '2026-11-17', amount: 1000 },
   { date: '2026-11-19', amount: 3000 },
   { date: '2026-11-20', amount: -20000 },
   { date: '2026-11-30', amount: 9310 },
   { date: '2026-12-01', amount: 1260 }
];

Deno.test('paydays: the 15th and 30th (the last day in February), or the month end', () => {
   assertEquals(paydaysIn('2026-11-01', '2026-12-01', 'd1530'), ['2026-11-15', '2026-11-30']);
   assertEquals(paydaysIn('2027-02-01', '2027-03-20', 'd1530'), ['2027-02-15', '2027-02-28', '2027-03-15']);
   assertEquals(paydaysIn('2026-11-01', '2026-12-01', 'end'), ['2026-11-30']);
   assertEquals(paydaysIn('2026-12-01', '2026-11-01', 'end'), []);
});

Deno.test('payday pay: the biggest deposit near each payday, not all the money in', () => {
   assertEquals(paydayPayPhp(rows, '2026-11-01', '2026-12-01', 'd1530'), 26550);
   assertEquals(paydayPayPhp(rows, '2026-11-01', '2026-12-01', 'end'), 9310);
   assertEquals(paydayPayAll(rows, '2026-11-01', '2026-12-01'), { d1530: 26550, end: 9310 });
   // No dates given: the rows' own first and last day.
   assertEquals(paydayPayPhp(rows, null, null, 'd1530'), 26550);
});

Deno.test('payday pay: a payday with no deposit counts as none, unless the statement ends before its window does', () => {
   const noSecond = rows.filter((r) => r.date !== '2026-11-30' && r.date !== '2026-12-01');
   // Nov 30's window (27th to Dec 3) runs past Dec 1: maybe not on the statement yet, so only the 15th counts.
   assertEquals(paydayPayPhp(noSecond, '2026-11-01', '2026-12-01', 'd1530'), 34480);
   // A statement running to Dec 10 covers that window: the missing payday halves the month.
   assertEquals(paydayPayPhp(noSecond, '2026-11-01', '2026-12-10', 'd1530'), 17240);
});

Deno.test('payday pay: a ₱1,000+ transfer near a payday counts when the pay itself is missing', () => {
   // Without the Nov 30 pay, the ₱1,260 on Dec 1 is the biggest deposit in that payday's window.
   assertEquals(paydayPayPhp(rows.filter((r) => r.date !== '2026-11-30'), '2026-11-01', '2026-12-01', 'd1530'), 18500);
});

Deno.test('payday pay: small deposits are not pay; nothing on any payday is no figure', () => {
   assertEquals(paydayPayPhp([{ date: '2026-11-15', amount: 600 }, { date: '2026-11-30', amount: 900 }], '2026-11-01', '2026-11-30', 'd1530'), null);
   assertEquals(paydayPayPhp([{ date: '2026-11-08', amount: 9000 }], '2026-11-01', '2026-11-30', 'd1530'), null);
   assertEquals(paydayPayPhp([], null, null, 'end'), null);
});

Deno.test('payday pay: one deposit counts for one payday only', () => {
   // Feb 15 and Feb 28 are 13 days apart; a deposit on the 21st is near neither. A deposit on the 26th is near the 28th only.
   const feb = [{ date: '2027-02-14', amount: 9000 }, { date: '2027-02-26', amount: 9000 }];
   assertEquals(paydayPayPhp(feb, '2027-02-01', '2027-02-28', 'd1530'), 18000);
});

// ── 2026-12-24: three people read at about half their pay (made-up amounts, the same shapes) ──────────
const named = (list: Array<[string, number]>) => list.map(([date, amount]) => ({ date, amount, named: true }));

Deno.test('payday pay: a payday on days no paper shows is not "no pay"', () => {
   // Photos of Nov 16-20 and Dec 6-18; paid around the 5th and 20th. Dec 5 is on no paper.
   const seen = [{ from: '2026-11-16', to: '2026-11-20' }, { from: '2026-12-06', to: '2026-12-18' }];
   const pay = named([['2026-11-19', 12900], ['2026-12-18', 12100]]);
   assertEquals(paydayPayPhp(pay, null, null, 'd1530', seen), 25000);
   // The same without the word payroll on the lines: found near the 15th only, and still never "no pay" for unseen days.
   const plain = pay.map(({ date, amount }) => ({ date, amount }));
   assertEquals(paydayPayPhp(plain, null, null, 'd1530', seen), 24200);
});

Deno.test('payday pay: payroll on the 5th and 20th is read on the days it lands, a 13th month left out', () => {
   const pay = named([
      ['2026-09-04', 17000],
      ['2026-09-18', 24000],
      ['2026-10-02', 15500],
      ['2026-10-19', 30000],
      ['2026-11-04', 16000],
      ['2026-11-19', 19500],
      ['2026-12-03', 62000],
      ['2026-12-18', 24000]
   ]);
   // (17000 + 24000 + 15500 + 30000 + 16000 + 19500 + 24000) / 7 × 2; the ₱62,000 has the 13th month in it.
   assertEquals(paydayPayPhp(pay, '2026-09-01', '2026-12-24', 'd1530'), 41714);
   // Twice a month is twice a month, even when they answered "end of the month".
   assertEquals(paydayPayPhp(pay, '2026-09-01', '2026-12-24', 'end'), 41714);
});

Deno.test('payday pay: two payroll lines for one payday are one payday, days apart or not', () => {
   const pay = named([
      ['2026-10-30', 7400],
      ['2026-10-30', 7200],
      ['2026-11-13', 6700],
      ['2026-11-13', 7500],
      ['2026-11-27', 8400],
      ['2026-12-01', 8100],
      ['2026-12-15', 8700],
      ['2026-12-15', 7500]
   ]);
   assertEquals(paydayPayPhp(pay, '2026-10-28', '2026-12-18', 'd1530'), 30750);
});

Deno.test('payday pay: payroll that really stopped still counts as months without pay', () => {
   const pay = named([['2026-10-15', 10000], ['2026-10-30', 10000]]);
   // Every day to Dec 20 is on the statement and no more pay came: 3 missed paydays.
   assertEquals(paydayPayPhp(pay, '2026-10-10', '2026-12-20', 'd1530'), 8000);
   // One of three missing in the middle.
   assertEquals(paydayPayPhp(named([['2026-11-15', 10000], ['2026-12-15', 10000]]), '2026-11-12', '2026-12-18', 'd1530'), 13333);
});

Deno.test('payday pay: a small "payroll" line among much more money is not the pay; weekly pay is left to the old rule', () => {
   const mixed = rows.map((r) => (r.date === '2026-11-06' ? { ...r, named: true } : r));
   assertEquals(namedPayPhp(mixed, '2026-11-01', '2026-12-01', 'd1530'), null);
   assertEquals(paydayPayPhp(mixed, '2026-11-01', '2026-12-01', 'd1530'), 26550);
   const weekly = named([['2026-11-07', 4000], ['2026-11-14', 4000], ['2026-11-21', 4000], ['2026-11-28', 4000]]);
   assertEquals(namedPayPhp(weekly, '2026-11-01', '2026-11-30', 'd1530'), null);
});

Deno.test('payday pay: the paydays they tell us are found in the deposits we kept, or not at all', () => {
   const plain = [
      { date: '2026-11-05', amount: 11000 },
      { date: '2026-11-12', amount: 1500 },
      { date: '2026-11-20', amount: 13000 },
      { date: '2026-12-04', amount: 11500 }
   ];
   const seen = [{ from: '2026-11-01', to: '2026-12-10' }];
   const kept = keptPay(plain, seen);
   assertEquals(kept.pay_rows.length, 4);
   assertEquals(payOnDays(kept, [5, 20]), { php: 23667, paydays: 3 });
   // Days with nothing near them, one deposit only, or no days: their papers do not show it.
   assertEquals(payOnDays(kept, [26]), null);
   assertEquals(payOnDays({ pay_rows: kept.pay_rows.slice(0, 1), pay_seen: seen }, [5, 20]), null);
   assertEquals(payOnDays(kept, []), null);
   assertEquals(payOnDays({}, [5, 20]), null);
});

Deno.test('paydays they told us: a 13th month is never their usual pay', () => {
   const seen = [{ from: '2026-10-20', to: '2026-12-12' }];
   // The 13th month on its own line the day after payday, and a bigger transfer next to a payday.
   const dayAfter = [
      { d: '2026-11-10', php: 16000, n: 1 as const },
      { d: '2026-11-11', php: 25000 },
      { d: '2026-11-25', php: 16500, n: 1 as const },
      { d: '2026-12-10', php: 17000, n: 1 as const },
      { d: '2026-12-11', php: 30000, n: 1 as const }
   ];
   assertEquals(payOnDays({ pay_rows: dayAfter, pay_seen: seen }, [10, 25])?.php, 24750);
   // In one payday with the pay: that payday is left out.
   const inOne = [
      { d: '2026-11-04', php: 16000, n: 1 as const },
      { d: '2026-11-19', php: 20000, n: 1 as const },
      { d: '2026-12-04', php: 62000, n: 1 as const }
   ];
   assertEquals(payOnDays({ pay_rows: inOne, pay_seen: [{ from: '2026-11-01', to: '2026-12-08' }] }, [4, 19])?.php, 36000);
   // Pay in two lines on one day counts whole.
   const two = [
      { d: '2026-11-15', php: 7000, n: 1 as const },
      { d: '2026-11-15', php: 6500, n: 1 as const },
      { d: '2026-11-30', php: 7000, n: 1 as const },
      { d: '2026-11-30', php: 7100, n: 1 as const }
   ];
   assertEquals(payOnDays({ pay_rows: two, pay_seen: [{ from: '2026-11-10', to: '2026-12-04' }] }, [15, 30])?.php, 27600);
});

Deno.test('payday pay: one payroll payday on its own is never doubled into a month', () => {
   const one = [
      { date: '2026-11-25', amount: 11000 },
      { date: '2026-12-11', amount: 28000, named: true }
   ];
   assertEquals(namedPayPhp(one, '2026-11-24', '2026-12-23', 'd1530'), null);
   // The rule for any deposit: nothing near the 15th or the 30th here, so no figure rather than ₱56,000.
   assertEquals(paydayPayPhp(one, '2026-11-24', '2026-12-23', 'd1530'), null);
});

Deno.test('payday pay: a one-time extra beside one payday is not monthly pay', () => {
   // The usual pay about 9,000; on the 27th a second payroll line of 6,000 (a 13th month, say).
   const pay = named([['2026-11-27', 10000], ['2026-11-27', 6000], ['2026-12-11', 9000]]);
   assertEquals(paydayPayPhp(pay, '2026-11-22', '2026-12-16', 'd1530'), 19000);
   const kept = keptPay(pay, [{ from: '2026-11-22', to: '2026-12-16' }]);
   assertEquals(payOnDays(kept, [11, 27])?.php, 19000);
});

Deno.test('payday pay: two lines stay added up when they are the pay, or when nothing tells them apart', () => {
   // Pay and allowance every payday; the sum came on another payday too; nothing to compare with; neither is the usual pay.
   const same = (list: Array<[string, number]>) => assertEquals(withoutOneTime(named(list)).length, list.length);
   same([['2026-11-15', 8000], ['2026-11-15', 3000], ['2026-11-30', 8000], ['2026-11-30', 3000], ['2026-12-15', 8000]]);
   same([['2026-10-15', 9000], ['2026-10-30', 4000], ['2026-10-31', 5000], ['2026-11-15', 4000]]);
   same([['2026-12-10', 11000], ['2026-12-14', 11500]]);
   same([['2026-11-15', 20000], ['2026-11-30', 9000], ['2026-11-30', 7000]]);
});
