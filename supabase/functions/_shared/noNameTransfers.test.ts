// Everyone and every number here is made up.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { printsNumber, surelyTwoAccounts } from './docAccounts.ts';
import { computeMetrics, type Extracted, mergeExtracted, normalizeExtracted } from './incomeDocs.ts';
import { type BorrowerPapers, missingFor } from './borrowerPapers.ts';
import { NO_NAME_OUT, notProof } from './goalCheck.ts';
import { askedDays, heldForPaper, missingPaperFlag, missingPaperQuestion, restate, spendingAccountMissing, type SpendingDoc } from './moreAsks.ts';
import { isNoNameTransfer, noNameOut } from './noNameTransfers.ts';

const row = (date: string, amount: number, description: string, page = 1) => ({ date, amount, description, balance: null, page, source_text: description });
const doc = (transactions: ReturnType<typeof row>[], over: Record<string, unknown> = {}): Extracted => ({
   ...normalizeExtracted({ readable: true, doc_type: 'bank_statement', institution: 'LandBank', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30', transactions }),
   ...over
});
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`;
const blind = Array.from({ length: 10 }, (_, i) => row(day(i + 2), -1000, 'DM INTER-BANK FUND TRANSFER'));
const number = (value: string) => ({ fields: [{ key: 'account_last4', label: 'Account', value, page: 1, source_text: value }] as unknown as Extracted['fields'] });
const find = (docs: SpendingDoc[]) => spendingAccountMissing(docs, surelyTwoAccounts, printsNumber);

Deno.test('a transfer that says neither who nor where', () => {
   for (const d of ['DM INTER-BANK FUND TRANSFER', 'InstaPay Transfer - TRANSFER TO OTHER BANK', 'Debit Online Transfer', 'Instapay Principal Amount', 'Fund Transfer - Instapay 88123456']) assert(isNoNameTransfer({ amount: -500, description: d }), d);
   for (const d of ['Transfer to Lito M. GCash', 'MA***O S. Transfer', 'Transfer from 5550001111 to 5550002222', 'Sent via InstaPay GXI ****1234', 'Interbank transfer fee', 'ATM withdrawal', 'QR payment transfer', 'Transfer to 09170000001'])
      assert(!isNoNameTransfer({ amount: -500, description: d }), d);
   // Money in, and a line whose printed text does carry the name.
   assert(!isNoNameTransfer({ amount: 500, description: 'Fund transfer' }));
   assert(!isNoNameTransfer({ amount: -500, description: 'Fund transfer', source_text: 'Fund transfer Lito Reyes' }));
});
Deno.test('only when it is most of the money out of a peso bank account', () => {
   assertEquals(noNameOut(doc(blind)), { n: 10, php: 10_000, out: 10_000 });
   assertEquals(noNameOut(doc([...blind, row(day(20), -9000, 'Sari Store Marikina')])), null);
   assertEquals(noNameOut(doc(blind.slice(0, 5))), null);
   assertEquals(noNameOut(doc(blind, { currency: 'USD' })), null);
   assertEquals(noNameOut(doc(blind, { doc_type: 'gcash_history' })), null);
});
Deno.test('asked for the other account; its history over the same days closes it, the same account again does not', () => {
   const gcash = (over = {}) => doc([row(day(3), 1000, 'Received'), row(day(4), -900, 'Market')], { doc_type: 'gcash_history', institution: 'GCash', ...over });
   const m = find([doc(blind)])!;
   assertEquals([m.n, m.unsure], [10, false]);
   assertEquals(find([gcash(), doc(blind)]), null);
   assertEquals(find([doc(blind), gcash()]), null);
   assert(find([gcash({ period_start: '2026-08-01', period_end: '2026-08-31' }), doc(blind)]));
   assert(find([gcash({ period_start: day(1), period_end: day(4) }), doc(blind)]));
   assert(find([doc([row(day(2), -5, 'Shop')], number('1111')), doc(blind, number('1111'))]));
   assertEquals(find([doc([row(day(2), -5, 'Shop')], number('2222')), doc(blind, number('1111'))]), null);
   assertEquals(find([doc([row(day(2), -5, 'Shop')], { institution: 'BPI' }), doc(blind)]), null);
   // A name the reader made up is not a second bank.
   assert(find([doc([row(day(2), -5, 'Shop')], { institution: 'Bank app' }), doc(blind)]));
   // The team said yes to it as it is.
   assertEquals(find([{ ...doc(blind), settled: true }]), null);
});
Deno.test('a bank history with no number after our ask goes to a person, and the open ask is taken off', () => {
   const m = find([doc([row(day(2), -5, 'Shop')]), { ...doc(blind), asked: true }])!;
   assert(m.unsure);
   const first = missingPaperFlag({ ...m, unsure: false });
   const q = missingPaperQuestion({ ...m, unsure: false }, 'Philippines', '2026-12-31');
   const next = restate({ flags: [first], questions: [q], answers: [] }, [m])!;
   assertEquals(next.questions, null);
   assert(heldForPaper(next.flags));
   // The right history came in: hold and ask both go.
   assertEquals(restate({ flags: [first], questions: [q], answers: [] }, []), { flags: [], ai_note: null, questions: null });
});
Deno.test('worked out over the person: a sign-up history counts, and a yes from the team settles what came before it', () => {
   const send = (id: string, at: string, extracted: Extracted, decision: string | null = null) => ({ id, created_at: at, status: 'done', verdict: null, decision, extracted });
   const b = (over: Partial<BorrowerPapers>): BorrowerPapers => ({ on: true, phones: [], sends: [], signUp: [], reading: [], ...over });
   const keys = (x: BorrowerPapers) => missingFor(x, 'a').map((m) => m.key);
   const slip = doc([row(day(2), 5000, 'Net pay')], { doc_type: 'payslip' });
   assertEquals(keys(b({ sends: [send('a', '2026-12-01', slip)], signUpBank: [doc(blind)] })), ['spending_account']);
   assertEquals(keys(b({ sends: [send('b', '2026-12-02', doc(blind), 'approved'), send('a', '2026-12-01', doc(blind))], signUpBank: [doc(blind)] })), []);
   assertEquals(keys(b({ sends: [send('a', '2026-12-03', doc(blind)), send('b', '2026-12-02', doc(blind), 'approved')] })), ['spending_account']);
   assertEquals(keys(b({ on: false, sends: [send('a', '2026-12-03', doc(blind))] })), []);
});
Deno.test('goal check: "where the money goes" is not shown, the other goals stay', () => {
   const goals = notProof([{ goal: 'spending', result: 'proven', because: 'Transfers out' }, { goal: 'income', result: 'proven', because: 'Payroll' }], ['spending'], NO_NAME_OUT);
   assertEquals(goals.map((g) => g.result), ['missing', 'proven']);
});
Deno.test('the question never says betting, and does not blame', () => {
   const q = missingPaperQuestion({ key: 'spending_account', n: 10, php: 10_000, out: 10_000, unsure: false }, 'Philippines', '2026-12-31');
   assertEquals([q.id, q.kind], ['p9', 'file']);
   assert(!/bet|gambl|casino|sugal|hide|hidden/i.test(`${q.en} ${q.local} ${q.team}`));
});

const T = 'FUND TRANSFER';
const shots = (closing: number | null) => {
   // Newest photo first, each photo oldest row first. Really 9 x 1,000 on the 21st and 11 x 100 on the 16th.
   const many = (n: number, d: string, a: number, page: number) => Array.from({ length: n }, () => row(d, a, T, page));
   const part = (rows: ReturnType<typeof row>[], end: number | null) => doc(rows, { closing_balance: end, opening_balance: null, period_start: null, period_end: null });
   return [
      part(many(6, day(21), -1000, 1), closing),
      part(many(4, day(21), -1000, 2), null),
      part([...many(2, day(16), -100, 3), row(day(18), 9000.5, 'PAYROLL', 3)], null),
      part([...many(8, day(16), -100, 4)], null),
      part([row(day(14), 1100, 'CASH IN', 5), row(day(16), -100, T, 5)], null)
   ];
};
const count = (d: Extracted, a: number) => d.transactions.filter((t) => t.amount === a).length;
Deno.test('real rows taken for copies come back when the closing balance proves them, no more than it proves', () => {
   const m = mergeExtracted(shots(0.5));
   assertEquals([count(m, -1000), count(m, -100), m.rows_put_back], [9, 11, 6]);
   // No balance to prove it with: as before.
   const none = mergeExtracted(shots(null));
   assertEquals([count(none, -1000), count(none, -100), none.rows_put_back], [6, 8, undefined]);
   // Enough money left at the end: nothing is proven.
   assertEquals(mergeExtracted(shots(5000)).rows_put_back, undefined);
});
Deno.test('payroll with another amount each time is pay; the extra one days later is not a payday', () => {
   const pay = (rows: Array<[number, number, string?]>) => computeMetrics(doc(rows.map(([d, a, w]) => row(day(d), a, w ?? 'CM PAYROLL')))).pay;
   assertEquals(pay([[1, 10_000], [15, 14_000], [18, 22_000]])?.monthly, 24_000);
   assertEquals(pay([[15, 14_000]]), null);
   assertEquals(pay([[1, 10_000], [15, 14_000, 'Received from Lito']]), null);
   assertEquals(pay([[1, 2_000], [15, 14_000]]), null);
   assertEquals(pay([[1, 10_000], [15, 14_000, 'SALARY LOAN']]), null);
   // Every week: not this rule.
   assertEquals(pay([[1, 3_000], [8, 4_000], [15, 5_000], [22, 6_000]]), null);
});
Deno.test('the question names the exact days, never "the last 30 days"', () => {
   assertEquals(askedDays('2026-12-31').en, 'December 2 to December 31, 2026');
   assertEquals(askedDays('2026-12-31').fil, 'December 2 hanggang December 31, 2026');
   assertEquals(askedDays('2026-12-31').id, '2 Desember sampai 31 Desember 2026');
   // Over New Year both years are said.
   assertEquals(askedDays('2027-01-05').en, 'December 7, 2026 to January 5, 2027');
   const asks = [
      missingPaperQuestion({ key: 'spending_account', n: 10, php: 10_000, out: 10_000, unsure: false }, 'Philippines', '2026-12-31'),
      missingPaperQuestion({ key: 'other_account', last4: '0002', moneyIn: 900, moneyOut: 0, unsure: false }, 'Philippines', '2026-12-31')
   ];
   for (const q of asks) {
      assert(q.en.includes('from December 2 to December 31, 2026') && q.local!.includes('mula December 2 hanggang December 31, 2026'), q.en);
      assert(!/30 days/.test(`${q.en} ${q.local} ${q.team}`));
   }
   assert(missingPaperQuestion({ key: 'other_account', last4: '0002', moneyIn: 900, moneyOut: 0, unsure: false }, 'Indonesia', '2026-12-31').local!.includes('dari 2 Desember sampai 31 Desember 2026'));
});
Deno.test('with two months of bank history, exactly the days we asked for close it; a few days do not', () => {
   const bank = doc(blind, { period_start: '2026-10-31', period_end: '2026-12-27' });
   const gcash = (from: string, to: string) => doc([row(from, 1000, 'Received'), row(to, -900, 'Market')], { doc_type: 'gcash_history', institution: 'GCash', period_start: from, period_end: to });
   assertEquals(find([gcash('2026-12-02', '2026-12-31'), bank]), null);
   // Half of all the days still counts, as before.
   assertEquals(find([gcash('2026-10-31', '2026-11-30'), bank]), null);
   assert(find([gcash('2026-12-20', '2026-12-31'), bank]));
   assert(find([gcash('2026-11-01', '2026-11-20'), bank]));
});
