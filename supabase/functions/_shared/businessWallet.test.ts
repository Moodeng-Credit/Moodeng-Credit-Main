// Business wallets (businessWallet.ts): made-up statements only (numbers 0900 000 00xx are not real).
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { walletAsk, WALLET_ASK_START, walletCheck, walletLines, walletParty, walletRead } from './businessWallet.ts';
import { computeMetrics, type Extracted, monthlyIncome, notIncomeRows, runChecks } from './incomeDocs.ts';
import { intakeWallet, intakeWalletLines } from './intakePlacement.ts';
import { incomeShare, toIntakeRead } from './intakeRead.ts';
import { statementIncomeRead, statementLooksOff, type IntakeAnswers, type IntakeRead } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';

const OWN = '09000000001';
const num = (i: number) => `090000001${String(i).padStart(2, '0')}`;
const row = (date: string, amount: number, description: string) => ({ date, description, amount, balance: null, page: 1, source_text: `${date} 10:00 AM ${description} ${Math.abs(amount)}.00` });
const fromN = (date: string, i: number, php: number) => row(date, php, `Transfer from ${num(i)} to ${OWN}`);
const toN = (date: string, i: number, php: number) => row(date, -php, `Transfer from ${OWN} to ${num(i)}`);
const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;

/**
 * A seller's month: 6 numbers trade money both ways (₱10,000 in and ₱10,000 out each: ₱60,000 round), 12 customers
 * pay ₱500 four times (₱24,000, nothing sent back), and one supplier is only ever paid (₱20,000).
 */
const seller = () => {
   const tx: ReturnType<typeof row>[] = [];
   for (let i = 0; i < 6; i++) {
      tx.push(fromN(day(1 + i * 4), i, 4000), toN(day(2 + i * 4), i, 7000), fromN(day(3 + i * 4), i, 6000), toN(day(4 + i * 4), i, 3000));
   }
   for (let c = 0; c < 12; c++) for (let k = 0; k < 4; k++) tx.push(fromN(day(1 + ((c * 2 + k * 7) % 28)), 20 + c, 500));
   for (let k = 0; k < 4; k++) tx.push(toN(day(5 + k * 7), 50, 5000));
   return tx.sort((a, b) => a.date.localeCompare(b.date));
};
const docOf = (transactions: ReturnType<typeof row>[]): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: null,
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions,
   visual_anomalies: []
});

Deno.test('walletParty: the other number on a wallet-to-wallet row, nothing for banks and names', () => {
   assertEquals(walletParty(fromN(day(1), 3, 500)), '9000000103');
   assertEquals(walletParty(toN(day(1), 3, 500)), '9000000103');
   assertEquals(walletParty(row(day(1), 500, 'Received GCash from BPI with account ending in 4676')), null);
   assertEquals(walletParty(row(day(1), -500, 'Payment to Globe Telecom')), null);
   // +63 and 09 are the same wallet.
   assertEquals(walletParty(row(day(1), 500, `Transfer from +63 900 000 0103 to ${OWN}`)), '9000000103');
});

Deno.test('back and forth: per number, only what was not sent back still counts; no peso is taken out twice', () => {
   const tx = seller();
   const out = notIncomeRows(tx);
   const by = Object.fromEntries(out.map((x) => [x.kind, x.total]));
   assertEquals(by.back_and_forth, 60000);
   // Everything taken out is never more than the row it came from, whatever else matched.
   const m = computeMetrics(docOf(tx));
   assertEquals(m.total_in, 84000);
   assert(out.reduce((s, x) => s + x.total, 0) <= m.total_in);
   assert((m.income_in as number) <= (m.total_in - 60000) / (30 / 30.4) + 0.01);
   assertEquals(monthlyIncome(m), m.income_in);
   // A number that only pays them (a customer, an employer) loses nothing; one that got more back than it sent loses all.
   assertEquals(notIncomeRows([fromN(day(1), 1, 9000), fromN(day(15), 1, 9000)]), []);
   assertEquals(notIncomeRows([fromN(day(1), 1, 2000), toN(day(2), 1, 5000)]), [{ kind: 'back_and_forth', total: 2000, refs: ['T1'] }]);
   // Sent back only part: the rest of that row is still theirs.
   assertEquals(notIncomeRows([fromN(day(1), 1, 5000), toN(day(9), 1, 1500)]), [{ kind: 'back_and_forth', total: 1500, refs: ['T1'] }]);
   // The same amount out the next day to ANOTHER number after a part went back: only the rest is "in and out".
   const both = notIncomeRows([fromN(day(1), 1, 5000), toN(day(9), 1, 1500), toN(day(2), 2, 5000)]);
   assertEquals(both.reduce((s, x) => s + x.total, 0), 5000);
});

Deno.test('walletRead: a busy wallet with no pay line is a business; a big back-and-forth share is money passing through', () => {
   const w = walletRead(seller());
   assert(w);
   assertEquals([w.payments_in, w.senders, w.two_way, w.in_php, w.out_php, w.back_forth_php], [60, 18, 6, 84000, 80000, 60000]);
   assert(w.business && w.passing);
   // With a pay line it is never called a business.
   assertEquals(walletRead(seller(), true)?.business, false);
   // An ordinary wallet: a salary, a few friends.
   const plain = walletRead([row(day(15), 12000, 'ACME PAYROLL'), fromN(day(3), 1, 500), toN(day(4), 2, 300), row(day(16), -9000, 'ATM withdrawal')]);
   assert(plain && !plain.business && !plain.passing);
   assertEquals(walletLines(plain), []);
   const lines = walletLines(w);
   assert(lines[0].includes('Looks like a business wallet: 60 payments in from 18 senders'));
   assert(lines[1].includes('₱60,000 of the ₱84,000 in (71%) went back and forth with 6 of the same numbers'));
   // The team is told on the loan's own income proof too, as information only.
   const doc = docOf(seller());
   const flag = runChecks(doc, computeMetrics(doc), { pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null, now: Date.parse('2026-12-01') }).find((f) => f.code === 'business_wallet');
   assertEquals(flag?.severity, 'info');
   assert(flag?.detail.startsWith('Looks like a business wallet'));
});

Deno.test('walletCheck + walletAsk: their own numbers against the wallet; one question when it is 2x or more', () => {
   const w = walletRead(seller());
   // Said sales of ₱24,000 and keeps ₱10–14k; ₱84,000 came in over 28 days: 3.8x a month.
   const c = walletCheck(w, { salesPhp: 24000, keepLoPhp: 10000, keepHiPhp: 14000 }, 24000);
   assert(c?.ask);
   assert(c.line.includes('Said sales of ₱24,000 a month, keeps ₱10,000–₱14,000'));
   assert(c.line.includes('the wallet shows ₱84,000 in over 28 days, ₱24,000 a month after cleaning (3.8× what they said)'));
   const q = walletAsk(w, c);
   assert(q?.en.startsWith(WALLET_ASK_START));
   assertEquals(q?.en, 'In your GCash history, about ₱84,000 came in and about ₱80,000 went out in 28 days. What is this money for, and how much of it do you keep for yourself each month?');
   assert(q?.local.includes('₱84,000'));
   // Said sales of ₱60,000: the wallet fits what they said, nothing to ask.
   const fits = walletCheck(w, { salesPhp: 60000, keepLoPhp: 14000, keepHiPhp: 20000 }, 24000);
   assert(fits && !fits.ask && fits.line.endsWith('That fits.'));
   assertEquals(walletAsk(w, fits), null);
   // An ordinary wallet, or nothing said: no line, no question.
   assertEquals(walletCheck(walletRead([fromN(day(1), 1, 500)]), { salesPhp: 100, keepLoPhp: null, keepHiPhp: null }, null), null);
   assertEquals(walletCheck(w, { salesPhp: null, keepLoPhp: null, keepHiPhp: null }, null), null);
});

Deno.test('sign-up: the statement shows the cleaned figure, is not set aside as a misread, and the tier stays on what they said', () => {
   const tx = seller();
   const doc = docOf(tx);
   assertEquals(incomeShare(computeMetrics(doc)), 0.286);
   // "In and out again within a day" stays in at sign-up (pay cashed out the same day is common).
   assertEquals(incomeShare({ total_in: 10000, not_income: [{ kind: 'in_and_out', total: 6000, refs: [] }] }), 1);
   const read = {
      readable: true,
      problem: null,
      doc_type: 'gcash_history',
      holder_name: null,
      institution: 'GCash',
      currency: 'PHP',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      months_covered: 1,
      transactions: tx.length,
      monthly_in: 84000,
      monthly_income_usd: null,
      net_pay: null,
      warnings: []
   };
   const r = { ...toIntakeRead('gcash', 't/intake-gcash-1.pdf', read, doc, { today: '2026-12-01' }), statement: true as const } as IntakeRead;
   assertEquals(r.monthly_php, 24024); // 84,000 × 0.286: the customers' money, not the ₱84,000 that went through
   assertEquals(r.income_share, 0.286);
   assert(r.wallet?.business && r.wallet.passing);
   // No number or name of anyone else is kept with the wallet's picture.
   assert(!/09\d{9}/.test(JSON.stringify(r.wallet)));
   // They said ₱20–25k: twice the old misread line (a figure under a quarter of the money in), but it is not a misread.
   const a: IntakeAnswers = { work: 'sell', band: 'b20', sales: 24000, gcash: { files: [{ path: 't/intake-gcash-1.pdf', name: 's', mime: 'application/pdf', size: 1 }] } };
   const low = { ...r, monthly_php: 9000, income_share: 0.1 };
   assert(!statementLooksOff(a, low, 9000));
   assert(statementLooksOff(a, { ...low, income_share: undefined }, 9000)); // without cleaning, the old rule is unchanged
   assertEquals(statementIncomeRead(a, { gcash: r })?.monthly_php, 24024);
   const result = evaluateIntake(a, { gcash: r });
   assertEquals([result.said, result.tier, result.shownPhp], ['b20', 'b20', 24024]);
   // The team's lines and the one question.
   const w = intakeWallet(a, { gcash: r }, result);
   assert(w.ask?.en.includes('about ₱84,000 came in'));
   const lines = intakeWalletLines(w);
   assertEquals(lines.length, 3);
   assert(lines[2].includes('Said sales of ₱24,000 a month, keeps ₱20,000–₱25,000'));
   // Someone with a job and an ordinary wallet: nothing.
   assertEquals(intakeWalletLines(intakeWallet({ work: 'job', band: 'b14' }, { gcash: { ...r, wallet: null } }, result)), []);
});
