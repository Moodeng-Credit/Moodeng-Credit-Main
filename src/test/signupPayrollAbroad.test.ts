// Sign-up payroll path, part 2 (migration 20261220190000, behind signup_payroll_path, off): "Who pays you?" and a client
// abroad (always a person looks, never a reject, never users.pay_route), the team's "Same company" pairs (server only),
// and the counts block's fixtures (real evaluateIntake output, read by the local Postgres test). Made-up people and
// companies only.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { answerLines } from '@/app/admin/incomeCheck/incomeCheckModel';
import { payrollBoxView, payrollCountsLines } from '@/app/admin/payrollPathModel';
import { cardSub, cardTitle } from '@/app/screen/intake/copy';
import {
   abroadAsRoute,
   type AbroadCheck,
   abroadHistoryLine,
   abroadJobLine,
   type AbroadRoute,
   abroadRouteKey,
   bandRouteOf,
   cardById,
   firstOpenCard,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   isCardId,
   payAiKey,
   payCheckState,
   payMatchView,
   payrollAnswers,
   type PayrollCheck,
   payrollCheckOf,
   payrollRouteKey,
   payrollSkipsInterview,
   PAYSLIP_EMPLOYER_OFF,
   payslipEmployerOff,
   sameCompanyFor,
   validAbroad,
   visibleCards
} from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { companyKey, type PayRoute, sameCompany } from '@/lib/intake/payroll';

import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';

const T = 'b'.repeat(32);
const file = (name: string) => ({ files: [{ path: `${T}/${name}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const ON: IntakeReads = { rules: { payroll: true } };
const ROUTE: PayRoute = {
   where: 'bank',
   account: 'BPI',
   when: 'twice',
   days: [15, 31],
   amount: 9_000,
   who: 'employer',
   from: 'Northwind Contact Co.'
};
const ABROAD: AbroadRoute = {
   via: 'wise',
   client: 'Brightline Studio LLC',
   where: 'gcash',
   account: null,
   when: 'twice',
   days: [15, 31],
   amount: 13_500
};

const payslip = (extra: Partial<IntakeRead> = {}): IntakeRead => ({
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
   employer: 'NORTHWIND CONTACT CO INC',
   ...extra
});
const check = (status: PayrollCheck['status'], extra: Partial<PayrollCheck> = {}, route: PayRoute = ROUTE): PayrollCheck => ({
   status,
   rows: status === 'matched' || status === 'mismatch' ? [{ date: '2026-12-15', amount: 9_000, sender: 'NORTHWIND CONTACT' }] : [],
   from_self: false,
   route: payrollRouteKey(route),
   ...(status === 'matched' ? { sender_ok: true } : {}),
   // Review round Q1: a "matched" check names the payday it judged paid.
   ...(status === 'matched' ? { judged: '2026-12-15' } : {}),
   ...extra
});
const history = (extra: Partial<IntakeRead> = {}): IntakeRead => ({
   path: `${T}/intake-gcash-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'gcash_history',
   monthly_php: 27_000,
   period_days: 32,
   currency: 'PHP',
   warnings: [],
   ...extra
});
const lines = (rows: AbroadCheck['rows'], near = true, route: AbroadRoute = ABROAD): AbroadCheck => ({
   route: abroadRouteKey(route),
   near,
   rows
});
// A contract or an earnings screen read as the reader does today ("other", or freelance_earnings in dollars: no peso figure).
const contract = (extra: Partial<IntakeRead> = {}): IntakeRead => ({
   path: `${T}/intake-proof-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'other',
   monthly_php: null,
   period_days: null,
   currency: 'USD',
   warnings: [],
   ...extra
});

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
const HERE: IntakeAnswers = { ...BASE, jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, payer: 'here', payroute: ROUTE };
const both = (a: IntakeAnswers, r: IntakeReads) => [evaluateIntake(a, r), srvEval.evaluateIntake(a, r)];

describe('client abroad: the cards', () => {
   const walk = (pool: IntakeAnswers, r: IntakeReads) => {
      const a: Record<string, unknown> = {};
      const order: string[] = [];
      for (let i = 0; i < 40; i++) {
         const open = firstOpenCard(a as IntakeAnswers, r);
         if (!open) break;
         order.push(open.id);
         if ((pool as Record<string, unknown>)[open.id] === undefined) break;
         a[open.id] = (pool as Record<string, unknown>)[open.id];
      }
      return order;
   };
   it('"Who pays you?" comes before the pay card; a client abroad gets its own card, no pay card and no "Your pay"', () => {
      const r: IntakeReads = { ...ON, proof: contract(), gcash: history({ abroad_check: lines([]) }) };
      const order = walk(AB, r);
      expect(order.slice(0, 6)).toEqual(['work', 'jobkind', 'jobstart', 'payer', 'abroad', 'side']);
      expect(order).not.toContain('payroute');
      expect(order).not.toContain('paymatch');
      expect(order).toContain('proof');
      expect(order, order.join(',')).toContain('gcash');
      expect(order).toContain('bill');
   });
   it('a company here: everything as built (the pay card right after "Who pays you?")', () => {
      const order = walk(HERE, { ...ON, proof: payslip(), gcash: history({ payroll_check: check('matched') }) });
      expect(order.slice(0, 6)).toEqual(['work', 'jobkind', 'jobstart', 'payer', 'payroute', 'side']);
      expect(order).not.toContain('abroad');
   });
   it('a row from before this card (pay card answered, no "Who pays you?"): never asked it, a company here', () => {
      const a: IntakeAnswers = { ...HERE };
      delete a.payer;
      const seen = visibleCards(a, { ...ON, proof: payslip(), gcash: history({ payroll_check: check('matched') }) }).map((c) => c.id);
      expect(seen).not.toContain('payer');
      expect(seen).toContain('payroute');
   });
   it('off the path, and unstamped rows: none of it (not on the unstamped whitelist either)', () => {
      expect(visibleCards({ work: 'job' }, {}).map((c) => c.id)).not.toContain('payer');
      for (const id of ['payer', 'abroad']) expect(isCardId(id)).toBe(false);
   });
   it('the answer: a service from the list, a real client name, the pay card’s checks (the same on the server)', () => {
      const valid = (v: unknown) => [cardById('abroad')!.valid(v, AB, ON), srvCards.cardById('abroad')!.valid(v, AB, ON)];
      expect(valid(ABROAD)).toEqual([true, true]);
      expect(valid({ ...ABROAD, via: 'crypto' })).toEqual([false, false]);
      expect(valid({ ...ABROAD, client: 'my client' })).toEqual([false, false]);
      expect(valid({ ...ABROAD, client: 'okay' })).toEqual([false, false]);
      expect(valid({ ...ABROAD, client: 'pay.me/brightline' })).toEqual([false, false]);
      expect(valid({ ...ABROAD, days: [15] })).toEqual([false, false]);
      expect(valid({ ...ABROAD, amount: 0 })).toEqual([false, false]);
      expect(valid({ ...ABROAD, who: 'employer' })).toEqual([false, false]);
      expect(valid({ ...ABROAD, where: 'bank', account: 'BDO' })).toEqual([true, true]);
      expect(cardById('payer')!.valid('abroad', AB, ON)).toBe(true);
      expect(cardById('payer')!.valid('both', AB, ON)).toBe(false);
   });
   it('the band and payday come from what they said lands, in pesos (no new tier rule)', () => {
      expect(bandRouteOf(AB)).toEqual({
         where: 'gcash',
         account: null,
         when: 'twice',
         days: [15, 31],
         amount: 13_500,
         who: 'customers',
         from: null
      });
      const a = payrollAnswers(AB, ON);
      expect(a.payday).toBe('d1530');
      expect(a.band).toBe('b25');
      // The pay card answer left over from before they changed "Who pays you?" counts for nothing.
      expect(bandRouteOf({ ...AB, payroute: { ...ROUTE, amount: 3_000 } })?.amount).toBe(13_500);
   });
   it('the words: "Who pays you?", "How does your client pay you?" ("Your pay, not your loan."), the papers card and its line', () => {
      expect(cardTitle('payer', AB, 'en', ON)).toBe('Who pays you?');
      expect(cardTitle('abroad', AB, 'en', ON)).toBe('How does your client pay you?');
      expect(cardSub('abroad', 'en', AB, ON)).toBe('Your pay, not your loan.');
      expect(cardTitle('proof', AB, 'en', ON)).toBe('Show your contract, invoice or earnings screen');
      expect(cardSub('proof', 'en', AB, ON)).toBe('We look at who pays you and how much.');
      expect(cardTitle('gcash', AB, 'en', ON)).toBe('Show your GCash history, last 30 days');
      // A company here: as built.
      expect(cardTitle('proof', HERE, 'en', ON)).toBe('Show your payslips');
      expect(cardSub('proof', 'en', HERE, ON)).toBe('We look at your take-home pay.');
   });
});

describe('client abroad: always a person looks, never a reject', () => {
   const perfect: IntakeReads = {
      ...ON,
      proof: contract({ doc_type: 'freelance_earnings', currency: 'PHP', monthly_php: 27_000, period_days: 62 }),
      gcash: history({
         abroad_check: lines([{ date: '2026-12-15', amount: 13_500, sender: 'WISE PAYMENTS LTD', currency: 'PHP', marks: ['service'] }])
      })
   };
   it('even with the money in on the day from the service they named: the paycheck hold, "paid by a client abroad"', () => {
      for (const res of both(AB, perfect)) {
         expect(res.holds).toContain('paycheck');
         expect(res.outcome).toBe('held');
         expect(res.flags).toContain('Pay check: paid by a client abroad: a person looks');
         expect(res.payroll?.why).toBe('abroad');
         expect(res.payroll?.route).toBeNull();
      }
      expect(payCheckState(AB, perfect)).toEqual({ hold: 'paycheck', why: 'abroad' });
      // No "Your pay" card, no pay check, the AI chat is not skipped.
      expect(payMatchView(AB, perfect)).toBeNull();
      expect(payrollCheckOf({ ...AB, payroute: ROUTE }, { ...perfect, gcash: history({ payroll_check: check('matched') }) })).toBeNull();
      expect(payrollSkipsInterview(AB, perfect)).toBe(false);
   });
   it('the tier: what they said against the proof figure the reader gives, as today (an earnings screen in pesos: shown)', () => {
      const res = evaluateIntake(AB, perfect);
      expect(res.shownPhp).toBe(27_000);
      expect(res.tier).toBe('b25');
      // A contract in dollars: no peso figure from the reader today, so nothing is shown (and the band is capped as today).
      const usd = evaluateIntake(AB, { ...perfect, proof: contract() });
      expect(usd.shownPhp ?? null).toBeNull();
      expect(usd.tier).toBe('b10');
      // Review B5: a contract with a peso figure under what they said: "paper showed", never "payslip showed". (A dollar
      // contract has no figure: no "what doesn't add up" card and so no "incomplete"; the route is held for a person anyway.)
      const low = evaluateIntake(AB, { ...perfect, proof: contract({ currency: 'PHP', monthly_php: 9_000, period_days: 31 }) });
      expect(low.flags.some((f) => /paper showed ₱9,000/.test(f))).toBe(true);
      expect(low.flags.some((f) => /payslip showed/i.test(f))).toBe(false);
      expect(usd.holds).toContain('paycheck');
      expect(usd.holds).not.toContain('incomplete');
   });
   it('the team: "Job + pay" and "Pay in history" (marked lines; nothing near; stale; no history)', () => {
      const res = evaluateIntake(AB, perfect);
      expect(res.payroll?.abroadLines).toEqual([
         'Job + pay: Virtual assistant for Brightline Studio LLC (client abroad, pays by Wise) · ₱13,500 on the 15th and the last day, taken out to GCash',
         'Pay in history: Dec 15 ₱13,500 from WISE PAYMENTS LTD (names the service)'
      ]);
      const usd = lines([
         { date: '2026-12-16', amount: 240, sender: 'BRIGHTLINE STUDIO LLC', currency: 'USD', marks: ['foreign', 'client'] },
         { date: '2026-11-30', amount: 13_200, sender: 'BDO REMIT', currency: 'PHP', marks: [] }
      ]);
      expect(abroadHistoryLine(AB, { ...ON, gcash: history({ abroad_check: usd }) })).toBe(
         'Pay in history: Dec 16 USD 240 from BRIGHTLINE STUDIO LLC (foreign currency, names the client) · Nov 30 ₱13,200 from BDO REMIT'
      );
      expect(abroadHistoryLine(AB, { ...ON, gcash: history({ abroad_check: lines([]) }) })).toBe('Pay in history: nothing near those days');
      expect(abroadHistoryLine(AB, { ...ON, gcash: history({ abroad_check: lines([], true, { ...ABROAD, amount: 9_000 }) }) })).toBe(
         'Pay in history: they changed the pay answer after the history was read'
      );
      expect(abroadHistoryLine(AB, ON)).toBe('Pay in history: no history sent');
      // Review B4: what really happened when there are no lines: unreadable, or read without the check.
      expect(abroadHistoryLine(AB, { ...ON, gcash: history({ readable: false, status: 'unreadable' } as Partial<IntakeRead>) })).toBe('Pay in history: the history could not be read');
      expect(abroadHistoryLine(AB, { ...ON, gcash: history() })).toBe('Pay in history: not looked at (this history was read without the client-abroad check)');
      expect(abroadHistoryLine({ ...AB, gcash: { files: [], skipped: true } }, ON)).toBe('Pay in history: they could not add the history (skipped)');
      expect(abroadHistoryLine(AB, { ...ON, gcash: history({ pay_key: 'k' } as Partial<IntakeRead>) })).toBe(
         'Pay in history: read when they said a company here pays them, not looked at for the client abroad'
      );
      expect(abroadJobLine('bpo', { ...ABROAD, via: 'remit', where: 'cash' })).toBe(
         'Job + pay: Call center or BPO for Brightline Studio LLC (client abroad, pays by a remittance center) · ₱13,500 on the 15th and the last day, taken out in cash'
      );
   });
   it('the call line uses their own words', () => {
      expect(evaluateIntake(AB, perfect).callLines).toContain(
         'Brightline Studio LLC pays you ₱13,500 on the 15th and the last day from abroad, taken out to GCash — right?'
      );
   });
   it('the team’s answer list names both new answers', () => {
      const ls = answerLines(AB, perfect, null);
      const by = Object.fromEntries(ls.map((l) => [l.card, l]));
      expect(by.payer).toMatchObject({ title: 'Who pays you?', value: 'A client abroad' });
      expect(by.abroad.value).toBe('Wise from Brightline Studio LLC · ₱13,500 twice (15, last day), taken out to GCash');
      expect(ls.map((l) => l.card)).not.toContain('payroute');
   });
   it('a company here is unchanged by all of this (same result with and without "Who pays you?" answered)', () => {
      const r: IntakeReads = { ...ON, proof: payslip(), gcash: history({ payroll_check: check('matched') }) };
      const without = { ...HERE };
      delete without.payer;
      expect(evaluateIntake(HERE, r)).toEqual(evaluateIntake(without, r));
      expect(abroadAsRoute(undefined)).toBeNull();
      expect(validAbroad(undefined)).toBe(false);
   });
});

describe('Same company: the team’s pairs (server only)', () => {
   const r = (pairs?: IntakeReads['company_pairs']): IntakeReads => ({
      ...ON,
      proof: payslip({ employer: 'HELIX OUTSOURCING SOLUTIONS INC' }),
      gcash: history({ payroll_check: check('matched', { rows: [{ date: '2026-12-15', amount: 9_000, sender: 'NORTHWIND CONTACT' }] }) }),
      ...(pairs ? { company_pairs: pairs } : {})
   });
   const pair = { said: companyKey('Northwind Contact Co.'), seen: companyKey('HELIX OUTSOURCING SOLUTIONS INC') };
   it('one normaliser: the whole name without punctuation and legal endings (a pair covers only those two names)', () => {
      expect(companyKey('Northwind Contact Co.')).toBe('northwind contact');
      expect(companyKey('NORTHWIND CONTACT CO INC')).toBe('northwind contact');
      expect(companyKey('Northwind  contact, Corp.')).toBe('northwind contact');
      expect(companyKey('Cebu Pacific Air Inc')).toBe('cebu pacific air');
      expect(companyKey('Global Services Inc.')).toBe('global services');
      expect(companyKey('Inc.')).toBe('');
      expect(pair).toEqual({ said: 'northwind contact', seen: 'helix outsourcing solutions' });
   });
   it('without a pair: held for another employer on the payslip (the phone never has pairs)', () => {
      const res = evaluateIntake(HERE, r());
      expect(res.flags).toContain(PAYSLIP_EMPLOYER_OFF);
      expect(res.holds).toContain('paycheck');
      expect(payslipEmployerOff(HERE, r())).toBe(true);
   });
   it('with the pair (either way round): the same company, no hold for it; every sameCompany use on the path', () => {
      for (const p of [pair, { said: pair.seen, seen: pair.said }]) {
         expect(sameCompanyFor('Northwind Contact Co.', 'HELIX OUTSOURCING SOLUTIONS INC', { company_pairs: [p] })).toBe(true);
         for (const res of both(HERE, r([p]))) {
            expect(res.flags).not.toContain(PAYSLIP_EMPLOYER_OFF);
            expect(res.holds).not.toContain('paycheck');
            expect(res.flags.some((f) => f.startsWith('Company said:'))).toBe(false);
         }
         expect(payrollSkipsInterview(HERE, r([p]))).toBe(true);
      }
      expect(sameCompany('Northwind Contact Co.', 'HELIX OUTSOURCING SOLUTIONS INC')).toBe(false);
   });
   it('a pair for other names changes nothing', () => {
      const res = evaluateIntake(HERE, r([{ said: 'northwind contact', seen: 'bluefin' }]));
      expect(res.flags).toContain(PAYSLIP_EMPLOYER_OFF);
      // One word in common is not the pair.
      expect(sameCompanyFor('Northwind Contact Co.', 'HELIX INC', { company_pairs: [pair] })).toBe(false);
      expect(res.flags).toContain(PAYSLIP_EMPLOYER_OFF);
   });
});

// ── 2C: the counts block's rows, as evaluateIntake really returns them ─────────────────────────────────────────────
// Written to supabase/tests/fixtures/signup_payroll_counts.json (UPDATE_FIXTURES=1) and checked here every run, so the
// local Postgres test (signup_payroll_abroad.test.sql) always counts real results. "expect" = the counts block's
// bucket each row must land in (found_name / found_payslip / one reason).
const FIXTURE = 'supabase/tests/fixtures/signup_payroll_counts.json';
const SLIP = { net: 9_000, gross: 11_000, deductions: 2_000, start: '2026-12-01', end: '2026-12-15', pay_date: '2026-12-15' };
const unnamedCheck = (ai: 'salary' | 'wait'): PayrollCheck =>
   check('matched', {
      sender_ok: null,
      rows: [{ date: '2026-12-15', amount: 9_000, sender: null }],
      unnamed: {
         date: '2026-12-15',
         amount: 9_000,
         state: 'payslip_ok',
         net: 9_000,
         pay_date: '2026-12-15',
         period: { start: '2026-12-01', end: '2026-12-15' },
         cover: { from: '2026-11-20', to: '2026-12-19' },
         ai: { verdict: ai, why: ai === 'salary' ? 'A payroll transfer on payday.' : null }
      },
      ...(ai === 'salary' ? { by: 'payslip' as const } : {})
   });
const hereReads = (c: PayrollCheck | null, proof: Partial<IntakeRead> = {}, gcash: IntakeRead | null = history()): IntakeReads => ({
   ...ON,
   proof: payslip(proof),
   ...(gcash ? { gcash: { ...gcash, ...(c ? { payroll_check: c } : {}) } } : {})
});
// Paid ₱4,500 twice a month: the low band, where betting holds a row (evaluate.ts holdsOf).
const LOW_ROUTE: PayRoute = { ...ROUTE, amount: 4_500 };
/** A payslip-found check as the server leaves it (review P3/P5): the payslip passed its paper checks, the AI's verdict is for these facts. */
const slipReads = (ai: 'salary' | 'wait'): IntakeReads => {
   const r = hereReads(unnamedCheck(ai), { slip: SLIP, slip_check: { ok: true, why: [] } });
   const c = r.gcash!.payroll_check!;
   const u = c.unnamed!;
   const key = payAiKey(c, HERE, r, { date: u.date, amount: u.amount });
   return { ...r, gcash: { ...r.gcash!, payroll_check: { ...c, unnamed: { ...u, ai: { ...u.ai!, key } } } } };
};
const SCENES: Array<{ label: string; expect: string; a: IntakeAnswers; r: IntakeReads }> = [
   { label: 'found by name', expect: 'found_name', a: HERE, r: hereReads(check('matched')) },
   { label: 'found by payslip', expect: 'found_payslip', a: HERE, r: slipReads('salary') },
   { label: 'pay not as they said', expect: 'not_as_said', a: HERE, r: hereReads(check('mismatch')) },
   { label: 'cash', expect: 'cash', a: { ...HERE, payroute: { ...ROUTE, where: 'cash', account: null } }, r: hereReads(null, {}, null) },
   { label: 'no history', expect: 'no_history', a: { ...HERE, gcash: undefined }, r: hereReads(null, {}, null) },
   { label: 'wrong or short history', expect: 'short_history', a: HERE, r: hereReads(check('no_history')) },
   { label: 'changed answer', expect: 'changed', a: HERE, r: hereReads(check('matched', {}, { ...ROUTE, amount: 9_500 })) },
   {
      label: 'another employer on the payslip',
      expect: 'employer',
      a: HERE,
      r: hereReads(check('matched'), { employer: 'HELIX OUTSOURCING SOLUTIONS INC' })
   },
   { label: 'client abroad', expect: 'abroad', a: AB, r: { ...ON, proof: contract(), gcash: history({ abroad_check: lines([]) }) } },
   { label: 'AI not back yet (other)', expect: 'other', a: HERE, r: slipReads('wait') },
   // Review A2: found by name but held for betting (not about the pay): found, never waiting.
   {
      label: 'found by name, held for betting',
      expect: 'found_name',
      a: { ...HERE, payroute: LOW_ROUTE, g1: 'high', g2: 'some' } as IntakeAnswers,
      r: {
         ...ON,
         proof: payslip({ monthly_php: 9_000, net_monthly_php: 9_000 }),
         gcash: { ...history({ monthly_php: 9_000 }), payroll_check: check('matched', { rows: [{ date: '2026-12-15', amount: 4_500, sender: 'NORTHWIND CONTACT' }] }, LOW_ROUTE), betting: { total_php: 6_000, count: 14 } } as IntakeRead
      }
   },
   // Review A2: a seller and family money on the path have no payroll part: never counted as sign-ups.
   {
      label: 'seller (not counted)',
      expect: 'not_counted',
      a: { ...BASE, work: 'sell', jobkind: undefined, lands: 'gcash' } as IntakeAnswers,
      r: { ...ON, gcash: history() }
   },
   {
      label: 'family money (not counted)',
      expect: 'not_counted',
      a: { ...BASE, work: 'family', jobkind: undefined, famwho: 'parents', famname: 'Rosa', lands: 'gcash' } as IntakeAnswers,
      r: { ...ON, gcash: history() }
   }
];

describe('counts block fixtures: real evaluateIntake output', () => {
   const rows = SCENES.map((s) => ({ label: s.label, expect: s.expect, intake_result: evaluateIntake(s.a, s.r) }));
   it('each scene is the case it says (why, outcome, the employer flag)', () => {
      const by = Object.fromEntries(rows.map((x) => [x.label, x.intake_result]));
      expect(by['found by name'].payroll?.why).toBe('matched');
      expect(by['found by name'].outcome).toBe('result');
      expect(by['found by payslip'].payroll?.why).toBe('by_payslip');
      expect(by['found by payslip'].outcome).toBe('result');
      expect(by['pay not as they said'].payroll?.why).toBe('mismatch');
      expect(by['cash'].payroll?.why).toBe('cash');
      expect(by['no history'].payroll?.why).toBe('no_upload');
      expect(by['wrong or short history'].payroll?.why).toBe('no_history');
      expect(by['changed answer'].payroll?.why).toBe('stale');
      expect(by['another employer on the payslip'].flags).toContain(PAYSLIP_EMPLOYER_OFF);
      expect(by['another employer on the payslip'].payroll?.why).toBe('matched');
      expect(by['client abroad'].payroll?.why).toBe('abroad');
      expect(by['AI not back yet (other)'].payroll?.why).toBe('ai_wait');
      for (const x of rows.filter((y) => !y.expect.startsWith('found') && y.expect !== 'not_counted')) expect(x.intake_result.outcome, x.label).toBe('held');
      // Review A2: the betting row is found by name AND held, for betting only (no pay hold).
      // Review A4: the names the "Same company" tap pairs are on the real result (never only on a hand-made row).
      expect([by['another employer on the payslip'].payroll?.company, by['another employer on the payslip'].payroll?.employer]).toEqual([
         'Northwind Contact Co.',
         'HELIX OUTSOURCING SOLUTIONS INC'
      ]);
      const bet = by['found by name, held for betting'];
      expect(bet.payroll?.why).toBe('matched');
      expect(bet.holds).toContain('bet');
      expect(bet.holds.filter((h) => h === 'paycheck' || h === 'paymatch')).toEqual([]);
      // Sellers and family money: no payroll part (the counts read only rows with one).
      expect(by['seller (not counted)'].payroll).toBeUndefined();
      expect(by['family money (not counted)'].payroll).toBeUndefined();
   });
   it('the fixture file is exactly this output (UPDATE_FIXTURES=1 writes it)', () => {
      const text = `${JSON.stringify(rows, null, 1)}\n`;
      if (process.env.UPDATE_FIXTURES === '1') writeFileSync(FIXTURE, text);
      expect(readFileSync(FIXTURE, 'utf8')).toBe(text);
   });
});

describe('the admin page: the counts block and one row’s box', () => {
   const counts = {
      signups: 10,
      found: 2,
      found_name: 1,
      found_payslip: 1,
      waiting: 8,
      reasons: { not_as_said: 1, cash: 1, no_history: 1, short_history: 1, changed: 1, employer: 1, abroad: 1, other: 1 }
   };
   const none = { not_as_said: 0, cash: 0, no_history: 0, short_history: 0, changed: 0, employer: 0, abroad: 0, other: 0 };
   it('the words, reasons in a fixed order, zeros left out', () => {
      expect(payrollCountsLines(counts)).toEqual([
         'Payroll path, last 30 days: 10 sign-ups · pay found 2 (by name 1, by payslip 1) · waiting for a person 8',
         'Waiting: pay not as they said 1 · cash 1 · no history 1 · wrong or short history 1 · changed answer 1 · another employer on the payslip 1 · client abroad 1 · other 1'
      ]);
      expect(payrollCountsLines({ ...counts, signups: 1, found: 1, found_name: 1, found_payslip: 0, waiting: 0, reasons: none })).toEqual([
         'Payroll path, last 30 days: 1 sign-up · pay found 1 (by name 1, by payslip 0) · waiting for a person 0',
         null
      ]);
   });
   it('nothing when no stamped row in 30 days, or no answer (the RPC missing)', () => {
      expect(payrollCountsLines({ ...counts, signups: 0 })).toBeNull();
      expect(payrollCountsLines(null)).toBeNull();
   });
   it('a row’s box: stamped rows only; the "Pay check:" flags; the button only for another employer on the payslip', () => {
      const res = evaluateIntake(AB, { ...ON, proof: contract(), gcash: history({ abroad_check: lines([]) }) });
      const v = payrollBoxView({ payroll: true }, res);
      expect(v?.lines).toEqual(res.payroll?.abroadLines);
      expect(v?.flags).toEqual(['Pay check: paid by a client abroad: a person looks']);
      expect(v?.sameCompany).toBe(false);
      expect(payrollBoxView({ full_list: true }, res)).toBeNull();
      expect(payrollBoxView(null, res)).toBeNull();
      expect(payrollBoxView({ payroll: true }, null)).toBeNull();
      const held = evaluateIntake(HERE, {
         ...ON,
         proof: payslip({ employer: 'HELIX OUTSOURCING SOLUTIONS INC' }),
         gcash: history({ payroll_check: check('matched') })
      });
      expect(payrollBoxView({ payroll: true }, held)?.sameCompany).toBe(true);
   });
});
