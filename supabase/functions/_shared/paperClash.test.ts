// deno test --no-lock supabase/functions/_shared/paperClash.test.ts
// Papers that can't all be true. Everyone, every company and every amount here is made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type HistoryRow, historyClash, historyClashes, payClashes, sameAccountName, sameEmployer, type SeenHistory, type SeenSlip } from './paperClash.ts';
import { paidTooEarly } from './paperFake.ts';

const row = (date: string, amount: number, balance: number | null = null): HistoryRow => ({ date: `2026-11-${date}`, amount, balance });
const history = (o: Partial<SeenHistory> = {}): SeenHistory => ({
   bank: 'SunnyBank', currency: 'PHP', account: null, name: null, from: '2026-11-01', to: '2026-11-30', open: null, close: null, rows: [], ...o
});
// A real statement: hardly any money on it.
const poor = history({ account: '4321', name: 'Lina Villar', open: 60.5, close: 7.25, rows: [row('03', -50, 10.5), row('05', -1.25, 9.25), row('05', -2, 7.25)] });
// A picture of the same account in the same days: rich.
const rich = history({ bank: 'Sunny Bank App', to: '2026-12-01', close: 120000, rows: [row('10', -8000, 40000), row('12', 20000, 60000), row('20', -5000, 55000), row('28', 65000, 120000)] });

Deno.test('two histories of one bank, the same days, balances that cannot both be true: both numbers are said', () => {
   const c = historyClash(poor, rich);
   assert(c);
   assertEquals(c.in, [0, 85000]);
   assertEquals(c.balance, [7.25, 120000]);
   assertStringIncludes(c.text, 'money in ₱0 on one, ₱85,000 on the other');
   assertStringIncludes(c.text, '₱7.25 left on one, ₱120,000 on the other');
   assertStringIncludes(c.text, 'Only one of them prints a name');
   // Two real accounts at one bank look the same: it never says fake, and leaves it to a person.
   assertStringIncludes(c.text, 'It may be two accounts');
   assertEquals(/fake|fraud|forged/i.test(c.text), false);
   // The same whichever came first.
   assertEquals(historyClash(rich, poor)?.balance, [120000, 7.25]);
});

Deno.test('two account numbers, another pocket, another bank, other days or another currency: nothing is said', () => {
   assertEquals(historyClash(poor, { ...rich, account: '9988' }), null);
   assert(historyClash(poor, { ...rich, account: 'xxxx 4321' }));
   assertEquals(historyClash(poor, { ...rich, bank: 'Sunny Bank Savings' }), null);
   assertEquals(historyClash(poor, { ...rich, bank: 'Cloudy Bank' }), null);
   assertEquals(historyClash(poor, { ...rich, bank: null }), null);
   assertEquals(historyClash(poor, { ...rich, from: '2026-10-01', to: '2026-11-02' }), null);
   assertEquals(historyClash(poor, { ...rich, currency: 'USD' }), null);
   assertEquals(sameAccountName('GCash', 'GSave by GCash'), false);
});

Deno.test('the same account read twice, or shown in parts, is no contradiction', () => {
   const again = { ...rich, close: null, rows: rich.rows.slice(1, 3).map((r) => ({ ...r, balance: null })) };
   assertEquals(historyClash(rich, again), null);
   // Our reader put its rows under the wrong dates: the same amounts next to the same balances are the same rows.
   const wrongDays = { ...rich, rows: rich.rows.map((r, i) => ({ ...r, date: `2026-11-${['02', '04', '10', '16'][i]}` })) };
   assertEquals(historyClash(rich, wrongDays), null);
   // Photos of other days of it: no row in the days they share.
   assertEquals(historyClash(poor, history({ rows: [] })), null);
   // The same file read twice, however differently.
   assertEquals(historyClashes([{ ...poor, hashes: ['a'] }, { ...rich, hashes: ['a', 'b'] }]), []);
});

Deno.test('small differences are no contradiction', () => {
   const a = history({ rows: [row('03', 500, 900), row('10', -300, 600), row('20', 400, 1000)] });
   const b = history({ rows: [row('04', 700, 1500), row('11', -200, 1300), row('21', 300, 1600)] });
   assertEquals(historyClash(a, b), null);
});

Deno.test('rows with no balance: what was left between them is not guessed', () => {
   // Only the end is known on one of them: one day is not enough, and neither prints an opening balance.
   const bare = history({ close: 90000, rows: [row('10', 3000), row('25', 2000)] });
   assertEquals(historyClash(history({ rows: [row('09', 10, 20), row('24', 10, 30)] }), bare), null);
   // Copied off a proof link: only the money in, with the balances printed at the start and the end.
   const copied = history({ open: 80000, close: 90000, rows: [row('10', 30000), row('25', 20000)], inOnly: true });
   const c = historyClash(poor, copied);
   assertEquals(c?.balance, [7.25, 90000]);
});

Deno.test('a full statement with far less money in than the screenshots of the same days', () => {
   const screens = history({ rows: [row('10', 30000), row('25', 20000)] });
   const c = historyClash(poor, screens);
   assertEquals([c?.in, c?.balance], [[0, 50000], null]);
   // Without its printed balances we can't say it shows everything.
   assertEquals(historyClash({ ...poor, open: null, close: null, rows: poor.rows.map((r) => ({ ...r, balance: null })) }, screens), null);
});

Deno.test('three histories of one bank make one line, the biggest difference', () => {
   const more = history({ rows: [row('11', 9000, 9100), row('19', 9000, 18000), row('27', 100, 18100)] });
   assertEquals(historyClashes([poor, more, rich]).map((c) => c.balance?.[1]), [120000]);
});

Deno.test('a payslip stamped PAID on a day still to come; without the stamp it is only a payday to come', () => {
   const say = paidTooEarly({ paid: 'PAID', pay_date: '2026-11-30' }, '2026-11-27');
   assertStringIncludes(say ?? '', 'already paid (“PAID”) on 30 Nov');
   assertStringIncludes(say ?? '', 'they sent it on 27 Nov');
   assertEquals(paidTooEarly({ paid: null, pay_date: '2026-11-30' }, '2026-11-27'), null);
   assertEquals(paidTooEarly({ paid: 'PAID', pay_date: '2026-11-30' }, '2026-11-29'), null);
   assertEquals(paidTooEarly({ paid: 'PAID', pay_date: '2026-11-15' }, '2026-11-27'), null);
   assertEquals(paidTooEarly({ paid: 'PAID', pay_date: null }, '2026-11-27'), null);
});

const slip = (o: Partial<SeenSlip> = {}): SeenSlip => ({ employer: 'Blue Lagoon Media LLC', currency: 'USD', net: 900, gross: 950, payday: '2026-11-30', ends: '2026-11-30', ...o });
const from = (amount: number, currency = 'USD', date: string | null = '2026-11-28', name = 'BLUE LAGOON MEDIA') => ({ from: name, amount, currency, date });

Deno.test('one pay, another amount on every paper: one line with all of them', () => {
   const [line, ...rest] = payClashes([slip()], { transfers: [from(1900, 'USD', null)], history: [from(80000, 'PHP', '2026-11-28', 'Salary Credit')] });
   assertEquals(rest, []);
   assertStringIncludes(line, 'The pay from Blue Lagoon Media LLC around 30 Nov is a different amount on their papers');
   assertStringIncludes(line, 'payslip USD 900');
   assertStringIncludes(line, 'transfer USD 1,900');
   assertStringIncludes(line, 'bank history ₱80,000');
});

Deno.test('the same payslip sent twice does not make the transfer fit', () => {
   assertEquals(payClashes([slip(), slip()], { transfers: [from(1800)], history: [] }).length, 1);
   // Two halves of a month that do make it.
   assertEquals(payClashes([slip(), slip({ payday: '2026-11-15', ends: '2026-11-15' })], { transfers: [from(1800)], history: [] }), []);
});

Deno.test('normal pay is no difference: gross, fees, the rate, paid in parts, four weeks', () => {
   const none = (slips: SeenSlip[], transfers: ReturnType<typeof from>[]) => assertEquals(payClashes(slips, { transfers, history: [] }), []);
   none([slip()], [from(950)]);
   none([slip()], [from(890)]);
   none([slip()], [from(400), from(500)]);
   const weeks = ['07', '14', '21', '28'].map((d) => slip({ net: 200, gross: 210, payday: `2026-11-${d}`, ends: `2026-11-${d}` }));
   none(weeks, [from(400, 'USD', '2026-11-14')]);
   // Pay of another month, and money from somebody else.
   none([slip()], [from(1900, 'USD', '2026-09-28')]);
   none([slip()], [from(1900, 'USD', '2026-11-28', 'Rosa Lim')]);
});

Deno.test('a row that only says "Salary Credit" is never the reason for a warning', () => {
   assertEquals(payClashes([slip()], { transfers: [], history: [from(80000, 'PHP', '2026-11-28', 'Salary Credit')] }), []);
});

Deno.test('one employer, by the words that name it', () => {
   assert(sameEmployer('Blue Lagoon Media LLC', 'From BLUE LAGOON MEDIA via Wise'));
   assertEquals(sameEmployer('Blue Lagoon Media LLC', 'Blue Harbor Foods'), false);
   assertEquals(sameEmployer('Payroll Services Inc', 'Salary Transfer'), false);
});
