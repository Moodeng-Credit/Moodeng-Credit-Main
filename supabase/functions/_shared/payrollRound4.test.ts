// cd supabase/functions && deno test --no-check --allow-env --allow-read _shared/payrollRound4.test.ts
// SIGN-UP PAYROLL PATH, fourth review (P1–P14): the reviewer's probes, made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { payCheckState, payMatchView } from './intakeCards.ts';
import { historySpan, intakePayrollCheck, paydayState } from './intakePayrollCheck.ts';
import type { PayRoute } from './intakePayroll.ts';
import { noAutoLink, payrollCardFacts } from './intakePlacement.ts';
import { toTelegram } from './teamCard.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { maskName, senderKind, senderToken, typeWords } from './payLines.ts';
import { payRouteCheck } from './payRoute.ts';
import { historiesOf } from './payLanding.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
export const tx = (date: string, amount: number, description: string) => ({ date, amount, description, balance: null, page: 1, source_text: description });
export const hist = (start: string, end: string, rows: Any[], extra: Record<string, unknown> = {}): Any => {
   const filler: Any[] = [];
   for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 3 * 86_400_000) filler.push(tx(new Date(t).toISOString().slice(0, 10), 120, 'Cash in'));
   // Round Q2: the days a history shows are its lines' days; a line on its last printed day keeps the printed period whole.
   if (filler[filler.length - 1]?.date !== end) filler.push(tx(end, 120, 'Cash in'));
   return { readable: true, doc_type: 'bank_statement', institution: 'BPI', holder_name: 'MARIA SANTOS', currency: 'PHP', period_start: start, period_end: end, transactions: [...filler, ...rows], ...extra };
};
export const twice: PayRoute = { where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9_000, who: 'employer', from: 'Northwind Contact Co.' };

Deno.test('P1 probe: pay STOPPED (Nov 16 and Nov 30 from the company, nothing on Dec 15, history to Dec 21) → not found, "last seen Nov 30"', () => {
   const doc = hist('2026-11-10', '2026-12-21', [tx('2026-11-16', 9000, 'PAYROLL NORTHWIND CONTACT'), tx('2026-11-30', 9000, 'PAYROLL NORTHWIND CONTACT')]);
   const c = intakePayrollCheck(twice, doc, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c.status, c.payday], ['not_found', '2026-12-15']);
   assertEquals(c.last_seen, { date: '2026-11-30', amount: 9000 });
   const answers: Any = { work: 'job', jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, jobstart: 'gt12', payroute: twice, gcash: { files: [{ path: 't/h.jpg', name: 'h.jpg', mime: 'image/jpeg', size: 1 }] } };
   const reads: Any = { rules: { payroll: true }, gcash: { path: 't/h.jpg', status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 41, currency: 'PHP', warnings: [], payroll_check: c } };
   assertEquals(payCheckState(answers, reads), { hold: 'paymatch', why: 'not_found' });
   const res = evaluateIntake(answers, reads);
   assert(res.holds.includes('paymatch'), res.holds.join(','));
   assertEquals(payrollCardFacts(res)[1].value, 'No pay on Dec 15 (last seen Nov 30, ₱9,000) ❌');
});

Deno.test('P1: a payday is not due only on or after the sending day; before it, the history must answer it', () => {
   const span = historySpan(hist('2026-11-10', '2026-12-21', []));
   assertEquals(span, { from: '2026-11-10', to: '2026-12-21' });
   // Sent on the payday or before: not due. Sent the day after: due, and the history shows the whole window → missing.
   assertEquals(paydayState('2026-12-15', false, span!, '2026-12-15'), 'not_due');
   assertEquals(paydayState('2026-12-15', false, span!, '2026-12-16'), 'missing');
   assertEquals(paydayState('2026-12-15', false, span!, '2026-12-20'), 'missing');
   // The history stops on Dec 17 (inside Dec 15's landing window), sent Dec 27: pending (pay not seen yet).
   assertEquals(paydayState('2026-12-15', false, { from: '2026-11-10', to: '2026-12-17' }, '2026-12-27'), 'pending');
   assertEquals(paydayState('2026-12-15', false, { from: '2026-11-10', to: '2026-12-15' }, '2026-12-16'), 'pending');
   // It stops before the payday: uncovered (ends early), never "covered".
   assertEquals(paydayState('2026-12-15', false, { from: '2026-11-10', to: '2026-12-14' }, '2026-12-27'), 'uncovered');
   // The window starts before the history: not looked at.
   assertEquals(paydayState('2026-11-15', false, { from: '2026-11-12', to: '2026-12-21' }, '2026-12-21'), 'partial');
   // Paid is paid, due or not.
   assertEquals(paydayState('2026-12-15', true, span!, '2026-12-16'), 'paid');
});

Deno.test('P1: an older covered payday with nothing while the newest has the pay → matched, the paymatch hold, "nothing seen on"', () => {
   const doc = hist('2026-11-10', '2026-12-21', [tx('2026-11-14', 9000, 'PAYROLL NORTHWIND CONTACT'), tx('2026-12-15', 9000, 'PAYROLL NORTHWIND CONTACT')]);
   const c = intakePayrollCheck(twice, doc, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c.status, c.payday, c.sender_ok], ['matched', '2026-12-15', true]);
   assertEquals(c.missed, ['2026-11-30']);
   const answers: Any = { work: 'job', jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, jobstart: 'gt12', payroute: twice, gcash: { files: [{ path: 't/h.jpg', name: 'h.jpg', mime: 'image/jpeg', size: 1 }] } };
   const reads: Any = { rules: { payroll: true }, gcash: { path: 't/h.jpg', status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 41, currency: 'PHP', warnings: [], payroll_check: c } };
   assertEquals(payCheckState(answers, reads), { hold: 'paymatch', why: 'missed' });
   // The borrower sees the neutral card, never "found".
   assertEquals(payMatchView(answers, reads), 'neutral');
   const res = evaluateIntake(answers, reads);
   assert(/nothing seen on Nov 30 ❌$/.test(payrollCardFacts(res)[1].value), payrollCardFacts(res)[1].value);
   // Every covered payday paid: matched, no hold from the pay check.
   const all = intakePayrollCheck(twice, hist('2026-11-10', '2026-12-21', ['2026-11-14', '2026-11-30', '2026-12-15'].map((d) => tx(d, 9000, 'PAYROLL NORTHWIND CONTACT'))), { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([all.status, all.missed], ['matched', undefined]);
});

Deno.test('P1 / Q2: a history whose money lines stop before the missed payday but whose printed period covers it: held', () => {
   // The account went quiet after Nov 30; the statement's printed period runs to Dec 21. Round Q2: the days a history
   // shows are its lines' days (never wider than its rows), so Dec 15 is after the history (ends_early, paycheck) rather
   // than shown empty (not_found, paymatch): a person looks either way, never the ✅.
   const doc = { ...hist('2026-11-10', '2026-11-30', [tx('2026-11-16', 9000, 'PAYROLL NORTHWIND CONTACT'), tx('2026-11-30', 9000, 'PAYROLL NORTHWIND CONTACT')]), period_end: '2026-12-21' };
   const q = intakePayrollCheck(twice, doc, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([q.status, q.ends_before, q.judged], ['matched', '2026-12-15', '2026-11-30']);
   // A screenshot that stops on Nov 30, sent Dec 21 (pay stopped after Nov 30): Dec 15 is after the history's last day
   // and was due 3+ days before it was sent → ends_before, a person looks (paycheck "the history stops before …").
   const crop = { ...doc, period_end: null, period_start: null };
   const c = intakePayrollCheck(twice, crop, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c.status, c.payday, c.ends_before], ['matched', '2026-11-30', '2026-12-15']);
   const answers: Any = { work: 'job', jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, jobstart: 'gt12', payroute: twice, gcash: { files: [{ path: 't/h.jpg', name: 'h.jpg', mime: 'image/jpeg', size: 1 }] } };
   const reads: Any = { rules: { payroll: true }, gcash: { path: 't/h.jpg', status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 30, currency: 'PHP', warnings: [], payroll_check: c } };
   assertEquals(payCheckState(answers, reads), { hold: 'paycheck', why: 'ends_early' });
   assertEquals(payMatchView(answers, reads), 'neutral');
   assert(evaluateIntake(answers, reads).holds.includes('paycheck'));
   // Review P1: sent Dec 17, Dec 15 is due all the same (before the sending day): ends early.
   assertEquals(intakePayrollCheck(twice, crop, { today: '2026-12-17', sentAt: '2026-12-17T03:00:00Z' }).ends_before, '2026-12-15');
   // Sent on Dec 15 itself: not due yet, nothing.
   assertEquals(intakePayrollCheck(twice, crop, { today: '2026-12-15', sentAt: '2026-12-15T03:00:00Z' }).ends_before, undefined);
});

Deno.test('P1: pay on a payday in the history\'s last 3 days, the newest COVERED payday empty → matched, that day missed', () => {
   // History Nov 10 – Dec 17; pay Nov 16 and Dec 15 (Dec 15 is in the last 3 days, so not yet covered), nothing Nov 30.
   const doc = hist('2026-11-10', '2026-12-17', [tx('2026-11-16', 9000, 'PAYROLL NORTHWIND CONTACT'), tx('2026-12-15', 9000, 'PAYROLL NORTHWIND CONTACT')]);
   const c = intakePayrollCheck(twice, doc, { today: '2026-12-17', sentAt: '2026-12-17T03:00:00Z' });
   assertEquals([c.status, c.payday, c.missed], ['matched', '2026-12-15', ['2026-11-30']]);
});

Deno.test('P1: payRouteCheck\'s "pay shows on 1 of 2 paydays" words are pinned; that mismatch (was held) is re-decided by covered paydays', () => {
   // Pay Nov 30 and Dec 15; history from Nov 10 → payRouteCheck counts Nov 15 as shown: "1 of 2"? pin the words it writes.
   const doc = hist('2026-11-08', '2026-12-21', [tx('2026-11-30', 9000, 'PAYROLL NORTHWIND CONTACT'), tx('2026-12-15', 9000, 'PAYROLL NORTHWIND CONTACT')]);
   const first = payRouteCheck({ ...twice, was: null }, historiesOf([{ source: 'intake', group: 'gcash', extracted: doc, created_at: '2026-12-21T03:00:00Z' }]), '2026-12-21', null, null);
   assertEquals([first.status, first.detail], ['mismatch', 'Not as they said: the pay shows on 2 of 3 paydays.']);
   // Was held "mismatch"; now matched, and Nov 15 (covered, nothing on it) is a day missed: still a hold (paymatch).
   const c = intakePayrollCheck(twice, doc, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c.status, c.missed], ['matched', ['2026-11-15']]);
   // History from Nov 12: Nov 15's window starts before it, so not covered → "was held, now found" (no hold).
   const doc2 = hist('2026-11-12', '2026-12-21', [tx('2026-11-30', 9000, 'PAYROLL NORTHWIND CONTACT'), tx('2026-12-15', 9000, 'PAYROLL NORTHWIND CONTACT')]);
   const c2 = intakePayrollCheck(twice, doc2, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c2.status, c2.missed, c2.sender_ok], ['matched', undefined, true]);
});

Deno.test('P2: senders become tokens; the reviewer\'s RIZA line and an account number in a description', () => {
   const riza = tx('2026-12-15', 9000, 'Cash in from RIZA MAKABAYAN riza.m@gmail.com');
   const k = senderKind(riza, 'Northwind Contact Co.', null);
   assertEquals(k, { kind: 'person', shown: 'RI*** MA***' });
   assertEquals(senderToken(k), "[a person's name]");
   assertEquals(typeWords(riza), ['cash in']);
   // Review R2: an account number left after the bank's name and the reference is someone's account: not "no sender".
   const acct = tx('2026-12-15', 9000, 'Instapay transfer from BPI acct 1234567890 ref 99887766');
   assertEquals(senderKind(acct, 'Northwind Contact Co.', null).kind, 'number');
   assertEquals(typeWords(acct), ['instapay']);
   assertEquals(senderKind(tx('2026-12-15', 9000, 'Instapay transfer from BPI ref 99887766'), 'Northwind Contact Co.', null).kind, 'none');
   assertEquals(senderKind(tx('2026-12-15', 9000, 'Received from BPI'), 'Northwind Contact Co.', null).kind, 'none');
   assertEquals(senderKind(tx('2026-12-15', 9000, 'PAYROLL CREDIT'), 'Northwind Contact Co.', null).kind, 'none');
   assertEquals(senderKind(tx('2026-12-15', 9000, 'Received from JO*** RA*** 0917***4567'), 'Northwind Contact Co.', null), { kind: 'masked', shown: 'JO*** RA***' });
   assertEquals(senderKind(tx('2026-12-15', 9000, 'Received money from 09171234567'), 'Northwind Contact Co.', null).kind, 'phone');
   assertEquals(senderKind(tx('2026-12-15', 9000, 'PAYROLL NORTHWIND CONTACT'), 'Northwind Contact Co.', null).kind, 'company');
   const other = senderKind(tx('2026-12-15', 9000, 'Transfer from ACME OUTSOURCING INC 12345 hr@acme.ph'), 'Northwind Contact Co.', null);
   assertEquals(other.kind, 'other_company');
   // Review R6: never the company's name to the AI.
   assertEquals(senderToken(other), '[another company]');
   assertEquals(senderKind(tx('2026-12-15', 9000, 'Received from MARIA SANTOS'), 'Northwind Contact Co.', 'MARIA SANTOS').kind, 'own');
   assertEquals(maskName('Juan dela Cruz'), 'JU*** DE*** CR***');
});

Deno.test('P2: the stored lines for the AI carry tokens only, never names, emails or 4+ digits', () => {
   const doc = hist('2026-11-10', '2026-12-21', [
      tx('2026-11-30', 9000, 'Instapay transfer ref 1234567'),
      tx('2026-12-15', 9000, 'Instapay transfer ref 7654321'),
      tx('2026-12-14', 500, 'Cash in from RIZA MAKABAYAN riza.m@gmail.com 09171234567')
   ]);
   const c = intakePayrollCheck(twice, doc, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   const text = JSON.stringify([c.ctx, c.lines, c.rows]);
   for (const bad of ['RIZA', 'MAKABAYAN', 'riza', '@', '1234567', '0917']) assert(!text.includes(bad), `${bad} in ${text}`);
   assert(text.includes("[a person's name]"), text);
   assertEquals(c.lines?.map((l) => l.kind), ['none', 'none']);
});

Deno.test('P3: a friend\'s transfer on the payday (masked name + phone) → matched, held "from a person\'s account", shown masked', () => {
   const doc = hist('2026-11-13', '2026-12-21', [tx('2026-11-30', 9000, 'Instapay transfer'), tx('2026-12-15', 9000, 'Received from JO*** RA*** 0917***4567')]);
   const c = intakePayrollCheck(twice, doc, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c.status, c.person_line?.shown], ['matched', 'JO*** RA***']);
   const answers: Any = { work: 'job', jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, jobstart: 'gt12', payroute: twice, gcash: { files: [{ path: 't/h.jpg', name: 'h.jpg', mime: 'image/jpeg', size: 1 }] } };
   const reads: Any = { rules: { payroll: true }, gcash: { path: 't/h.jpg', status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 41, currency: 'PHP', warnings: [], payroll_check: c } };
   assertEquals(payCheckState(answers, reads), { hold: 'paycheck', why: 'from_person' });
   assertEquals(payMatchView(answers, reads), 'neutral');
   const res = evaluateIntake(answers, reads);
   const v = payrollCardFacts(res)[1].value;
   assert(v.includes('from JO*** RA***') && !v.includes('no sender printed'), v);
   // A friend's transfer on an OLDER covered payday, the company on the newest: held too.
   const d2 = hist('2026-11-13', '2026-12-21', [tx('2026-11-30', 9000, 'Received from JO*** RA***'), tx('2026-12-15', 9000, 'PAYROLL NORTHWIND CONTACT')]);
   const c2 = intakePayrollCheck(twice, d2, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c2.status, c2.person_line?.date], ['matched', '2026-11-30']);
   // A loan payout on the older payday is not pay: that day is missed.
   const d3 = hist('2026-11-13', '2026-12-21', [tx('2026-11-30', 9000, 'Loan proceeds disbursement'), tx('2026-12-15', 9000, 'PAYROLL NORTHWIND CONTACT')]);
   assertEquals(intakePayrollCheck(twice, d3, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' }).missed, ['2026-11-30']);
});

Deno.test('P9: a company name with a dot ("OnlineJobs.ph") is printed so Telegram does not link it; names without one unchanged', () => {
   assertEquals(noAutoLink('OnlineJobs.ph'), 'OnlineJobs.\u200bph');
   assertEquals(noAutoLink('J.CO Donuts'), 'J.\u200bCO Donuts');
   assertEquals(noAutoLink('Northwind Contact Co.'), 'Northwind Contact Co.');
   assertEquals(noAutoLink('J. Santos Trading Co. Inc.'), 'J. Santos Trading Co. Inc.');
   const route: PayRoute = { ...twice, from: 'OnlineJobs.ph' };
   const doc = hist('2026-11-13', '2026-12-19', [tx('2026-11-30', 9000, 'PAYROLL ONLINEJOBS.PH'), tx('2026-12-15', 9000, 'PAYROLL ONLINEJOBS.PH')]);
   const c = intakePayrollCheck(route, doc, { today: '2026-12-20', sentAt: '2026-12-20T03:00:00Z' });
   const answers: Any = { work: 'job', jobkind: { v: 'va', company: 'OnlineJobs.ph' }, jobstart: 'gt12', payroute: route, gcash: { files: [{ path: 't/h.jpg', name: 'h.jpg', mime: 'image/jpeg', size: 1 }] } };
   const reads: Any = { rules: { payroll: true }, gcash: { path: 't/h.jpg', status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 36, currency: 'PHP', warnings: [], payroll_check: c } };
   const card = toTelegram({ title: 'Sign-up', tone: 'check', facts: payrollCardFacts(evaluateIntake(answers, reads)), checks: [] } as Any);
   assert(card.includes('OnlineJobs.\u200bph'), card);
   assert(!/onlinejobs\.ph/i.test(card), card);
});
