import { assert, assertEquals } from 'jsr:@std/assert@1';

import type { Extracted, IncomeProofRead } from './incomeDocs.ts';
import type { IntakeAnswers } from './intakeCards.ts';
import { ageMonths, DEFAULT_LISTS, historyFacts, mergeTransactions, toLines, toList } from './intakeHistory.ts';
import { applyAnswer, evidenceOf, nextQuestion, seedState } from './intakeInterview.ts';
import { decide } from './intakeInterviewDecide.ts';
import { toIntakeRead } from './intakeRead.ts';

// Invented statements. Amounts are signed the way the reader returns them: + in, − out.
type Tx = Extracted['transactions'][number];
const tx = (date: string, amount: number, description: string, time = ''): Tx => ({
   date,
   description,
   amount,
   balance: null,
   page: 1,
   source_text: `${date} ${time} ${description}`.replace(/\s+/g, ' ')
});
const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;
const TODAY = '2026-11-30';

/** A construction worker's e-wallet: one ₱100,000 transfer in, small spending around it. */
const CONSTRUCTION: Tx[] = [
   tx(day(3), 100_000, 'Received from RVM BUILDERS'),
   ...[4, 6, 9, 12, 15, 18, 21, 24, 27].map((d) => tx(day(d), -450, 'Payment to grocery QR')),
   tx(day(10), 2_000, 'Cash in 7-Eleven'),
   tx(day(20), -1_200, 'Meralco bill')
];
/** A steady worker: salary twice, ₱3,200 to BingoPlus on 9 days (three late at night), a lender repayment. */
const BETTING: Tx[] = [
   tx(day(1), 6_500, 'Salary ACME MFG CORP', '09:00'),
   tx(day(15), 6_500, 'Salary ACME MFG CORP', '09:00'),
   ...[2, 4, 7, 9, 12, 16, 19, 23, 27].map((d, i) =>
      tx(day(d), i === 0 ? -400 : -350, 'Payment to BINGO PLUS', i % 3 === 0 ? '11:40 PM' : '8:10 PM')
   ),
   tx(day(5), 3_000, 'GLoan disbursement', '10:00'),
   tx(day(5), -500, 'Casino Plus top up', '10:20'),
   tx(day(25), -800, 'Payment to Home Credit', '14:00'),
   tx(day(20), -300, 'Send Money to Elizabeth Cruz', '18:00')
];

Deno.test('lines: amount positive, direction separate, the time read from the row', () => {
   const lines = toLines({ transactions: BETTING });
   assertEquals(lines[0], {
      date: '2026-11-01',
      time: '09:00',
      amount: 6500,
      dir: 'in',
      text: 'Salary ACME MFG CORP 2026-11-01 09:00 Salary ACME MFG CORP'
   });
   assertEquals(lines.find((l) => l.text.includes('BINGO'))?.time, '23:40');
   assertEquals(toLines({ transactions: [tx('bad date', 5, 'x'), tx(day(1), 0, 'zero')] }), []);
});

Deno.test('the construction case: the ₱100,000 transfer is found, and the interview asks about it', () => {
   const h = historyFacts({ transactions: CONSTRUCTION }, DEFAULT_LISTS, null, TODAY);
   assertEquals(h.largest_in[0], {
      php: 100_000,
      date: '2026-11-03',
      text: 'Received from RVM BUILDERS 2026-11-03 Received from RVM BUIL'
   });
   assertEquals([h.from, h.to, h.bet.total, h.missing, h.stops_early], ['2026-11-03', '2026-11-27', 0, false, false]);
   // Through the cards' read and the engine: said ₱18,000 a month → the rule fires with the exact numbers.
   const path = 't/intake-proof-1.jpg';
   const read: IncomeProofRead = {
      readable: true,
      problem: null,
      doc_type: 'gcash_history',
      holder_name: 'Applicant One',
      institution: 'GCash',
      currency: 'PHP',
      period_start: day(3),
      period_end: day(27),
      months_covered: 1,
      transactions: CONSTRUCTION.length,
      monthly_in: null,
      monthly_income_usd: null,
      net_pay: null,
      warnings: []
   };
   const doc = { transactions: CONSTRUCTION, fields: [], doc_type: 'gcash_history' } as unknown as Extracted;
   const r = toIntakeRead('proof', path, read, doc, { today: TODAY });
   assertEquals([r.history?.largest_in[0].php, r.age_months, r.holder_name], [100_000, 0, 'Applicant One']);
   assert(JSON.stringify(r).length < 8000, 'fits intake_save_read');
   const answers: IntakeAnswers = {
      work: 'job',
      // (b20: a band id that is the same before and after the tiers work renamed b15 → b14)
      band: 'b20',
      proof: { files: [{ path, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
      gcash: { files: [{ path: 't/intake-gcash-1.jpg', name: 'g.jpg', mime: 'image/jpeg', size: 1 }] },
      bill: { files: [{ path: 't/intake-bill-1.jpg', name: 'b.jpg', mime: 'image/jpeg', size: 1 }] }
   };
   const ev = evidenceOf(answers, { proof: { ...r, monthly_php: null } }, { accountName: 'Applicant One' });
   assertEquals([ev.lumpPhp, ev.own, ev.recent, ev.proofAgeMonths], [100_000, true, true, 0]);
   let s = seedState(answers, ev);
   s.story.saidMonthly = 18_000;
   const q = nextQuestion(s, ev);
   assert(!q.done && q.contra === 'lump_vs_rate');
   assertEquals(q.text, 'You said ₱18,000 a month. The transfer was ₱100,000. Is that pay for more months, or for a whole team?');
   // "3 months" → 18,000 × 3 = 54,000 ≠ 100,000: still open, the narrower question follows; "I don't know" → held with the line.
   s = applyAnswer(s, ev, { kind: 'text', text: 'bayad po yan sa 3 buwan' });
   const q2 = nextQuestion(s, ev);
   assert(!q2.done && q2.text.startsWith('Are you the foreman who pays others from the ₱100,000?'));
   s = applyAnswer(s, ev, { kind: 'text', text: 'di ko alam' });
   assertEquals(decide(s, ev).unresolved[0], '₱18,000 × 3 = ₱54,000 ≠ ₱100,000; no clear answer');
});

Deno.test('the betting case: ₱3,200 to BingoPlus on 9 days, worked out in code', () => {
   const h = historyFacts({ transactions: BETTING }, DEFAULT_LISTS, 13_000, TODAY);
   assertEquals([h.bet.total, h.bet.days, h.bet.names], [3_700, 10, ['BingoPlus', 'Casino Plus']]);
   const bingo = historyFacts({ transactions: BETTING.filter((t) => !t.description.includes('Casino')) }, DEFAULT_LISTS, 13_000, TODAY).bet;
   assertEquals([bingo.total, bingo.days, bingo.count, bingo.names, bingo.hold], [3_200, 9, 9, ['BingoPlus'], true]);
   assertEquals(bingo.holdWhy, ['Betting ₱3,200 is above a fifth of proven income (₱13,000)', 'Betting on 9 days in the history']);
   assertEquals(bingo.patterns.late_night, 3);
   // Cash-in right after a lending-app disbursement, and a repayment to another lender.
   assertEquals(h.bet.patterns.after_loan, 1);
   assertEquals([h.bet.lenderOut, h.bet.lenders], [800, ['Home Credit']]);
   // The person-to-person transfer to "Elizabeth" is not betting.
   assertEquals(h.bet.count, 10);
   // Share of money in.
   assertEquals(bingo.shareOfIn, Math.round((3_200 / 16_000) * 1000) / 1000);
});

Deno.test('the team’s lists come from settings; a broken value falls back to the seed', () => {
   assertEquals(toList(['LuckyDuck88', ' Peryahan Live ', 7, ''], ['x']), ['LuckyDuck88', 'Peryahan Live']);
   assertEquals(toList('BingoPlus', ['seed']), ['seed']);
   assertEquals(toList([], ['seed']), ['seed']);
   const custom = { merchants: ['LuckyDuck88'], lenders: ['PautangPH'] };
   const h = historyFacts(
      {
         transactions: [
            tx(day(2), -700, 'LUCKY DUCK 88 deposit'),
            tx(day(3), -900, 'PautangPH repayment'),
            tx(day(4), -350, 'Payment to BINGO PLUS')
         ]
      },
      custom,
      10_000,
      TODAY
   );
   assertEquals([h.bet.total, h.bet.names, h.bet.lenderOut], [700, ['LuckyDuck88'], 900]);
});

Deno.test('dates covered, missing days, a history that stops early, proof age', () => {
   const full = Array.from({ length: 28 }, (_, i) => tx(day(i + 1), 500, 'Received from customer'));
   assertEquals(
      [
         historyFacts({ transactions: full }, DEFAULT_LISTS, null, TODAY).span_days,
         historyFacts({ transactions: full }, DEFAULT_LISTS, null, TODAY).short
      ],
      [28, false]
   );
   const gap = full.filter((t) => t.date < day(8) || t.date > day(18));
   const g = historyFacts({ transactions: gap }, DEFAULT_LISTS, null, TODAY);
   assertEquals([g.missing, g.longest_gap_days, g.stops_early], [true, 11, false]);
   const early = historyFacts({ transactions: full.slice(0, 10) }, DEFAULT_LISTS, null, TODAY);
   assertEquals([early.stops_early, early.short, early.to], [true, true, '2026-11-10']);
   assertEquals(
      [ageMonths('2026-11-27', TODAY), ageMonths('2026-08-15', TODAY), ageMonths(null, TODAY), ageMonths('soon', TODAY)],
      [0, 3, null, null]
   );
});

Deno.test('several screenshots of one history: overlapping rows are kept once', () => {
   const a = { transactions: BETTING.slice(0, 8) };
   const b = { transactions: BETTING.slice(5) };
   const merged = mergeTransactions([a, b]);
   assertEquals(merged.length, BETTING.length);
   assertEquals(merged[0].date, '2026-11-01');
});

Deno.test('overlapping screenshots: the same timed row worded two ways is counted once; two real payments stay two', () => {
   // The reader put the time in the wording on one screenshot and not on the next.
   const first = {
      transactions: [tx(day(14), 3100, '1:15 PM Cashin from Bank A', '1:15 PM'), tx(day(14), -1000, 'Pay via Scanned QR', '1:30 PM')]
   };
   const second = {
      transactions: [tx(day(14), 3100, 'Cashin from Bank A', '1:15 PM'), tx(day(14), 9250, 'Cashin from Bank A', '3:20 PM')]
   };
   const merged = mergeTransactions([first, second]);
   assertEquals(merged.length, 3);
   assertEquals(historyFacts({ transactions: merged }, DEFAULT_LISTS, null, TODAY).money_in, 3100 + 9250);
   // Two payments of the same amount in the same minute, both on one screenshot: two real payments, also after the overlap.
   const twice = {
      transactions: [tx(day(15), -1000, 'Pay via Scanned QR', '5:30 AM'), tx(day(15), -1000, 'Pay via Scanned QR', '5:30 AM')]
   };
   assertEquals(mergeTransactions([twice, twice]).length, 2);
   // No time printed: the old rule, so several same-amount payments on a day with different wording all stay.
   const untimed = { transactions: [tx(day(16), -1000, 'Store A'), tx(day(16), -1000, 'Store B')] };
   assertEquals(mergeTransactions([untimed, { transactions: [tx(day(16), -1000, 'Store A')] }]).length, 2);
});

Deno.test('unnamed payments between midnight and 6 AM: counted only when it is a habit, never as betting', () => {
   const night = (d: number, times: string[]) => times.map((t) => tx(day(d), -1000, 'Pay via Scanned QR', t));
   const habit = historyFacts(
      {
         transactions: [
            ...night(14, ['12:09 AM', '12:25 AM', '12:43 AM', '1:16 AM']),
            ...night(15, ['4:41 AM', '4:58 AM', '5:30 AM', '5:21 AM'])
         ]
      },
      DEFAULT_LISTS,
      null,
      TODAY
   );
   assertEquals(habit.night_pays, { count: 8, total: 8000, nights: 2 });
   assertEquals(habit.bet.total, 0);
   // A night-shift worker buying a meal most nights: not this. Daytime payments: not this.
   const meals = historyFacts(
      { transactions: [10, 11, 12, 13, 14, 15, 16].flatMap((d) => night(d, ['2:30 AM'])) },
      DEFAULT_LISTS,
      null,
      TODAY
   );
   assertEquals(meals.night_pays, undefined);
   const daytime = historyFacts(
      { transactions: night(14, ['1:10 PM', '2:20 PM', '3:30 PM', '4:40 PM', '5:50 PM', '6:05 PM']) },
      DEFAULT_LISTS,
      null,
      TODAY
   );
   assertEquals(daytime.night_pays, undefined);
});

Deno.test('"not mine": a proof they say is someone else\'s proves nothing about their income', () => {
   const path = 't/intake-proof-1.jpg';
   const r = {
      path,
      status: 'read',
      readable: true,
      doc_type: 'payslip',
      monthly_php: 18_000,
      period_days: 30,
      currency: 'PHP',
      warnings: []
   };
   const answers = { work: 'job', band: 'b14', proof: { files: [{ path, name: 'p.jpg', mime: 'image/jpeg', size: 1 }] } };
   const ev = evidenceOf(answers as never, { proof: r } as never, { accountName: 'Applicant One' });
   const mine = seedState(answers as never, ev);
   mine.story.saidMonthly = 18_000;
   assertEquals(decide(mine, ev).basis, 'proven');
   const notMine = seedState(answers as never, ev);
   notMine.story.saidMonthly = 18_000;
   notMine.facts.proof_own = { ...notMine.facts.proof_own, status: 'said', value: 'not_mine' };
   const d = decide(notMine, ev);
   assertEquals([d.basis, d.provenPhp, d.facts.kept.status], ['said_capped', null, 'said']);
   assert((d.tier ?? 0) <= 2);
   assert(d.personWhy.includes('The proof is not in their name'));
   assert(d.personWhy.includes('Income is said only, not proven'));
});

Deno.test('a loan paid back on the same papers is not money they earn, and the lender is counted', () => {
   const t = (date: string, amount: number, text: string) => ({ date, amount, description: text, balance: null, page: 1, source_text: text });
   const loan = t('2026-11-27', 800, 'Outgoing transfer for request ID 0000001 PHP 800.00');
   const pay = t('2026-11-27', 9000, 'ONLINE PAYROLL PHP 9,000.00');
   const back = t('2026-12-11', -864, 'Xendit - ACSLIV00000000000001 - PHP 864.00');
   const h = historyFacts({ transactions: [loan, pay, back] }, DEFAULT_LISTS, null, '2026-12-12');
   assertEquals([h.money_in, h.bet.lenderOut, h.bet.lenders], [9000, 864, ['ACSLIV (likely a loan app)']]);
   // No repayment on the papers: not proven to be a loan, so it stays in.
   assertEquals(historyFacts({ transactions: [loan, pay] }, DEFAULT_LISTS, null, '2026-12-12').money_in, 9800);
});

Deno.test('the same money in on two files with other words around the name is counted once; bets never are', () => {
   const own = { transactions: [tx(day(5), 20_000, 'Received money from ANA SAMPLE REYES'), tx(day(5), -500, 'Payment to BINGO PLUS')] };
   const list = { transactions: [tx(day(5), 20_000, 'Ana Sample Reyes - Transfer'), tx(day(5), -500, 'BINGO PLUS bills payment')] };
   const merged = mergeTransactions([own, list]);
   assertEquals(merged.filter((t) => t.amount > 0).length, 1);
   assertEquals(merged.filter((t) => t.amount < 0).length, 2);
   // Two people, or two of the same on one file: both stay.
   assertEquals(mergeTransactions([own, { transactions: [tx(day(5), 20_000, 'Received money from PEDRO SAMPLE CRUZ')] }]).filter((t) => t.amount > 0).length, 2);
   const twice = { transactions: [tx(day(6), 700, 'From Ana Sample Reyes'), tx(day(6), 700, 'From Ana Sample Reyes 2')] };
   assertEquals(mergeTransactions([{ transactions: [tx(day(6), 700, 'Ana Sample Reyes - Transfer')] }, twice]).length, 2);
});

Deno.test('the same money in: another transaction number or another balance means another payment', () => {
   const from = (id: string, balance: number | null) => ({ ...tx(day(7), 5_000, `Ana Sample Reyes ${id}`), balance });
   const count = (a: Tx, b: Tx) => mergeTransactions([{ transactions: [a] }, { transactions: [b] }]).length;
   assertEquals(count(from('TRANSFER-1234567890 in', null), from('ref TRANSFER-1234567890', null)), 1);
   assertEquals(count(from('TRANSFER-1234567890', null), from('TRANSFER-9876543210', null)), 2);
   assertEquals(count(from('sent you', 5_000), from('sent money', 10_000)), 2);
});

Deno.test('their own payment coming back is not money in, and nobody is asked who sent it; money that went out stays', () => {
   const rows = [tx(day(2), 6_000, 'Salary ACME MFG CORP'), tx(day(3), -8_000, 'Instapay transfer Ref 000001'), tx(day(3), 8_000, 'Reversal of 000001'), tx(day(4), 120, 'Refund for card payment'), tx(day(5), -700, 'Payment to BINGO PLUS')];
   const h = historyFacts({ transactions: rows }, DEFAULT_LISTS, null, TODAY);
   assertEquals([h.money_in, h.largest_in.map((x) => x.php), h.lines, h.bet.total], [6_000, [6_000], 5, 700]);
   // Words that only look like it: still money they got.
   assertEquals(historyFacts({ transactions: [tx(day(2), 900, 'Received from RETURNEE STORE'), tx(day(3), 100, 'Refundable deposit from J. Cruz')] }, DEFAULT_LISTS, null, TODAY).money_in, 1_000);
});
