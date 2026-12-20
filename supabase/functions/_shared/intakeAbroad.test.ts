// cd supabase/functions && deno test --no-check --allow-env --allow-read _shared/intakeAbroad.test.ts
// SIGN-UP PAYROLL PATH, part 2 (migration 20261220160000): a client abroad's history lines, the team's "Same company"
// pairs on the server, and what the team reads. Made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { abroadRouteOf, intakeAbroadCheck } from './intakeAbroadCheck.ts';
import { type AbroadRoute, type IntakeAnswers, type IntakeReads, payrollRouteKey, PAYSLIP_EMPLOYER_OFF } from './intakeCards.ts';
import { companyPairsFor, companyPairsOf } from './intakeCompanyPairs.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import type { PayRoute } from './intakePayroll.ts';
import { intakeProfile, payrollCardFacts, payrollLine, serverReads } from './intakePlacement.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const ON = { rules: { payroll: true } };
const ABROAD: AbroadRoute = {
   via: 'wise',
   client: 'Brightline Studio LLC',
   where: 'gcash',
   account: null,
   when: 'twice',
   days: [15, 31],
   amount: 13_500
};
const tx = (date: string, amount: number, description = 'Received') => ({
   date,
   amount,
   description,
   balance: null,
   page: 1,
   source_text: description
});
const doc = (rows: unknown[], extra: Record<string, unknown> = {}): Any => ({
   transactions: rows,
   currency: 'PHP',
   holder_name: 'JUAN DELA CRUZ',
   ...extra
});
const T = 'c'.repeat(32);
const file = (name: string) => ({ files: [{ path: `${T}/${name}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const BASE: IntakeAnswers = {
   work: 'job',
   jobkind: { v: 'va', company: 'Brightline Studio LLC' },
   jobstart: 'gt12',
   side: { has: 'no', from: [], amount: null },
   proof: file('intake-proof-1.jpg'),
   gcash: file('intake-gcash-1.jpg'),
   bill: file('intake-bill-1.jpg'),
   rent: { mode: 'pay', amount: 4_000 },
   bills: { none: false, amount: 2_500 },
   late: { v: 'no', amount: null },
   debts: { has: 'no', who: [], monthly: null, late: null },
   apphist: { used: 'no', why: null, gscore: null },
   famsend: { has: 'no', amount: null },
   purpose: { v: 'food' },
   payback: 'payday',
   backup: 'wait'
};
const AB: IntakeAnswers = { ...BASE, payer: 'abroad', abroad: ABROAD };

Deno.test('abroad history: a dollar payment near the payday is marked foreign currency (and the client)', () => {
   const c = intakeAbroadCheck(
      ABROAD,
      doc([tx('2026-12-08', 500, 'Cash in from 7-Eleven'), tx('2026-12-16', 13_440, 'Received from BRIGHTLINE STUDIO LLC USD 240.00')])
   );
   assertEquals(c.near, true);
   assertEquals(c.rows.length, 1);
   assertEquals(c.rows[0].date, '2026-12-16');
   assertEquals(c.rows[0].marks, ['foreign', 'client']);
});
Deno.test('abroad history: the service they named is marked; a dollar history is foreign on every line', () => {
   const c = intakeAbroadCheck(ABROAD, doc([tx('2026-11-30', 240, 'Received from Wise Payments Ltd')], { currency: 'USD' }));
   assertEquals(c.rows[0].marks, ['service', 'foreign']);
   assertEquals(c.rows[0].currency, 'USD');
});
Deno.test('abroad history: a remittance with another bank’s name printed is not marked', () => {
   const c = intakeAbroadCheck({ ...ABROAD, via: 'remit' }, doc([tx('2026-12-15', 13_200, 'InstaPay transfer from BDO UNIBANK')]));
   assertEquals(c.rows.length, 1);
   assertEquals(c.rows[0].marks, []);
});
Deno.test('abroad history: nothing near those days = no lines (the team reads "nothing near those days")', () => {
   const c = intakeAbroadCheck(ABROAD, doc([tx('2026-12-08', 13_500, 'Received from Wise'), tx('2026-12-22', 9_000)]));
   assertEquals(c.rows, []);
   assertEquals(c.near, true);
   const a: IntakeAnswers = AB;
   const r: IntakeReads = {
      ...ON,
      proof: {
         path: `${T}/intake-proof-1.jpg`,
         status: 'read',
         readable: true,
         doc_type: 'other',
         monthly_php: null,
         currency: 'USD',
         warnings: []
      } as Any,
      gcash: {
         path: `${T}/intake-gcash-1.jpg`,
         status: 'read',
         readable: true,
         doc_type: 'gcash_history',
         monthly_php: 27_000,
         period_days: 32,
         currency: 'PHP',
         warnings: [],
         abroad_check: c
      } as Any
   };
   const res = evaluateIntake(a, r);
   assertEquals(res.payroll?.abroadLines?.[1], 'Pay in history: nothing near those days');
});
Deno.test('abroad history: never a line under their own name; at most 2, nearest first, then the closest amount', () => {
   const c = intakeAbroadCheck(
      ABROAD,
      doc([
         tx('2026-12-15', 13_500, 'Transfer from JUAN DELA CRUZ'),
         tx('2026-12-13', 13_400, 'Received'),
         tx('2026-12-15', 9_000, 'Received'),
         tx('2026-12-31', 13_500, 'Received')
      ])
   );
   assertEquals(
      c.rows.map((x) => [x.date, x.amount]),
      [
         ['2026-12-31', 13_500],
         ['2026-12-15', 9_000]
      ]
   );
});
Deno.test('abroad history: every week = the biggest money in', () => {
   const c = intakeAbroadCheck(
      { ...ABROAD, when: 'weekly', days: [] },
      doc([tx('2026-12-03', 3_000), tx('2026-12-10', 3_400), tx('2026-12-17', 2_900)])
   );
   assertEquals(c.near, false);
   assertEquals(
      c.rows.map((x) => x.amount),
      [3_400, 3_000]
   );
});
Deno.test('abroadRouteOf: only for a stamped row with a whole client-abroad answer', () => {
   assertEquals(abroadRouteOf(AB, ON), ABROAD);
   assertEquals(abroadRouteOf(AB, {}), null);
   assertEquals(abroadRouteOf({ ...AB, payer: 'here' }, ON), null);
   assertEquals(abroadRouteOf({ ...AB, abroad: { ...ABROAD, via: 'crypto' } }, ON), null);
});

Deno.test('abroad: the team’s lines on the Telegram card and the person page; no users.pay_route', () => {
   const c = intakeAbroadCheck(
      ABROAD,
      doc([tx('2026-12-16', 13_440, 'Received from BRIGHTLINE STUDIO LLC USD 240.00'), tx('2026-11-30', 13_000, 'InstaPay')])
   );
   const r: IntakeReads = {
      ...ON,
      proof: {
         path: `${T}/intake-proof-1.jpg`,
         status: 'read',
         readable: true,
         doc_type: 'other',
         monthly_php: null,
         currency: 'USD',
         warnings: []
      } as Any,
      gcash: {
         path: `${T}/intake-gcash-1.jpg`,
         status: 'read',
         readable: true,
         doc_type: 'gcash_history',
         monthly_php: 27_000,
         period_days: 32,
         currency: 'PHP',
         warnings: [],
         abroad_check: c
      } as Any
   };
   const res = evaluateIntake(AB, r);
   assert(res.holds.includes('paycheck'));
   assertEquals(res.outcome, 'held');
   assertEquals(payrollCardFacts(res), [
      {
         label: 'Job + pay',
         value: 'Virtual assistant for Brightline Studio LLC (client abroad, pays by Wise) · ₱13,500 on the 15th and the last day, taken out to GCash'
      },
      {
         label: 'Pay in history',
         value: 'Nov 30 ₱13,000, no sender printed · Dec 16 ₱13,440 from BRIGHTLINE STUDIO LLC USD (foreign currency, names the client) ⏳'
      }
   ]);
   assert(payrollLine(res)?.startsWith('👔 Virtual assistant for Brightline Studio LLC (client abroad, pays by Wise)'));
   assert(payrollLine(res)?.endsWith('⏳'));
   // Even with an old pay card answer left in the answers: never users.pay_route for a client abroad.
   const profile = intakeProfile(
      {
         ...AB,
         payroute: {
            where: 'gcash',
            account: null,
            when: 'twice',
            days: [15, 31],
            amount: 13_500,
            who: 'employer',
            from: 'Brightline Studio LLC'
         }
      },
      res
   );
   assertEquals('pay_route' in profile, false);
});

// ── Same company ─────────────────────────────────────────────────────────────────────────────────────────────────────
const ROUTE: PayRoute = {
   where: 'bank',
   account: 'BPI',
   when: 'twice',
   days: [15, 31],
   amount: 9_000,
   who: 'employer',
   from: 'Northwind Contact Co.'
};
const HERE: IntakeAnswers = { ...BASE, jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, payer: 'here', payroute: ROUTE };
const heldReads: IntakeReads = {
   ...ON,
   proof: {
      path: `${T}/intake-proof-1.jpg`,
      status: 'read',
      readable: true,
      doc_type: 'payslip',
      monthly_php: 22_000,
      net_monthly_php: 18_000,
      period_days: 30,
      pay_halves: { got: ['Nov 1–15', 'Nov 16–30'], full: true },
      currency: 'PHP',
      warnings: [],
      employer: 'HELIX OUTSOURCING SOLUTIONS INC'
   } as Any,
   gcash: {
      path: `${T}/intake-gcash-1.jpg`,
      status: 'read',
      readable: true,
      doc_type: 'bank_statement',
      monthly_php: 18_000,
      period_days: 32,
      currency: 'PHP',
      warnings: [],
      payroll_check: {
         status: 'matched',
         rows: [{ date: '2026-12-15', amount: 9_000, sender: 'NORTHWIND CONTACT' }],
         from_self: false,
         route: payrollRouteKey(ROUTE),
         sender_ok: true
      }
   } as Any
};
const PAIR_ROW = { said: 'Northwind Contact Co.', seen: 'HELIX OUTSOURCING SOLUTIONS INC', source_id: 'row-tapped' };

Deno.test('pairs: keyed by the one normaliser; the row it came from never counts it; duplicates once', () => {
   assertEquals(companyPairsOf([PAIR_ROW, { ...PAIR_ROW, source_id: 'row-2' }], 'row-new'), [
      { said: 'northwind contact', seen: 'helix outsourcing solutions' }
   ]);
   assertEquals(companyPairsOf([PAIR_ROW], 'row-tapped'), []);
   assertEquals(
      companyPairsOf(
         [
            { said: 'Inc.', seen: 'Helix', source_id: null },
            { said: 'Helix Inc', seen: 'HELIX', source_id: null }
         ],
         'x'
      ),
      []
   );
   assertEquals(companyPairsOf(null, 'x'), []);
});
Deno.test('pairs: any error reading them = no pairs (a person looks, as without this)', async () => {
   const broken: Any = {
      from: () => ({ select: () => ({ limit: () => Promise.resolve({ data: null, error: { message: 'relation does not exist' } }) }) })
   };
   assertEquals(await companyPairsFor(broken, 'x'), []);
   const throws: Any = {
      from: () => {
         throw new Error('down');
      }
   };
   assertEquals(await companyPairsFor(throws, 'x'), []);
   const ok: Any = {
      from: (t: string) => ({
         select: () => ({ limit: () => Promise.resolve({ data: t === 'intake_company_pairs' ? [PAIR_ROW] : [], error: null }) })
      })
   };
   assertEquals(await companyPairsFor(ok, 'row-new'), [{ said: 'northwind contact', seen: 'helix outsourcing solutions' }]);
   assertEquals(await companyPairsFor(ok, 'row-tapped'), []);
});
Deno.test('serverReads: pairs only from the server, only on a stamped row; saved pairs are dropped', () => {
   const planted = { ...heldReads, company_pairs: [{ said: 'northwind contact', seen: 'helix outsourcing solutions' }] } as IntakeReads;
   assertEquals(serverReads(HERE, planted, null, undefined).company_pairs, undefined);
   assertEquals(serverReads(HERE, planted, null, undefined, []).company_pairs, undefined);
   const pairs = companyPairsOf([PAIR_ROW], 'row-new');
   assertEquals(serverReads(HERE, heldReads, null, undefined, pairs).company_pairs, pairs);
   const unstamped = { ...heldReads, rules: undefined } as IntakeReads;
   assertEquals(serverReads(HERE, unstamped, null, undefined, pairs).company_pairs, undefined);
});
Deno.test('Same company: a NEW row with the same two names is not held for it; the tapped row re-evaluated stays held', () => {
   const before = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, []));
   assert(before.flags.includes(PAYSLIP_EMPLOYER_OFF));
   assertEquals(before.outcome, 'held');
   const fresh = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, companyPairsOf([PAIR_ROW], 'row-new')));
   assertEquals(fresh.flags.includes(PAYSLIP_EMPLOYER_OFF), false);
   assertEquals(fresh.holds.includes('paycheck'), false);
   const again = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, companyPairsOf([PAIR_ROW], 'row-tapped')));
   assert(again.flags.includes(PAYSLIP_EMPLOYER_OFF));
   assertEquals(again.outcome, 'held');
});
