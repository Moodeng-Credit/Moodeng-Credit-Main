// Invented people, shops and amounts only.
import { assert, assertEquals } from 'jsr:@std/assert@1';

import { mayAsk } from './askMore.ts';
import { betNamedIn } from './freetimeGambling.ts';
import { GAMBLING_MAYBE_FLAG, isSaidBet, keepBackupFinds, saidBetFlag } from './incomeDocPhotos.ts';
import { GAMBLING_SEED } from './intakeInterviewSignals.ts';
import { type DoubtInput, notAddingUp } from './notAddingUp.ts';
import { linesToAsk, payslipLoanQuestions } from './payslipLoanAsk.ts';
import { scanFacts } from './scanFacts.ts';
import { statementCardText } from './statementCard.ts';
import { isUnnamedPay, mostRuns, runsWords, savedRuns, UNNAMED_ASK, unnamedAsk, unnamedRuns, unnamedText } from './unnamedPays.ts';

let balance = 90_000;
const row = (date: string, amount: number, description = 'Qr Payment', over: Record<string, unknown> = {}) => {
   balance += amount;
   return { date, amount, description, source_text: `${description} ${Math.abs(amount)}.00`, balance, ...over };
};
const times = (n: number, date: string, amount: number, description?: string) => Array.from({ length: n }, () => row(date, amount, description));

Deno.test('a line that names nobody, as banks and GCash print it (also misread from a photo)', () => {
   for (const d of [
      'Qr Payment',
      'Pay via Scanned QR',
      '9:15 PM Pay via Scanned QR',
      'Payment to Bancnet P2M Send',
      'Payment to Bancel P2M Send',
      'Payment to Bancnet PZM Send',
      'Payment to BatacEP2M Real',
      'P2MQR Off Us Sending',
      'QRPAY Payment via QRPH',
      'QMP Offus payment',
      'Payment to Merchant - PAYMENT TO MERCHANT'
   ])
      assert(isUnnamedPay({ description: d, source_text: `2026-11-03 09:15 PM ${d} 1234567890123 2,000.00 350.10` }), d);
});

Deno.test('a line that names a shop, a person or anything else is not one', () => {
   for (const d of ['Pay QRPh Merchant SAMPLE BAKERY', 'Payment to Sample Mart, Merchant Transaction Number: 123', 'Sent to DEMO STORE QRPH PPI', 'Transfer to Lina', 'Cash In', 'Merienda QR stall', ''])
      assertEquals(isUnnamedPay({ description: d, source_text: d }), false, d);
   // The reader's short words, the name only in the printed line.
   assertEquals(isUnnamedPay({ description: 'Qr Payment', source_text: '03 Nov Qr Payment SAMPLE BAKERY 2,000.00' }), false);
});

Deno.test('the same round amount three times on one day: a run. Fewer, odd or small amounts: not', () => {
   assertEquals(unnamedRuns([...times(4, '2026-11-03', -2000), ...times(2, '2026-11-04', -2000)]), [{ d: '2026-11-03', php: 2000, n: 4 }]);
   assertEquals(unnamedRuns([row('2026-11-03', -120), row('2026-11-03', -85.5), row('2026-11-03', -2000), row('2026-11-03', -1500), row('2026-11-03', -640)]), []);
   assertEquals(unnamedRuns(times(6, '2026-11-03', -200)), []);
   assertEquals(unnamedRuns(times(5, '2026-11-03', 2000)), []);
   assertEquals(unnamedRuns(null), []);
   assertEquals(unnamedRuns([null, 'x', { date: 'soon', amount: '5' }] as never), []);
});

Deno.test('payments that failed and came back do not count, on that day or the next', () => {
   const back = (date: string) => row(date, 3000, 'Reversal Transaction');
   assertEquals(unnamedRuns([...times(4, '2026-11-03', -3000), back('2026-11-03'), back('2026-11-04')]), []);
   assertEquals(unnamedRuns([...times(4, '2026-11-03', -3000), back('2026-11-03')])[0].n, 3);
   // Another amount, or days later: something else.
   assertEquals(unnamedRuns([...times(3, '2026-11-03', -3000), row('2026-11-03', 500, 'Refund'), back('2026-11-09')])[0].n, 3);
});

Deno.test('one line seen on two screenshots is one payment; no time and no balance: only what can be told apart', () => {
   const r = row('2026-11-03', -1000);
   assertEquals(unnamedRuns([r, { ...r }, { ...r }]), []);
   const at = (t: string) => ({ date: '2026-11-03', amount: -1000, description: 'Pay via Scanned QR', source_text: `${t} Pay via Scanned QR -1,000.00` });
   assertEquals(unnamedRuns([at('1:10 AM'), at('1:12 AM'), at('1:12 PM')])[0].n, 3);
   const bare = { date: '2026-11-03', amount: -1000, description: 'Qr Payment', source_text: 'Qr Payment 1,000.00' };
   assertEquals(unnamedRuns([bare, { ...bare }, { ...bare }, { ...bare }]), []);
});

Deno.test('several papers over the same days: the one that shows most, never the sum', () => {
   const a = [{ d: '2026-11-03', php: 1000, n: 3 }];
   assertEquals(mostRuns([a, [{ d: '2026-11-03', php: 1000, n: 5 }], a, [{ d: '2026-11-02', php: 2000, n: 3 }]]), [
      { d: '2026-11-02', php: 2000, n: 3 },
      { d: '2026-11-03', php: 1000, n: 5 }
   ]);
   assertEquals(savedRuns([{ d: '2026-11-03', php: 1000, n: 5 }, { d: 'x', php: 1, n: 9 }, null, { d: '2026-11-03', php: 1000, n: 2 }]).length, 1);
   assertEquals(savedRuns('no'), []);
});

const NOW = Date.parse('2026-12-01T09:00:00+08:00');
const history = (transactions: unknown[], over: Record<string, unknown> = {}) => ({
   doc_type: 'bank_statement',
   created_at: '2026-11-20T02:00:00Z',
   files: [{ path: 'u/history.jpg' }],
   extracted: { doc_type: 'bank_statement', currency: 'PHP', holder_name: 'ANDRES D REYES', transactions, ...over }
});
const input = (over: Partial<DoubtInput> = {}): DoubtInput => ({
   now: NOW, idName: 'Andres Demo Reyes', evidence: [], docs: [], scans: [], loanForm: undefined, signUp: undefined, calls: [], video: undefined, ...over
});
const line = (i: DoubtInput) => notAddingUp(i).lines.find((l) => l.topic === 'unnamed');
const run = times(4, '2026-11-03', -2000);

Deno.test('the team sees days and amounts, the borrower a neutral question, and nobody says betting', () => {
   const l = line(input({ docs: [history(run)] }));
   assertEquals([l?.key, l?.label, l?.file?.path], ['unnamed_pays', 'Payments with no name', 'u/history.jpg']);
   assertEquals(l?.text, 'QR payments of the same round amount again and again, with no name on them: 4 × ₱2,000 on 3 Nov.');
   assertEquals(l?.borrower?.en, 'Your history shows 4 QR payments of ₱2,000 on Nov 3, but not who got the money. Who did you pay, and what was it for?');
   // askMore.ts drops a question with a word that accuses: this one must go out.
   const runs = unnamedRuns(run);
   assert(mayAsk({ ...unnamedAsk(runs), team: `${unnamedText(runs)} ${UNNAMED_ASK}` }));
   assert(!/gambl|bet|casino/i.test(JSON.stringify(l)));
});

Deno.test('not for another person’s history, another currency, an old one or a declined one', () => {
   for (const d of [history(run, { holder_name: 'LORNA S CRUZ' }), history(run, { currency: 'IDR' }), { ...history(run), decision: 'declined' }, history(times(4, '2026-07-01', -2000))])
      assertEquals(line(input({ docs: [d] })), undefined);
   const facts = (over: Record<string, unknown>) => scanFacts({ ...history(run).extracted, ...over } as never, { holderName: 'Andres Demo Reyes' }).unnamed_pays;
   assertEquals(facts({}), [{ d: '2026-11-03', php: 2000, n: 4 }]);
   assertEquals([facts({ holder_name: 'LORNA S CRUZ' }), facts({ currency: 'IDR' }), facts({ transactions: [] })], [undefined, undefined, undefined]);
});

Deno.test('a sign-up history is only kept as facts: the same line, and a paper on both counts once', () => {
   const scan = { doc_type: 'bank_statement', created_at: '2026-11-20T02:00:00Z', origin: 'statement', paths: ['u/s.pdf'], facts: { unnamed_pays: [{ d: '2026-11-03', php: 2000, n: 4 }] } };
   assertEquals(line(input({ scans: [scan] }))?.file?.path, 'u/s.pdf');
   assertEquals(line(input({ docs: [history(run)], scans: [scan] }))?.text, line(input({ scans: [scan] }))?.text);
   assertEquals(notAddingUp(input({ docs: null })).unread.includes('unnamed'), true);
   assertEquals(notAddingUp(input({ docs: [history(times(2, '2026-11-03', -2000))] })).clear.includes('unnamed'), true);
});

Deno.test('asked when the history is read, once: an answer goes to the team and is not asked for again', () => {
   assertEquals(payslipLoanQuestions(input(), history(run)).map((q) => q.id), ['d_unnamed_pays']);
   assertEquals(linesToAsk(history(times(2, '2026-11-03', -2000))).size, 0);
   assertEquals([...linesToAsk(history([], { accounts: [{ transactions: run }] }))], ['unnamed_pays']);
   const [q] = payslipLoanQuestions(input(), history(run));
   const answered = { ...history(run), questions: [q], answers: [{ id: q.id, a: 'My rice supplier' }] };
   assertEquals(payslipLoanQuestions(input({ docs: [answered] }), history(run)), []);
   const l = line(input({ docs: [answered] }));
   assert(l?.text.endsWith('We asked, and they said “My rice supplier”.'), l?.text);
   assertEquals(l?.borrower, undefined);
});

Deno.test('an answer that names a listed site: an orange mark for the team, kept when the photos are read again', () => {
   const f = saidBetFlag(['My rice supplier', null, 'Bingo Plus po, minsan lang'], GAMBLING_SEED);
   assertEquals([f?.code, f?.severity], [GAMBLING_MAYBE_FLAG, 'orange']);
   assert(f && isSaidBet(f) && f.detail.includes('“Bingo Plus po, minsan lang”'));
   assertEquals(keepBackupFinds({ red: null, hold: [] }, [f]).hold, [f]);
   for (const no of ['My rice supplier', 'No, not Bingo Plus', 'Hindi po ako naglalaro ng Bingo Plus', 'I work at a casino', '', null]) assertEquals(betNamedIn(no), null, String(no));
   assertEquals(betNamedIn('Okada Play'), 'Okada Play');
});

Deno.test('the statement card: no clean "Betting ₱0" next to such payments', () => {
   const s = { id: 's', user_id: 'u', context: 'loan_request', status: 'complete', files: [{ mime: 'application/pdf' }], income_in_php: 20000, bet_total_php: 0, days_covered: 30, date_from: '2026-11-01', date_to: '2026-11-30' } as never;
   assert(statementCardText(s).includes('✅ Betting: ₱0'));
   const text = statementCardText(s, { unnamed: [{ d: '2026-11-03', php: 2000, n: 4 }] });
   assert(text.includes('🟡 Look at: payments with no name') && text.includes('⚪ Betting: no name seen'), text);
   assert(text.includes('🟡 QR payments with no name: 4 × ₱2,000 on 3 Nov. Please ask who got the money') && !text.includes('✅ Betting'), text);
});

Deno.test('words for one, two and many days', () => {
   const r = (day: number, n = 3) => ({ d: `2026-11-0${day}`, php: 1000, n });
   assertEquals(runsWords([r(1)]), '3 × ₱1,000 on 1 Nov');
   assertEquals(runsWords([r(1), r(2)]), '3 × ₱1,000 on 1 Nov and 3 × ₱1,000 on 2 Nov');
   assertEquals(runsWords([r(1), r(2), r(3)]), '3 × ₱1,000 on 1 Nov, 3 × ₱1,000 on 2 Nov and 3 × ₱1,000 on 3 Nov');
   assertEquals(runsWords([r(1), r(2), r(3), r(4), r(5)]), '3 × ₱1,000 on 1 Nov, 3 × ₱1,000 on 2 Nov, 3 × ₱1,000 on 3 Nov and 2 more');
});
