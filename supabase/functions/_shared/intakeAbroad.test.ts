// cd supabase/functions && deno test --no-check --allow-env --allow-read _shared/intakeAbroad.test.ts
// SIGN-UP PAYROLL PATH, part 2 (migration 20261220190000): a client abroad's history lines, the team's "Same company"
// pairs on the server, and what the team reads. Made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { abroadMarks, abroadRouteOf, intakeAbroadCheck, namesClient } from './intakeAbroadCheck.ts';
import { type AbroadRoute, type IntakeAnswers, type IntakeReads, payrollRouteKey, PAYSLIP_EMPLOYER_OFF } from './intakeCards.ts';
import { companyPairsFor, companyPairsOf } from './intakeCompanyPairs.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { preScreenCard } from './preScreenCard.ts';
import { toTelegram } from './teamCard.ts';
import type { PayRoute } from './intakePayroll.ts';
import { intakeEndView, intakeProfile, payrollCardFacts, payrollLine, serverReads } from './intakePlacement.ts';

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
         sender_ok: true,
         // Round Q1: a "matched" check names the payday it judged paid.
         judged: '2026-12-15'
      }
   } as Any
};
// Review A1: a pair counts only for sign-ups started after it was made; never once removed; never its own row.
const A = { id: 'row-a', created_at: '2026-12-18T02:00:00Z' }; // held, not tapped
const TAPPED = { id: 'row-tapped', created_at: '2026-12-18T03:00:00Z' };
const LATER = { id: 'row-new', created_at: '2026-12-21T02:00:00Z' }; // started after the tap
const PAIR_ROW = { said: 'Northwind Contact Co.', seen: 'HELIX OUTSOURCING SOLUTIONS INC', source_id: 'row-tapped', made_at: '2026-12-19T05:00:00Z', removed_at: null };

Deno.test('pairs: keyed by the one normaliser; only for rows started after the pair; never its own row; duplicates once', () => {
   assertEquals(companyPairsOf([PAIR_ROW, { ...PAIR_ROW, source_id: 'row-2' }], LATER), [
      { said: 'northwind contact', seen: 'helix outsourcing solutions' }
   ]);
   assertEquals(companyPairsOf([PAIR_ROW], TAPPED), []);
   assertEquals(companyPairsOf([PAIR_ROW], A), [], 'a row already there when the pair was made never uses it');
   assertEquals(companyPairsOf([{ ...PAIR_ROW, made_at: LATER.created_at }], LATER), [], 'made at the same moment: not before');
   assertEquals(companyPairsOf([{ ...PAIR_ROW, removed_at: '2026-12-20T00:00:00Z' }], LATER), [], 'removed: never used');
   assertEquals(companyPairsOf([{ ...PAIR_ROW, made_at: null }], LATER), []);
   assertEquals(companyPairsOf([PAIR_ROW], { id: 'row-new', created_at: null }), [], 'no start time: no pairs');
   assertEquals(
      companyPairsOf(
         [
            { said: 'Inc.', seen: 'Helix', source_id: null, made_at: '2026-12-01T00:00:00Z' },
            { said: 'Helix Inc', seen: 'HELIX', source_id: null, made_at: '2026-12-01T00:00:00Z' }
         ],
         LATER
      ),
      []
   );
   assertEquals(companyPairsOf(null, LATER), []);
});
/** A database stub for companyPairsFor: the row's start time, then the pairs (filters as the query asks them). */
const pairsSvc = (rows: Array<Record<string, unknown>>, created: Record<string, string>, seen: string[] = []): Any => ({
   from: (t: string) => {
      seen.push(t);
      if (t === 'pre_screenings')
         return { select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: () => Promise.resolve({ data: created[id] ? { created_at: created[id] } : null, error: null }) }) }) };
      return {
         select: () => ({
            is: (_c: string, _v: null) => ({
               lt: (_c2: string, before: string) => ({
                  limit: () =>
                     Promise.resolve({
                        data: rows.filter((r) => !r.removed_at && Date.parse(String(r.made_at)) < Date.parse(before)),
                        error: null
                     })
               })
            })
         })
      };
   }
});
Deno.test('pairs: any error reading them = no pairs (a person looks, as without this)', async () => {
   const broken: Any = {
      from: (t: string) =>
         t === 'pre_screenings'
            ? { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { created_at: LATER.created_at }, error: null }) }) }) }
            : { select: () => ({ is: () => ({ lt: () => ({ limit: () => Promise.resolve({ data: null, error: { message: 'relation does not exist' } }) }) }) }) }
   };
   assertEquals(await companyPairsFor(broken, 'row-new'), []);
   const throws: Any = {
      from: () => {
         throw new Error('down');
      }
   };
   assertEquals(await companyPairsFor(throws, 'row-new'), []);
   const created = { 'row-a': A.created_at, 'row-tapped': TAPPED.created_at, 'row-new': LATER.created_at };
   const ok = pairsSvc([PAIR_ROW], created);
   assertEquals(await companyPairsFor(ok, 'row-new'), [{ said: 'northwind contact', seen: 'helix outsourcing solutions' }]);
   assertEquals(await companyPairsFor(ok, 'row-tapped'), []);
   assertEquals(await companyPairsFor(ok, 'row-a'), []);
   assertEquals(await companyPairsFor(ok, 'row-missing'), [], 'row not found: no pairs');
   assertEquals(await companyPairsFor(ok, null), []);
});
Deno.test('serverReads: pairs only from the server, only on a stamped row; saved pairs are dropped', () => {
   const planted = { ...heldReads, company_pairs: [{ said: 'northwind contact', seen: 'helix outsourcing solutions' }] } as IntakeReads;
   assertEquals(serverReads(HERE, planted, null, undefined).company_pairs, undefined);
   assertEquals(serverReads(HERE, planted, null, undefined, []).company_pairs, undefined);
   const pairs = companyPairsOf([PAIR_ROW], LATER);
   assertEquals(serverReads(HERE, heldReads, null, undefined, pairs).company_pairs, pairs);
   const unstamped = { ...heldReads, rules: undefined } as IntakeReads;
   assertEquals(serverReads(HERE, unstamped, null, undefined, pairs).company_pairs, undefined);
});
Deno.test('review A1 probe: B\'s pair never re-decides A (held before), nor the tapped row; a row started later is not held for it', async () => {
   const created = { 'row-a': A.created_at, 'row-tapped': TAPPED.created_at, 'row-new': LATER.created_at };
   // B (the tapped row) made the pair; then A is evaluated again (late papers, regrade, follow-up answers).
   const svc = pairsSvc([PAIR_ROW], created);
   const a0 = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, []));
   assertEquals(a0.holds, ['paycheck']);
   const a1 = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, await companyPairsFor(svc, 'row-a')));
   assertEquals(a1.holds, ['paycheck'], 'A with B\'s pair: still held (was result [] before the fix)');
   assertEquals(a1.outcome, 'held');
   const b = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, await companyPairsFor(svc, 'row-tapped')));
   assertEquals(b.outcome, 'held');
   const c = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, await companyPairsFor(svc, 'row-new')));
   assertEquals(c.flags.includes(PAYSLIP_EMPLOYER_OFF), false);
   assertEquals(c.holds.includes('paycheck'), false);
});
Deno.test('review A1: the end screen of a sent stamped row is the SAVED result, never a fresh evaluation', async () => {
   const saved = evaluateIntake(HERE, serverReads(HERE, heldReads, null, undefined, []));
   const row = (status: string, rules: Record<string, unknown> | undefined) => ({
      id: 'row-a',
      status,
      intake_flow: true,
      intake: HERE,
      intake_reads: { ...heldReads, rules },
      intake_result: saved,
      created_at: '2020-01-01T00:00:00Z' // long before any pair
   });
   const svcFor = (r: Record<string, unknown>): Any => ({
      from: (t: string) =>
         t === 'pre_screenings'
            ? {
                 select: () => ({
                    eq: () => ({
                       eq: () => ({ maybeSingle: () => Promise.resolve({ data: r, error: null }) }),
                       maybeSingle: () => Promise.resolve({ data: { created_at: r.created_at }, error: null })
                    })
                 })
              }
            : pairsSvc([{ ...PAIR_ROW, made_at: '2019-12-01T00:00:00Z' }], {}).from(t)
   });
   const TOK = 'b'.repeat(32);
   // Sent: what was saved (held), even though a pair made before this row would let a fresh evaluation through.
   const sent = await intakeEndView(svcFor(row('sent', { payroll: true })), 'u1', TOK);
   assertEquals(sent, { ok: true, outcome: 'held', start: null, notYetReason: null });
   // Still open: worked out now (the pair counts: it was made before the row started).
   const open = await intakeEndView(svcFor(row('open', { payroll: true })), 'u1', TOK);
   assert(open.ok && open.outcome !== 'held', JSON.stringify(open));
});

// ── review A10: "names the client" only on a real match ─────────────────────────────────────────────────
Deno.test('review A10 probe: client "Mark" is never marked on "MARK SANTOS"; two own words must all be there; one 6+ letter word is enough', () => {
   const line = (description: string) => ({ description, source_text: null }) as Any;
   assertEquals(namesClient('Mark', 'Received from MARK SANTOS'), false, 'one short own word: never');
   assertEquals(abroadMarks({ via: 'wise', client: 'Mark' }, line('Received from MARK SANTOS'), 'PHP'), []);
   assertEquals(namesClient('Brightline Studio LLC', 'WISE BRIGHTLINE STUDIO PAYOUT'), true, 'both own words, whole');
   assertEquals(namesClient('Brightline Studio LLC', 'WISE BRIGHTLINE PAYOUT'), false, 'one of the two missing');
   assertEquals(namesClient('Brightline LLC', 'Transfer from BRIGHTLINE'), true, 'one own word of 10 letters, whole');
   assertEquals(namesClient('Brightline LLC', 'Transfer from BRIGHTLINES'), false, 'not a whole word');
   assertEquals(namesClient('Acme Inc', 'ACME'), false, 'one own word of 4 letters: never');
   assertEquals(namesClient('Global Services', 'GLOBAL SERVICES'), false, 'no own words: never');
   assertEquals(abroadMarks({ via: 'wise', client: 'Brightline Studio LLC' }, line('WISE BRIGHTLINE STUDIO'), 'PHP'), ['service', 'client']);
});
Deno.test('review A10: Telegram gets the abroad lines without auto-links (a client "Brightline.io")', () => {
   const r = evaluateIntake({ ...AB, abroad: { ...ABROAD, client: 'Brightline.io Studio' } } as IntakeAnswers, {
      rules: { payroll: true },
      proof: undefined
   } as unknown as IntakeReads);
   const out = payrollLine(r);
   assert(out && !/brightline\.io/i.test(out), String(out));
   assert(out!.includes('Brightline.\u200bio'), String(out));
});

// ── Review B2: a changed "Who pays you?" drops the old history's read in the same save (20261220190000), because the
// team card, the proof gaps, the placement and the limit ceiling read intake_reads.gcash as it is saved. ─────────────
Deno.test('B2: the team card reads the saved history as it is: kept, it shows; dropped by the payer change, it is gone', () => {
   const history = {
      path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 15000, warnings: [],
      history: { lines: 40, from: '2026-11-01', to: '2026-11-30', span_days: 30, money_in: 15000, largest_in: [], bet: { count: 0, lenders: [] } }
   };
   const row = (reads: IntakeReads) => ({ name: 'Carla Diaz', questions: [], answers: [], intake: { work: 'job', payer: 'abroad' }, intake_reads: reads });
   const card = (reads: IntakeReads) =>
      toTelegram(preScreenCard({ row: row(reads), url: 'https://example.test/x', account: '@x', buttons: [], holds: [] } as unknown as Parameters<typeof preScreenCard>[0]));
   assert(card({ rules: { payroll: true }, gcash: history } as unknown as IntakeReads).includes('Nov 1 to Nov 30'));
   assert(!card({ rules: { payroll: true } }).includes('Nov 1 to Nov 30'));
});
