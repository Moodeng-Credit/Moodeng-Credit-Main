// Review of PR #2400 (signup_payroll_path), the reviewer's scripts match.ts and other.ts as tests, plus: the team's
// Telegram card (unchanged for unstamped rows, byte for byte against staging 22ab05270), the profile never carrying the
// company (users.profession reaches lenders through public_user_profiles), and the path's card lines. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { payrollRouteKey } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { intakePayrollCheck } from './intakePayrollCheck.ts';
import { intakeProfile, payrollCardChecks, payrollCardFacts } from './intakePlacement.ts';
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
      ['Received from JUAN DELA CRUZ', 'mismatch', false, false],
      ['Instapay transfer', 'matched', false, null],
      ['Received from NORTHWIND CONTACT CO', 'matched', false, true],
      ['Cash in from 09171234567', 'mismatch', false, null],
      ['Received from MARIA SANTOS', 'mismatch', true, false]
   ];
   for (const [desc, status, self, sender] of cases) {
      const c = intakePayrollCheck(ROUTE, mk(desc), at);
      assertEquals([c.status, c.from_self, c.sender_ok, c.amount_ok, c.day_ok], [status, self, sender, true, true], desc);
   }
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
   const cases: Array<[string | null, string, string]> = [
      ['GCash', '2026-11-20', 'no_history'],
      ['BPI', '2026-11-20', 'not_found'],
      ['BPI', '2026-12-15', 'not_found'],
      [null, '2026-12-10', 'not_found']
   ];
   for (const [inst, from, status] of cases) {
      const c = intakePayrollCheck(ROUTE, doc(inst, from), at);
      assertEquals(c.status, status, `${inst} ${from}`);
      assertEquals(c.route, payrollRouteKey(ROUTE));
      assertEquals(c.payday, '2026-12-15');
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
   const found = stampedCard({ status: 'matched', rows: [{ date: '2026-12-15', amount: 9000, sender: 'NORTHWIND CONTACT CO' }, { date: '2026-11-30', amount: 9000, sender: 'NORTHWIND CONTACT CO' }], sender_ok: true }, { paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` } });
   assert(found.text.includes('Job + pay: Call center / BPO at Northwind Contact Co. · ₱9,000 on the 15th and the last day into BPI'), found.text);
   assert(found.text.includes('Pay in history: Found: ₱9,000 on 2026-12-15 from NORTHWIND CONTACT CO; ₱9,000 on 2026-11-30 from NORTHWIND CONTACT CO ✅'), found.text);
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
      const r = evaluateIntake(a, readsWith({ status: 'matched', rows: [], sender_ok: true }));
      const p = intakeProfile(a, r);
      if (kind) assertEquals(p.profession, kind);
      else assertEquals('profession' in p, false);
      assert(!JSON.stringify(p.profession ?? '').toLowerCase().includes('northwind'));
      assertEquals('was' in (p.pay_route as Any), false);
   }
});
