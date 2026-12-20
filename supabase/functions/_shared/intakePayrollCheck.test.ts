// cd supabase/functions && deno test --no-check --allow-env --allow-read _shared/intakePayrollCheck.test.ts
// SIGN-UP PAYROLL PATH: a sign-up history against the pay card. Made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { payrollRouteKey } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { familySenderOf, intakeFamilyCheck, intakePayrollCheck, payrollRouteOf, signupPayCheck } from './intakePayrollCheck.ts';
import type { PayRoute } from './intakePayroll.ts';
import { intakeCardLines, intakeProfile, moneyInLine, payrollLine } from './intakePlacement.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const ON = { rules: { payroll: true } };
const tx = (date: string, amount: number, description = 'Received') => ({ date, amount, description, balance: null, page: 1, source_text: description });
const doc = (rows: unknown[], extra: Record<string, unknown> = {}): Any => ({
   readable: true,
   doc_type: 'gcash_history',
   institution: 'GCash',
   currency: 'PHP',
   holder_name: 'JUAN DELA CRUZ',
   period_start: '2026-11-10',
   period_end: '2026-12-18',
   payslip: null,
   transactions: rows,
   fields: [],
   ...extra
});
const route: PayRoute = { where: 'gcash', account: null, when: 'twice', days: [15, 31], amount: 9_000, who: 'employer', from: 'Northwind Contact Co.' };
const at = { today: '2026-12-20', sentAt: '2026-12-20T03:00:00Z' };

Deno.test('only on a stamped row, for a job, with a whole answer sent by the employer', () => {
   assertEquals(payrollRouteOf({ work: 'job', payroute: route }, ON), route);
   assertEquals(payrollRouteOf({ work: 'job', payroute: route }, {}), null);
   assertEquals(payrollRouteOf({ work: 'sell', payroute: route }, ON), null);
   assertEquals(payrollRouteOf({ work: 'job', payroute: { ...route, amount: 0 } }, ON), null);
   assertEquals(payrollRouteOf({ work: 'job', payroute: { ...route, who: 'family' } }, ON), null);
   assertEquals(payrollRouteOf(null, null), null);
});

Deno.test('the pay on its paydays: found, with the line as printed', () => {
   const c = intakePayrollCheck(route, doc([tx('2026-11-14', 9_000, 'Received from NORTHWIND CONTACT CO'), tx('2026-11-30', 9_000, 'Received from NORTHWIND CONTACT CO'), tx('2026-12-15', 9_000, 'Received from NORTHWIND CONTACT CO')]), at);
   assertEquals([c.status, c.from_self, c.route, c.day_ok], ['matched', false, payrollRouteKey(route), true]);
   // The payday looked at first, then one more pay line from the same sender (2 at most, review item K).
   assertEquals(c.rows.length, 2);
   assertEquals([c.rows[0].date, c.rows[0].amount], ['2026-12-15', 9_000]);
   assertEquals(c.rows[1].amount, 9_000);
   assert(/NORTHWIND/.test(c.rows[0].sender ?? ''), String(c.rows[0].sender));
});

Deno.test('a payday the history shows with no pay on it: matched on the newest, the older day missed (review P1: the paymatch hold)', () => {
   // Round Q2: the history shows Nov 10 on (a line on its first day): Nov 15 is shown with nothing on it.
   const c = intakePayrollCheck(route, doc([tx('2026-11-10', 50, 'Cash in'), tx('2026-11-30', 9_000, 'Received from NORTHWIND CONTACT CO'), tx('2026-12-15', 9_000, 'Received from NORTHWIND CONTACT CO')]), at);
   assertEquals([c.status, c.payday, c.missed], ['matched', '2026-12-15', ['2026-11-15']]);
});

Deno.test('the history covers payday and the pay is not there: not found', () => {
   // Round Q2: lines on the history's first and last day (the days it shows are its lines' days).
   assertEquals(intakePayrollCheck(route, doc([tx('2026-11-10', 50, 'Cash in'), tx('2026-11-20', 500, 'Received from ANA C.'), tx('2026-12-18', 50, 'Cash in')]), at).status, 'not_found');
});

Deno.test('their own name on the money is never their pay', () => {
   const c = intakePayrollCheck(route, doc([tx('2026-12-15', 9_000, 'Received from JUAN DELA CRUZ')]), { ...at, idName: 'Juan Dela Cruz' });
   assertEquals(c.from_self, true);
   assert(c.status !== 'matched', c.status);
});

Deno.test('paid in cash: nothing to look for', () => {
   assertEquals(intakePayrollCheck({ ...route, where: 'cash' }, doc([]), at).status, 'cash');
});

Deno.test('another bank than the one they named: no history of their pay account yet', () => {
   const c = intakePayrollCheck({ ...route, where: 'bank', account: 'BPI' }, doc([tx('2026-11-20', 500, 'Received from ANA C.')]), at);
   assertEquals(c.status, 'no_history');
});

// ── The team's lines and the profile, from a whole payroll sign-up ───────────────────────────────────────────────

const T = 'a'.repeat(32);
const answers: Any = {
   work: 'job',
   jobkind: { v: 'bpo', company: 'Northwind Contact Co.' },
   jobstart: 'gt12',
   payroute: { ...route, where: 'bank', account: 'BPI' },
   payday: 'd1530',
   band: 'b14',
   side: { has: 'no', from: [], amount: null },
   proof: { files: [{ path: `${T}/intake-proof-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
   gcash: { files: [{ path: `${T}/intake-gcash-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
   paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` },
   bill: { files: [{ path: `${T}/intake-bill-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
   rent: { mode: 'pay', amount: 4000 },
   bills: { none: false, amount: 2500 },
   late: { v: 'no', amount: null },
   debts: { has: 'yes', who: ['family'], monthly: 1500, late: 'no' },
   apphist: { used: 'no', why: null, gscore: null },
   famsend: { has: 'yes', amount: 3000 },
   purpose: { v: 'food' },
   payback: 'payday',
   backup: 'wait'
};
const bpiRoute = { ...route, where: 'bank' as const, account: 'BPI' };
const reads: Any = {
   rules: { payroll: true },
   proof: { path: `${T}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 22000, net_monthly_php: 18000, period_days: 30, currency: 'PHP', warnings: [], employer: 'NORTHWIND CONTACT CO INC' },
   gcash: {
      path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 32, currency: 'PHP', warnings: [],
      payroll_check: { status: 'matched', judged: '2026-12-15', rows: [{ date: '2026-12-15', amount: 9000, sender: 'NORTHWIND CONTACT' }], from_self: false, route: payrollRouteKey(bpiRoute), day_ok: true, amount_ok: true, sender_ok: true }
   }
};

Deno.test('the team sees the job, what they said and what the history showed, and every line of left over', () => {
   const r = evaluateIntake(answers, reads);
   assertEquals(
      payrollLine(r),
      '👔 Call center / BPO at Northwind Contact Co. · said ₱9,000 twice a month (15, last day) into BPI · payslip net ₱18,000 a month · history: ₱9,000 on Dec 15 from NORTHWIND CONTACT ✅'
   );
   const lines = intakeCardLines(r);
   assert(lines.includes('🧮 Left over: net pay ₱18,000 − rent ₱4,000 − bills ₱2,500 − debts ₱1,500 − family ₱3,000 − betting ₱0 = ₱7,000'), lines.join('\n'));
});

Deno.test('the profile gets the pay card and the job; off the path it never does', () => {
   const r = evaluateIntake(answers, reads);
   const p = intakeProfile(answers, r);
   assertEquals(p.pay_route, answers.payroute);
   // The kind of job only: users.profession reaches lenders (public_user_profiles); the company never does.
   assertEquals(p.profession, 'Call center / BPO');
   const off = evaluateIntake(answers, { ...reads, rules: {} });
   assertEquals('pay_route' in intakeProfile(answers, off), false);
   assertEquals('profession' in intakeProfile(answers, off), false);
   assertEquals(payrollLine(off), null);
});

Deno.test('profile on the payroll path: no part-time from a card never shown, no "irregular" for a fixed monthly day', () => {
   const result = { outcome: 'result', tier: 'b14', payroll: { kind: 'bpo', company: 'Northwind Contact Co.' } } as Any;
   const route = { where: 'bank', account: 'BPI', when: 'once', days: [10], amount: 18000, who: 'employer', from: 'Northwind Contact Co.' };
   const p = intakeProfile({ work: 'job', payday: 'changes', payroute: route } as Any, result);
   assertEquals('income_type' in p, false);
   assertEquals('payday_type' in p, false);
   const off = intakeProfile({ work: 'job', payday: 'changes' } as Any, { outcome: 'result', tier: 'b14' } as Any);
   assertEquals(off.income_type, 'part-time');
   assertEquals(off.payday_type, 'irregular');
});

Deno.test('family money: money from the name they typed, never under their own name; another name is not_found', () => {
   const who = familySenderOf({ work: 'family', famname: 'Rosa', lands: 'gcash' }, ON)!;
   assertEquals(who.name, 'Rosa');
   const d = doc([tx('2026-11-10', 5000, 'Received from ROSA MAGBANUA'), tx('2026-11-12', 300, 'Cash in')]);
   const seen = intakeFamilyCheck(who, d);
   assertEquals(seen.status, 'matched');
   assertEquals(seen.rows[0].amount, 5000);
   assertEquals(intakeFamilyCheck({ ...who, name: 'Lorna' }, d).status, 'not_found');
   // Money in under their own name never counts as from Rosa; nothing else came in = no_history.
   assertEquals(intakeFamilyCheck(who, doc([tx('2026-11-10', 5000, 'Received from JUAN DELA CRUZ')]), { idName: 'Juan Dela Cruz' }).status, 'no_history');
   assertEquals(intakeFamilyCheck(who, { ...d, currency: 'USD' }).status, 'no_history');
});
Deno.test('the path\'s check picks the job or family money; sellers, cash and unstamped rows get none', () => {
   const d = doc([tx('2026-11-10', 5000, 'Received from ROSA MAGBANUA')]);
   const o = { today: '2026-11-30', sentAt: '2026-11-30T00:00:00Z' };
   assert(signupPayCheck({ work: 'family', famname: 'Rosa', lands: 'gcash' }, ON, d, o));
   for (const [a, r] of [
      [{ work: 'sell', lands: 'gcash' }, ON],
      [{ work: 'family', famname: 'Rosa', lands: 'cash' }, ON],
      [{ work: 'family', famname: 'Mama', lands: 'gcash' }, ON],
      [{ work: 'family', famname: 'Rosa', lands: 'gcash' }, {}]
   ] as const)
      assertEquals(signupPayCheck(a, r, d, o), null);
});
Deno.test('team line for sellers and family money: "money in", facts only', () => {
   const base = { holds: [], flags: [], callLines: [], outcome: 'result', leftOverPhp: 4000 } as Any;
   assertEquals(moneyInLine({ ...base, moneyIn: { group: 'sell', lands: 'gcash', name: null, check: null } }), '🛒 Sells · money in: GCash');
   const fam = { ...base, moneyIn: { group: 'family', lands: 'gcash', name: 'Rosa', check: { status: 'not_found', rows: [], from_self: false, route: 'x' } } };
   assertEquals(moneyInLine(fam), '👪 Family money from Rosa · money in: GCash · history: no money from Rosa seen ❌');
   assertEquals(moneyInLine(base), null);
   const lines = intakeCardLines({ ...fam, said: 'b14', tier: 'b14', group: 'g3', leftOverSum: { payPhp: 15000, net: false, rentPhp: 4000, billsPhp: 2500, debtsPhp: 0, famPhp: 0, betPhp: 0 } });
   assert(lines.some((l) => l.startsWith('🧮 Left over: money in ₱15,000')), lines.join('\n'));
});
