// Review of PR #2400 (signup_payroll_path), the reviewer's scripts match.ts and other.ts as tests, plus: the team's
// Telegram card (unchanged for unstamped rows, byte for byte against staging 22ab05270), the profile never carrying the
// company (users.profession reaches lenders through public_user_profiles), and the path's card lines. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { payCheckState, payrollRouteKey } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { intakePayrollCheck } from './intakePayrollCheck.ts';
import { intakeProfile, jobTypedOf, payrollCardChecks, payrollCardFacts, serverReads } from './intakePlacement.ts';
import { withPayslipEmployer } from './intakeRead.ts';
import { historiesOf } from './payLanding.ts';
import { payRouteCheck } from './payRoute.ts';
import { preScreenCard } from './preScreenCard.ts';
import { toTelegram } from './teamCard.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const at = { today: '2026-12-20', sentAt: '2026-12-20T03:00:00Z' };

// ── match.ts: who the money came from ────────────────────────────────────────────────────────────────────────────
Deno.test('review match.ts: the sender decides; their own name is never their pay; the same results as before the fixes', () => {
   const ROUTE: Any = { where: 'gcash', account: null, when: 'twice', days: [15, 31], amount: 9000, who: 'employer', from: 'Northwind Contact Co.' };
   const base: Any[] = [];
   for (let d = 20; d <= 30; d++) base.push({ date: `2026-11-${d}`, amount: 150, description: 'Cash in' });
   const mk = (desc: string, holder = 'MARIA SANTOS'): Any => ({
      doc_type: 'gcash_history', institution: 'GCash', holder_name: holder, currency: 'PHP', period_start: '2026-11-20', period_end: '2026-12-19',
      transactions: [...base, { date: '2026-11-30', amount: 9000, description: desc }, { date: '2026-12-15', amount: 9000, description: desc }]
   });
   const cases: Array<[string, string, boolean, boolean | null]> = [
      // Review P3: a person's name on the payday is no longer "another sender" (paymatch) but pay from a person's
      // account (matched + person_line: the paycheck hold, a person looks; never counted by itself).
      ['Received from JUAN DELA CRUZ', 'matched', false, null],
      ['Instapay transfer', 'matched', false, null],
      ['Received from NORTHWIND CONTACT CO', 'matched', false, true],
      ['Cash in from 09171234567', 'mismatch', false, null],
      ['Received from MARIA SANTOS', 'mismatch', true, false]
   ];
   for (const [desc, status, self, sender] of cases) {
      const c = intakePayrollCheck(ROUTE, mk(desc), at);
      assertEquals([c.status, c.from_self, c.sender_ok, c.amount_ok, c.day_ok], [status, self, sender, true, true], desc);
   }
   assertEquals(intakePayrollCheck(ROUTE, mk('Received from JUAN DELA CRUZ'), at).person_line, { date: '2026-12-15', amount: 9000, shown: 'JU*** DE*** CR***' });
   // A friend typed as the company: the check alone says matched. The AI chat still runs unless the payslip's employer
   // is the same company (payrollSkipsInterview, signupPayrollPath.test.ts), and the team card shows the sender printed.
   const friend = intakePayrollCheck({ ...ROUTE, from: 'Juan Dela Cruz' }, mk('Received from JUAN DELA CRUZ'), at);
   assertEquals([friend.status, friend.sender_ok], ['matched', true]);
   // Up to 2 matched lines (review item K): both paydays.
   assertEquals(intakePayrollCheck(ROUTE, mk('Received from NORTHWIND CONTACT CO'), at).rows.length, 2);
});

// ── other.ts: the wrong account, or a payday the history covers with no pay ─────────────────────────────────────────
Deno.test('review other.ts: another account is no_history; a history that covers payday with no pay is not_found', () => {
   const ROUTE: Any = { where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9000, who: 'employer', from: 'Northwind Contact Co.' };
   const rows: Any[] = [];
   for (let d = 20; d <= 30; d++) rows.push({ date: `2026-11-${d}`, amount: 200, description: 'Cash in' });
   for (let d = 1; d <= 18; d++) rows.push({ date: `2026-12-${String(d).padStart(2, '0')}`, amount: 150, description: 'Received from JUAN' });
   const doc = (inst: string | null, from: string): Any => ({
      doc_type: 'bank_statement', institution: inst, holder_name: 'MARIA SANTOS', currency: 'PHP', period_start: from, period_end: '2026-12-19',
      transactions: rows.filter((r) => r.date >= from)
   });
   // Review P1: sent Dec 20, the Dec 15 payday is due; the history stops Dec 19 (inside its landing window): "not seen
   // yet" (paycheck) unless an older payday shown whole is empty (Nov 30: not found, paymatch). A history that starts
   // after Dec 15's window keeps payRouteCheck's own answer, a hold.
   const cases: Array<[string | null, string, string, string]> = [
      ['GCash', '2026-11-20', 'no_history', '2026-12-15'],
      ['BPI', '2026-11-20', 'not_found', '2026-11-30'],
      ['BPI', '2026-12-15', 'not_found', '2026-12-15'],
      [null, '2026-12-10', 'no_history', '2026-12-15']
   ];
   for (const [inst, from, status, payday] of cases) {
      const c = intakePayrollCheck(ROUTE, doc(inst, from), at);
      assertEquals([c.status, c.payday], [status, payday], `${inst} ${from}`);
      assertEquals(c.route, payrollRouteKey(ROUTE));
   }
});

// ── The team's Telegram card ────────────────────────────────────────────────────────────────────────────────────
const T = 'a'.repeat(32);
const buttons = [{ text: 'Open', url: 'https://example.test/admin/p/1' }];
const UNSTAMPED: Any[] = [
   {
      name: 'Ana Reyes Cruz',
      questions: [{ id: 'job', kind: 'job' }, { id: 'job_q1', kind: 'text' }],
      answers: [{ q: 'job', text: 'Cashier' }, { q: 'job_q1', text: 'At a bakery in Iloilo' }],
      intake: { work: 'job', band: 'b14', payday: 'd1530', rent: { mode: 'pay', amount: 4000 } },
      intake_reads: {
         gcash: {
            path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 15000, warnings: [],
            history: { lines: 40, from: '2026-11-01', to: '2026-11-30', span_days: 30, money_in: 15000, largest_in: [{ php: 14000, date: '2026-11-15', text: 'PAYROLL CREDIT ACME' }], bet: { count: 0, lenders: [] } }
         }
      },
      grade: { overall: 72, graded_by: 'gemini-x', flags: ['unsure when the job started'] }
   },
   { name: 'Ben Torres', questions: [], answers: [], intake: { work: 'sell', sales: 30000, band: 'b14' }, intake_reads: { rules: { full_list: true } } }
];
/** The Telegram text staging 22ab05270 (before this PR) prints for the rows above, with no holds and with two. */
const STAGING_TEXT: string[] = [
   "🎥 Pre-screening: Ana Reyes Cruz\n\nAccount: @x\nJob: Cashier · “At a bakery in Iloilo”\nSays they earn: ₱14–20k a month\nProof: Bank statement, Nov 1 to Nov 30 (30 days): ₱15,000 came in\nAlso: Pay seen on it: ₱14,000 on Nov 15 (“PAYROLL CREDIT”)\n\n🤖 The AI also noticed (it can be wrong)\n• unsure when the job started\n\nAI score 72/100",
   "🎥 Pre-screening: Ana Reyes Cruz\n\n👀 Look at this first\n• Nothing left after rent, bills and debts\n\nAccount: @x\nJob: Cashier · “At a bakery in Iloilo”\nSays they earn: ₱14–20k a month\nProof: Bank statement, Nov 1 to Nov 30 (30 days): ₱15,000 came in\nAlso: Pay seen on it: ₱14,000 on Nov 15 (“PAYROLL CREDIT”)\n\n🤖 The AI also noticed (it can be wrong)\n• unsure when the job started\n\nAI score 72/100",
   "🎥 Pre-screening: Ben Torres\n\nAccount: @x\nSays they earn: ₱14–20k a month · ₱30,000 a month in sales\nProof: None sent\n\nNo AI score: watch the answers",
   "🎥 Pre-screening: Ben Torres\n\n👀 Look at this first\n• Nothing left after rent, bills and debts\n\nAccount: @x\nSays they earn: ₱14–20k a month · ₱30,000 a month in sales\nProof: None sent\n\nNo AI score: watch the answers"
];

Deno.test('the Telegram card of an unstamped row is byte for byte what staging prints', () => {
   const out: string[] = [];
   for (const row of UNSTAMPED) for (const holds of [[], ['costs', 'tier1_not_now']]) out.push(toTelegram(preScreenCard({ row, url: buttons[0].url, account: '@x', buttons, holds } as Any)).replace(/\n+$/, ''));
   assertEquals(out, STAGING_TEXT);
});

const route: Any = { where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9000, who: 'employer', from: 'Northwind Contact Co.' };
const answers: Any = {
   work: 'job', jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, jobstart: 'gt12', payroute: route,
   side: { has: 'no', from: [], amount: null },
   proof: { files: [{ path: `${T}/intake-proof-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
   gcash: { files: [{ path: `${T}/intake-gcash-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
   bill: { files: [{ path: `${T}/intake-bill-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
   rent: { mode: 'pay', amount: 4000 }, bills: { none: false, amount: 2500 }, late: { v: 'no', amount: null }, debts: { has: 'no' },
   apphist: { used: 'no', why: null, gscore: null }, famsend: { has: 'yes', amount: 3000 }, purpose: { v: 'food' }, payback: 'payday', backup: 'wait'
};
const readsWith = (check: Any): Any => ({
   rules: { payroll: true },
   proof: { path: `${T}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 22000, net_monthly_php: 18000, period_days: 30, currency: 'PHP', warnings: [], employer: 'NORTHWIND CONTACT CO INC' },
   gcash: { path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 32, currency: 'PHP', warnings: [], ...(check ? { payroll_check: { route: payrollRouteKey(route), from_self: false, ...check } } : {}) }
});
export const stampedCard = (check: Any, extra: Any = {}) => {
   const a = { ...answers, ...extra };
   const r = evaluateIntake(a, readsWith(check));
   const row = { name: 'Carla Mendoza', questions: [{ id: 'job', kind: 'job' }], answers: [{ q: 'job', text: 'Call center agent' }], intake: a, intake_reads: readsWith(check), grade: { overall: 80, graded_by: 'gemini-x', flags: [] } };
   return { r, text: toTelegram(preScreenCard({ row, url: buttons[0].url, account: '@carla', buttons, holds: r.holds, pay: payrollCardFacts(r), payChecks: payrollCardChecks(r) } as Any)) };
};

Deno.test('the Telegram card of a stamped row: job + pay, what the history showed (sender as printed), the hold', () => {
   const found = stampedCard({ status: 'matched', judged: '2026-12-15', rows: [{ date: '2026-12-15', amount: 9000, sender: 'NORTHWIND CONTACT CO' }, { date: '2026-11-30', amount: 9000, sender: 'NORTHWIND CONTACT CO' }], sender_ok: true }, { paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` } });
   assert(found.text.includes('Job + pay: Call center / BPO at Northwind Contact Co. · ₱9,000 on the 15th and the last day into BPI'), found.text);
   assert(found.text.includes('Pay in history: Found: ₱9,000 on Dec 15 from NORTHWIND CONTACT CO; ₱9,000 on Nov 30 from NORTHWIND CONTACT CO ✅'), found.text);
   const not = stampedCard({ status: 'not_found', rows: [] }, { paymatch: { v: 'anyway', path: `${T}/intake-gcash-1.jpg` } });
   assert(not.text.includes('Pay in history: No pay like that in the history ❌'), not.text);
   assert(not.text.includes('Pay seen in their history, but not as they said'), not.text);
   const none = stampedCard(null);
   assert(none.text.includes('Pay in history: The history could not be read ❌'), none.text);
   assert(none.text.includes('Pay not checked against their history'), none.text);
   // At most two new fact lines.
   assertEquals(payrollCardFacts(found.r).length, 2);
});

// ── The profile: the company never reaches lenders ──────────────────────────────────────────────────────────────
Deno.test('the profile: profession is the kind of job only (never the company); pay route without "was"', () => {
   for (const [v, kind] of [['bpo', 'Call center / BPO'], ['va', 'Virtual assistant'], ['other', null]] as const) {
      const a = { ...answers, jobkind: { v, company: 'Northwind Contact Co.' }, payroute: { ...route, was: 'GCash' } };
      const r = evaluateIntake(a, readsWith({ status: 'matched', judged: '2026-12-15', rows: [], sender_ok: true }));
      const p = intakeProfile(a, r);
      if (kind) assertEquals(p.profession, kind);
      else assertEquals('profession' in p, false);
      assert(!JSON.stringify(p.profession ?? '').toLowerCase().includes('northwind'));
      assertEquals('was' in (p.pay_route as Any), false);
   }
});

// ── Round 3, 1A: a pay line on either payday of the newest pay month counts (made-up shapes) ─────────────────────────
const r3tx = (date: string, amount: number, description: string) => ({ date, amount, description, balance: null, page: 1, source_text: description });
const r3doc = (start: string, end: string, rows: Any[]): Any => {
   const filler: Any[] = [];
   for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 3 * 86_400_000) filler.push(r3tx(new Date(t).toISOString().slice(0, 10), 120, 'Cash in'));
   // Round Q2: the days a history shows are its lines' days; a line on its last printed day keeps the printed period whole.
   if (filler[filler.length - 1]?.date !== end) filler.push(r3tx(end, 120, 'Cash in'));
   return { doc_type: 'bank_statement', institution: 'BPI', holder_name: 'MARIA SANTOS', currency: 'PHP', period_start: start, period_end: end, transactions: [...filler, ...rows] };
};
const twice722: Any = { where: 'bank', account: 'BPI', when: 'twice', days: [7, 22], amount: 20000, who: 'employer', from: 'Northwind Contact Co.' };
const at28 = { today: '2026-12-28', sentAt: '2026-12-28T03:00:00Z' };

Deno.test('P1 (replaces 1A): every covered payday must show the pay; the original ₱18,600-on-the-6th history', () => {
   for (const desc of ['PAYROLL NORTHWIND CONTACT', 'Instapay transfer']) {
      // History to Dec 28: the 22nd is covered and shows nothing → not found on the 22nd (the newest covered payday).
      const c = intakePayrollCheck(twice722, r3doc('2026-11-26', '2026-12-28', [r3tx('2026-12-06', 18600, desc)]), at28);
      assertEquals([c.status, c.payday], ['not_found', '2026-12-22'], desc);
      assertEquals(c.last_seen, { date: '2026-12-06', amount: 18600 }, desc);
      // History to Dec 24: the 22nd is in its last 3 days (not yet covered) → the 7th is the newest covered payday and
      // the ₱18,600 on the 6th is its pay (the existing tolerances: ₱20,000 ± 25%, 4 days early). Nov 30
      // is not a payday (7th and 22nd); Nov 22 starts before the history: the 7th is the only covered payday → found.
      const d = intakePayrollCheck(twice722, r3doc('2026-11-26', '2026-12-24', [r3tx('2026-12-06', 18600, desc)]), { today: '2026-12-24', sentAt: '2026-12-24T03:00:00Z' });
      assertEquals([d.status, d.payday, d.day_ok], ['matched', '2026-12-07', true], desc);
      assertEquals(d.missed, undefined, desc);
   }
   // Another person's name on that line is still not the pay.
   assertEquals(intakePayrollCheck(twice722, r3doc('2026-11-26', '2026-12-28', [r3tx('2026-12-06', 18600, 'Received from JUAN DELA CRUZ')]), at28).status, 'not_found');
   const own = intakePayrollCheck(twice722, r3doc('2026-11-26', '2026-12-28', [r3tx('2026-12-06', 18600, 'Received from MARIA SANTOS')]), at28);
   assert(own.status !== 'matched', own.status);
});

Deno.test('1A: the loan form\'s payRouteCheck is unchanged for the same history (still not_found, "Last seen")', () => {
   const h = historiesOf([{ source: 'intake', group: 'gcash', extracted: r3doc('2026-11-26', '2026-12-28', [r3tx('2026-12-06', 18600, 'PAYROLL NORTHWIND CONTACT')]), created_at: at28.sentAt }] as Any);
   const c = payRouteCheck({ ...twice722, was: null }, h, at28.today, null, null);
   assertEquals([c.status, c.payday], ['not_found', '2026-12-22']);
   assert(/Last seen 6 Dec/.test(c.detail ?? ''), c.detail ?? '');
});

Deno.test('1A: shapes that stay "a person looks"', () => {
   // Once a month on the 26th: ₱4,150 on the 22nd of the month before, nothing on the newest payday.
   const once26: Any = { where: 'bank', account: 'BPI', when: 'once', days: [26], amount: 4000, who: 'employer', from: 'Northwind Contact Co.' };
   // Review P1: sent on Dec 31, the Dec 26 payday is due (before the sending day) and the history shows its window with
   // nothing: not_found on Dec 26 (Nov 26 never decides instead). Sent a day later: the same.
   const c1 = intakePayrollCheck(once26, r3doc('2026-11-15', '2026-12-31', [r3tx('2026-11-22', 4150, 'Instapay transfer')]), { today: '2026-12-31', sentAt: '2026-12-31T03:00:00Z' });
   assertEquals([c1.status, c1.payday], ['not_found', '2026-12-26']);
   const a1: Any = { work: 'job', jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, jobstart: 'gt12', payroute: once26, gcash: { files: [{ path: 'p/g.png', name: 'g.png', mime: 'image/png', size: 1 }] } };
   const r1: Any = { rules: { payroll: true }, gcash: { path: 'p/g.png', status: 'read', readable: true, doc_type: 'bank_statement', currency: 'PHP', warnings: [], payroll_check: c1 } };
   assertEquals(payCheckState(a1, r1), { hold: 'paymatch', why: 'not_found' });
   const c1b = intakePayrollCheck(once26, r3doc('2026-11-15', '2027-01-01', [r3tx('2026-11-22', 4150, 'Instapay transfer')]), { today: '2027-01-01', sentAt: '2027-01-01T03:00:00Z' });
   assertEquals([c1b.status, c1b.payday], ['not_found', '2026-12-26']);
   // The history covers both paydays and nothing like the pay is in it.
   assertEquals(intakePayrollCheck(twice722, r3doc('2026-11-26', '2026-12-28', []), at28).status, 'not_found');
   // Nothing uploaded: the paycheck hold.
   const a = { ...answers, payroute: twice722, gcash: { files: [], skipped: true } };
   delete a.paymatch;
   const res = evaluateIntake(a, { rules: { payroll: true }, proof: readsWith(null).proof });
   assert(res.holds.includes('paycheck'), res.holds.join(','));
});

// ── Second review (R1, R2, R5, R8): the server's parts (made-up people) ─────────────────────────────────────────────
Deno.test('R1: the payslip employer is kept on EVERY payslip read of a stamped row, pay card answered or not', () => {
   const read: Any = { path: `${T}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 22000, period_days: 30, currency: 'PHP', warnings: [] };
   const doc: Any = { doc_type: 'payslip', institution: 'BAYSIDE FOODS INC', payslip: { employer: 'Bayside Foods Inc' }, transactions: [] };
   // Stamped, payslip sent first (no pay card yet): the employer is there for the check later.
   assertEquals(withPayslipEmployer('proof', read, doc, { rules: { payroll: true } }).employer, 'Bayside Foods Inc');
   // Not stamped, another card, an unreadable read: unchanged.
   assertEquals(withPayslipEmployer('proof', read, doc, { rules: { full_list: true } }), read);
   assertEquals(withPayslipEmployer('gcash', read, doc, { rules: { payroll: true } }), read);
   assertEquals(withPayslipEmployer('proof', { ...read, readable: false }, doc, { rules: { payroll: true } }).employer, undefined);
   // The reviewer's second variant end to end: payslip first from another employer, the pay card after → paycheck.
   const r = evaluateIntake(answers, { ...readsWith({ status: 'matched', judged: '2026-12-15', rows: [{ date: '2026-12-15', amount: 9000, sender: 'NORTHWIND CONTACT CO' }], sender_ok: true }), proof: withPayslipEmployer('proof', read, doc, { rules: { payroll: true } }) });
   assert(r.holds.includes('paycheck'), r.holds.join(','));
   assert(r.flags.includes('Pay check: the company they typed is not the employer on the payslip'));
});

Deno.test('R2: a matched history with no sender printed: held, and the card shows the line seen and why', () => {
   const c = stampedCard({ status: 'matched', judged: '2026-12-15', rows: [{ date: '2026-12-15', amount: 9000, sender: null }], sender_ok: null }, { paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` } });
   assert(c.r.holds.includes('paycheck'), c.r.holds.join(','));
   assertEquals(c.r.outcome, 'held');
   assert(c.text.includes('Pay in history: ₱9,000 on Dec 15: pay seen on the day, but the history does not say who sent it ❌'), c.text);
});

Deno.test('R5: what they typed for the job comes from the row’s own questions, never from saved reads', () => {
   const q = (typed: string, category: string | null = null) => [{ id: 'job', kind: 'job', typed_job: typed, category }];
   assertEquals(jobTypedOf(q('Call center agent')), 'bpo');
   assertEquals(jobTypedOf(q('Virtual assistant for a dentist')), 'va');
   assertEquals(jobTypedOf(q('Sari-sari store')), 'other');
   assertEquals(jobTypedOf(null), null);
   // A saved job_typed is dropped; only a stamped row gets one, from its questions.
   assertEquals(serverReads({}, { rules: { payroll: true }, job_typed: 'bpo' } as Any, null).job_typed, undefined);
   assertEquals(serverReads({}, { rules: { payroll: true } }, null, q('CSR at a BPO')).job_typed, 'bpo');
   assertEquals(serverReads({}, { rules: { full_list: true } }, null, q('CSR at a BPO')).job_typed, undefined);
});

Deno.test('R8: the team card says the pay check once: the "Pay in history" line, not the same words again as a check', () => {
   const not = stampedCard({ status: 'not_found', rows: [] }, { paymatch: { v: 'anyway', path: `${T}/intake-gcash-1.jpg` } });
   assert(not.r.flags.includes('Pay check: no pay like that in the history'), 'the flag stays in the data');
   assertEquals(not.text.split('No pay like that in the history').length - 1, 1, not.text);
   // Another pay check flag (not the line's own words) is still listed.
   const off = stampedCard({ status: 'matched', judged: '2026-12-15', rows: [{ date: '2026-12-15', amount: 9000, sender: 'NORTHWIND CONTACT CO' }], sender_ok: true }, { jobkind: { v: 'bpo', company: 'Northwind Contact Co.' } });
   assertEquals(payrollCardChecks({ ...off.r, flags: [...off.r.flags, 'Pay check: the company they typed is not the employer on the payslip'] }).includes('Pay check: the company they typed is not the employer on the payslip'), true);
});
