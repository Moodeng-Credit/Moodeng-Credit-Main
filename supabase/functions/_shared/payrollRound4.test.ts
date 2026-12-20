// cd supabase/functions && deno test --no-check --allow-env --allow-read _shared/payrollRound4.test.ts
// SIGN-UP PAYROLL PATH, fourth review (P1–P14): the reviewer's probes, made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { payCheckState, payMatchView } from './intakeCards.ts';
import { coveredPaydays, historySpan, intakePayrollCheck } from './intakePayrollCheck.ts';
import type { PayRoute } from './intakePayroll.ts';
import { payrollCardFacts } from './intakePlacement.ts';
import { evaluateIntake } from './intakeEvaluate.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
export const tx = (date: string, amount: number, description: string) => ({ date, amount, description, balance: null, page: 1, source_text: description });
export const hist = (start: string, end: string, rows: Any[], extra: Record<string, unknown> = {}): Any => {
   const filler: Any[] = [];
   for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 3 * 86_400_000) filler.push(tx(new Date(t).toISOString().slice(0, 10), 120, 'Cash in'));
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

Deno.test('P1: covered paydays: the window starts inside the history, never the last 3 days', () => {
   const span = historySpan(hist('2026-11-10', '2026-12-21', []));
   assertEquals(span, { from: '2026-11-10', to: '2026-12-21' });
   assertEquals(coveredPaydays(twice, span), ['2026-12-15', '2026-11-30', '2026-11-15']);
   // Dec 15 in the last 3 days of a history to Dec 17: not yet covered.
   assertEquals(coveredPaydays(twice, { from: '2026-11-10', to: '2026-12-17' })[0], '2026-11-30');
   assertEquals(coveredPaydays(twice, { from: '2026-11-10', to: '2026-12-18' })[0], '2026-12-15');
   // Weekly and "changes": no paydays to cover.
   assertEquals(coveredPaydays({ when: 'weekly', days: [] }, span), []);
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

Deno.test('P1: a history whose money lines stop before the missed payday but whose printed period covers it: not found', () => {
   // The account went quiet after Nov 30; the statement's printed period runs to Dec 21.
   const doc = { ...hist('2026-11-10', '2026-11-30', [tx('2026-11-16', 9000, 'PAYROLL NORTHWIND CONTACT'), tx('2026-11-30', 9000, 'PAYROLL NORTHWIND CONTACT')]), period_end: '2026-12-21' };
   assertEquals(intakePayrollCheck(twice, doc, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' }).status, 'not_found');
   // REPORTED, not a new rule: no printed period past the last line (a screenshot that stops on Nov 30, sent Dec 21).
   // The history does not reach Dec 15, so it is not covered; the pay on Nov 30 and Nov 16 is there: matched, no hold.
   // The history card asks for the last 30 days; a short one is the existing history-days check's job.
   const crop = { ...doc, period_end: null, period_start: null };
   const c = intakePayrollCheck(twice, crop, { today: '2026-12-21', sentAt: '2026-12-21T03:00:00Z' });
   assertEquals([c.status, c.payday, c.missed], ['matched', '2026-11-30', undefined]);
});
