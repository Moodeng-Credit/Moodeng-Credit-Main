import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { type MoneyKind, moneyReason, moneyReasonLine, oddMoney } from './moneyReason.ts';
import { computeMetrics, type Extracted, runChecks } from './incomeDocs.ts';

// Made-up histories: one wallet (09000000001) and numbers that do not exist.
const ME = '09000000001';
const no = (n: number) => `0900001${String(n).padStart(4, '0')}`;
const on = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;
const row = (d: number, amount: number, description: string) => ({ date: on(d), amount, description, balance: null, page: null, source_text: description });
const got = (d: number, amount: number, n: number) => row(d, amount, `Transfer from ${no(n)} to ${ME}`);
const sent = (d: number, amount: number, n: number) => row(d, -amount, `Transfer from ${ME} to ${no(n)}`);
const many = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const day = (i: number) => 1 + (i % 28);
const kind = (rows: ReturnType<typeof row>[], own?: Parameters<typeof moneyReason>[1]): MoneyKind | null => moneyReason(rows, own)?.kind ?? null;

Deno.test('many people pay in and most goes out to one place: collecting for somebody, with the question', () => {
   const rows = [...many(40, (i) => got(day(i), 3000 + i, i)), ...many(4, (i) => row(7 * (i + 1), -28_000, 'Sent to Test Supply Coop BDO 1234'))];
   const r = moneyReason(rows)!;
   assertEquals([r.kind, r.or], ['collecting', 'business']);
   assertEquals(moneyReasonLine(r), 'Most likely collecting payments for somebody else: 40 people paid in, 100% of what went out went to one place. Could also be a small business or online selling.');
   assertStringIncludes(r.ask!, 'Do you collect payments for somebody?');
   // The place that also pays in is their own bank account, not somebody they collect for.
   const own = [...many(40, (i) => got(day(i), 3000 + i, i)), ...many(4, (i) => row(7 * (i + 1), -28_000, 'Sent GCash to Test Bank with account ending in 1234')), row(3, 500, 'Received GCash from Test Bank with account ending in 1234')];
   assertEquals(kind(own), 'business');
});

Deno.test('each shape has its own reason', () => {
   const out = many(10, (i) => sent(day(i * 2), 900, 500 + i));
   const cases: Array<[MoneyKind, ReturnType<typeof row>[]]> = [
      ['pay', [row(5, 40_000, 'PAYROLL CREDIT'), row(20, 40_000, 'PAYROLL CREDIT'), ...out]],
      ['load', [...many(20, (i) => row(day(i), -50, `Buy Load Transaction for ${no(i)}`)), ...many(12, (i) => got(day(i), 60, i))]],
      ['crypto', [...many(6, (i) => row(day(i * 4), -9000, 'Payment to PDAX')), ...many(6, (i) => got(day(i * 4), 9500, i))]],
      ['paluwagan', [...many(8, (i) => got(10 + (i % 2), 1000, i)), sent(12, 8000, 90), got(1, 300, 70), sent(27, 100, 71)]],
      ['back_and_forth', [...many(8, (i) => got(day(i * 3), 5000, i)), ...many(8, (i) => sent(day(i * 3), 5000, i))]],
      ['borrowing', [...many(3, (i) => row(5 + i, 5000, 'GLoan Disbursement')), ...many(5, (i) => got(day(i * 4), 900, i)), ...out]],
      ['few_payers', [row(3, 60_000, 'Received from Test Client Inc'), row(18, 60_000, 'Received from Test Client Inc'), ...out]],
      ['business', [...many(30, (i) => got(day(i), 700 + i, i)), ...many(4, (i) => row(6 * (i + 1), -150, 'Payment to J&T EXPRESS'))]]
   ];
   for (const [want, rows] of cases) assertEquals(kind(rows), want);
});

Deno.test('their own name in any order is their own money', () => {
   const rows = [row(2, 30_000, 'Dela Test, Ana Maria Transfer'), row(9, 30_000, 'Ana Maria Dela Test Transfer'), ...many(10, (i) => got(day(i * 2), 900, i))];
   assertEquals([kind(rows, { holder: 'ANA MARIA DELA TEST' }), kind(rows, { php: 60_000 })], ['own_accounts', 'own_accounts']);
});

Deno.test('look-alikes: load for themselves, equal amounts that are no pot, transfers without a name', () => {
   const mine = many(25, (i) => row(day(i), -50, `Buy Load Transaction for ${no(1)}`));
   assertEquals(kind([...mine, ...many(8, (i) => got(day(i * 3), 900 + i, i))]), null);
   // ₱1,000 is a common amount: a payment out that is not the pot does not make it a paluwagan.
   assertEquals(kind([...many(8, (i) => got(10 + (i % 2), 1000, i)), sent(12, 6960, 90), got(1, 300, 70), sent(27, 100, 71)]), null);
   const unnamed = [...many(4, (i) => row(5 * (i + 1), 40_000, 'Received from Other Bank')), ...many(8, (i) => row(3 * (i + 1), -19_500, 'InstaPay Transfer - TRANSFER TO OTHER BANK'))];
   const r = moneyReason(unnamed)!;
   assertEquals(r.kind, 'passing_on');
   assertStringIncludes(moneyReasonLine(r), '₱160,000 came in and ₱156,000 went out again');
});

Deno.test('too little to go on, or ordinary money: no guess', () => {
   assertEquals([moneyReason([]), kind(many(12, (i) => got(1 + (i % 5), 9000, i))), kind(many(5, (i) => got(day(i * 6), 90_000, i)))], [null, null, null]);
   assertEquals([oddMoney(99_999, null), oddMoney(100_000, null)], [false, true]);
});

Deno.test('returning borrowers: said on the paper check, as information only', () => {
   const doc = {
      readable: true,
      unreadable_reason: null,
      doc_type: 'gcash_history',
      holder_name: null,
      institution: 'GCash',
      currency: 'PHP',
      period_start: on(1),
      period_end: on(28),
      opening_balance: null,
      closing_balance: null,
      payslip: null,
      fields: [],
      transactions: many(40, (i) => got(day(i), 3000 + i, i)),
      visual_anomalies: []
   } as unknown as Extracted;
   const ctx = { pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null, now: Date.parse('2026-12-01') };
   const flag = runChecks(doc, computeMetrics(doc), ctx).find((f) => f.code === 'money_pattern');
   assertEquals(flag?.severity, 'info');
   assertStringIncludes(flag!.detail, 'Do you sell something?');
   const slip = { ...doc, doc_type: 'payslip' } as Extracted;
   assertEquals(runChecks(slip, computeMetrics(slip), ctx).some((f) => f.code === 'money_pattern'), false);
});
