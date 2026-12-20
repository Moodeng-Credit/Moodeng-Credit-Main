// Switch signup_payroll_path (rules.payroll stamped at the start of the pre-screening): the payroll path for people with a
// job. The card order, the payday and band worked out from "How do you get paid?", what each new answer must look like,
// "left over" with money sent to family and betting, the paymatch hold and flags, the interview skip, and the phone and
// server copies agreeing. With the rule off, nothing here applies (the other intake tests pin today's cards). Made-up
// people and companies only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
   cardById,
   firstOpenCard,
   fullList,
   evidenceOnly,
   familyRouteKey,
   jobkindGuess,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   isCardId,
   onPayroll,
   payCheckFlag,
   payCheckState,
   paymatchShown,
   payMatchView,
   type PayrollCheck,
   payrollAnswers,
   payrollDerived,
   payrollPayday,
   payrollRouteKey,
   payrollSkipsInterview,
   type PayslipFacts,
   payslipGrossRatio,
   payslipWindow,
   type UnnamedPay,
   unnamedPayState,
   visibleAnswers,
   visibleCards,
   payAiKey
} from '@/lib/intake/cards';
import { evaluateIntake, G1_MONTH_PHP, HOLD_LABEL, onlyProofHolds, payrollBetPhp, sameCompany } from '@/lib/intake/evaluate';
import { companyReadable, hasLinkText, LINK_PATTERN, nameText, PAY_MAX_PESOS, payDaysText, payPhrase, type PayRoute } from '@/lib/intake/payroll';
import * as srvPayroll from '../../supabase/functions/_shared/intakePayroll';
import { NO_EVIDENCE, seedState } from '@/lib/intake/interview';
import { decide } from '@/lib/intake/interviewDecide';
import { answerLines } from '@/app/admin/incomeCheck/incomeCheckModel';
import { cardSub, cardTitle } from '@/app/screen/intake/copy';
import { buildHouseholdBudget, homeCostsOf } from '@/app/admin/scorecard/householdBudget';
import { MAX_PESOS } from '@/lib/payAnswers';

import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';

const T = 'a'.repeat(32);
const file = (name: string) => ({ files: [{ path: `${T}/${name}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const ON: IntakeReads = { rules: { payroll: true } };
const ROUTE: PayRoute = { where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9_000, who: 'employer', from: 'Northwind Contact Co.' };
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
   // The sender's name printed and it is the company (a match without one is held: review R2).
   ...(status === 'matched' ? { sender_ok: true } : {}),
   // Review round Q1: a "matched" check names the payday it judged paid (one without it is held, "Paydays not checked").
   ...(status === 'matched' ? { judged: '2026-12-15' } : {}),
   ...extra
});
const history = (c: PayrollCheck | null, extra: Partial<IntakeRead> = {}): IntakeRead => ({
   path: `${T}/intake-gcash-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'bank_statement',
   monthly_php: 18_000,
   period_days: 32,
   currency: 'PHP',
   warnings: [],
   ...(c ? { payroll_check: c } : {}),
   ...extra
});
const reads = (c: PayrollCheck | null = check('matched'), extra: Partial<IntakeRead> = {}): IntakeReads => ({
   ...ON,
   proof: payslip(),
   gcash: history(c, extra)
});

/** Answers for every card a walk may meet; walk() answers whatever opens next, in order. */
const POOL: IntakeAnswers = {
   work: 'job',
   jobkind: { v: 'bpo', company: 'Northwind Contact Co.' },
   jobstart: 'gt12',
   payer: 'here',
   payroute: ROUTE,
   side: { has: 'no', from: [], amount: null },
   proof: file('intake-proof-1.jpg'),
   mismatch: { v: 'proof_right' },
   gcash: file('intake-gcash-1.jpg'),
   paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` },
   bill: file('intake-bill-1.jpg'),
   rent: { mode: 'pay', amount: 4_000 },
   bills: { none: false, amount: 2_500 },
   late: { v: 'no', amount: null },
   debts: { has: 'yes', who: ['family'], monthly: 1_500, late: 'no' },
   apphist: { used: 'no', why: null, gscore: null },
   famsend: { has: 'yes', amount: 3_000 },
   g1: 'mid',
   g2: 'no',
   purpose: { v: 'food' },
   payback: 'payday',
   backup: 'wait'
};
const walk = (r: IntakeReads, over: IntakeAnswers = {}): { a: IntakeAnswers; order: string[] } => {
   const pool = { ...POOL, ...over } as Record<string, unknown>;
   const a: Record<string, unknown> = {};
   const order: string[] = [];
   for (let i = 0; i < 40; i++) {
      const open = firstOpenCard(a as IntakeAnswers, r);
      if (!open) break;
      order.push(open.id);
      if (pool[open.id] === undefined) break;
      a[open.id] = pool[open.id];
   }
   return { a: a as IntakeAnswers, order };
};

describe('payroll path: who gets it', () => {
   it('only a stamped pre-screening, and only for a job', () => {
      expect(onPayroll({ work: 'job' }, ON)).toBe(true);
      expect(onPayroll({ work: 'job' }, {})).toBe(false);
      expect(onPayroll({ work: 'job' }, { rules: { full_list: true } })).toBe(false);
      for (const work of ['sell', 'family', 'student', 'none'] as const) expect(onPayroll({ work }, ON)).toBe(false);
   });
   it('implies the full list (take-home pay for "left over")', () => {
      expect(fullList(ON)).toBe(true);
      expect(fullList({})).toBe(false);
   });
   // Changed on purpose (addendum): sellers and family money on a stamped row get where the money comes in, its
   // history and a bill; never the job's cards.
   it('sellers on a stamped row: the full list plus where the money comes in, never the job’s cards', () => {
      const a: IntakeAnswers = { work: 'sell', sales: 30_000, band: 'b14' };
      const seen = visibleCards(a, ON).map((c) => c.id);
      expect(seen).toContain('lands');
      for (const id of ['jobkind', 'payroute', 'paymatch', 'famname']) expect(seen).not.toContain(id);
      // Unstamped: exactly as before.
      expect(visibleCards(a, { rules: { full_list: true } }).map((c) => c.id)).not.toContain('lands');
   });
});

describe('payroll path: the cards in order', () => {
   it('job kind, how long, how they get paid, extra income, the papers, "Your pay", the bill, costs, family, betting, the loan', () => {
      expect(walk(reads(check('matched'), { betting: { total_php: 700, count: 3 } })).order).toEqual([
         'work',
         'jobkind',
         'jobstart',
         'payer',
         'payroute',
         'side',
         'proof',
         'gcash',
         'paymatch',
         'bill',
         'rent',
         'bills',
         'debts',
         'apphist',
         'famsend',
         'g1',
         'g2',
         'purpose',
         'payback',
         'backup'
      ]);
   });
   it('with every other stamped rule on as well (a real row): the same cards, the payslip card still asked', () => {
      const all: IntakeReads = { ...reads(check('matched')), rules: { payroll: true, full_list: true, history30: true, evidence: true, business: true, apps: true } };
      const { order } = walk(all);
      const base = walk(reads(check('matched'))).order;
      const upTo = (l: string[]) => l.slice(0, l.indexOf('famsend') + 1);
      // The apps rule adds its own phone-apps card after these, as it does for everyone (the walk stops there).
      expect(upTo(order)).toEqual(upTo(base));
      expect(order).toContain('proof');
      expect(order).toContain('apps');
   });
   it('never asks payday, the band, hours, where pay lands or who they support', () => {
      const { a } = walk(reads());
      const seen = visibleCards(a, reads()).map((c) => c.id);
      for (const id of ['payday', 'band', 'worktime', 'lands', 'gcredit', 'gscore', 'people']) expect(seen).not.toContain(id);
   });
   it('nothing after the pay card until it is answered (no band yet)', () => {
      const { order } = walk(reads(), { payroute: undefined });
      expect(order).toEqual(['work', 'jobkind', 'jobstart', 'payer', 'payroute']);
   });
   it('no "Your pay" card without a check, for no history, for cash, or for a check of another answer', () => {
      for (const r of [reads(null), reads(check('no_history')), reads(check('cash')), reads(check('matched', {}, { ...ROUTE, amount: 9_500 }))]) {
         expect(walk(r).order).not.toContain('paymatch');
      }
      expect(walk(reads(check('not_found'))).order).toContain('paymatch');
      expect(walk(reads(check('mismatch'))).order).toContain('paymatch');
   });
   it('betting questions only when the history shows betting', () => {
      expect(walk(reads()).order).not.toContain('g1');
      expect(walk(reads(check('matched'), { betting: { total_php: 700, count: 3 } })).order).toEqual(expect.arrayContaining(['g1', 'g2']));
   });
});

describe('payroll path: the payday and band come from the pay card', () => {
   it.each([
      [{ when: 'twice', days: [15, 31] }, 'd1530'],
      [{ when: 'twice', days: [5, 20] }, 'd1530'],
      [{ when: 'once', days: [31] }, 'end'],
      [{ when: 'once', days: [25] }, 'end'],
      [{ when: 'once', days: [10] }, 'changes'],
      [{ when: 'weekly', days: [] }, 'week'],
      [{ when: 'changes', days: [] }, 'changes']
   ] as const)('%j → payday %s', (r, payday) => expect(payrollPayday(r as unknown as Pick<PayRoute, 'when' | 'days'>)).toBe(payday));
   it.each([
      [{ when: 'twice', amount: 4_000 }, 'u10'],
      [{ when: 'twice', amount: 7_000 }, 'b10'],
      [{ when: 'twice', amount: 9_000 }, 'b14'],
      [{ when: 'once', amount: 22_000 }, 'b20'],
      [{ when: 'weekly', amount: 7_000 }, 'b25'],
      [{ when: 'changes', amount: 26_000 }, 'b25']
   ] as const)('%j a month → band %s', (r, band) =>
      expect(payrollDerived({ ...ROUTE, days: r.when === 'twice' ? [15, 31] : r.when === 'once' ? [30] : [], ...r })?.band).toBe(band)
   );
   it('none without a whole answer', () => {
      expect(payrollDerived(undefined)).toBeNull();
      expect(payrollDerived({ ...ROUTE, amount: 0 })).toBeNull();
   });
   it('the worked-out payday and band win over anything saved, and count as their answers', () => {
      const a: IntakeAnswers = { ...POOL, payday: 'day', band: 'b25' };
      // No payslip read: their take-home as said (₱18,000 → b14).
      expect(payrollAnswers(a, ON)).toMatchObject({ payday: 'd1530', band: 'b14' });
      // A payslip with gross ₱22,000 and net ₱18,000: the said take-home scaled to gross (₱22,000 → b20, review item C).
      expect(visibleAnswers(a, reads())).toMatchObject({ payday: 'd1530', band: 'b20' });
      // Off the path: as saved.
      expect(payrollAnswers(a, {})).toBe(a);
   });
});

describe('payroll path: what each answer must look like', () => {
   const valid = (id: string, v: unknown, a: IntakeAnswers = POOL, r: IntakeReads = reads()) => cardById(id)!.valid(v, a, r);
   it('job kind: a kind and a real company name', () => {
      expect(valid('jobkind', { v: 'va', company: 'Harbor Remote Staffing' })).toBe(true);
      for (const company of ['ok', 'company', 'n/a', 'NA', 'x', 'my company', '', 'a'.repeat(61)]) expect(valid('jobkind', { v: 'bpo', company })).toBe(false);
      expect(valid('jobkind', { v: 'nurse', company: 'Harbor' })).toBe(false);
      expect(valid('jobkind', { v: 'bpo', company: 'Harbor', extra: 1 })).toBe(false);
   });
   it('pay card: the loan form card’s checks, sent by the employer', () => {
      expect(valid('payroute', ROUTE)).toBe(true);
      // The account named first is never taken from the phone (review item G).
      expect(valid('payroute', { ...ROUTE, was: 'GCash' })).toBe(false);
      expect(valid('payroute', { ...ROUTE, was: null })).toBe(true);
      expect(valid('payroute', { ...ROUTE, from: 'Northwind https://x.example' })).toBe(false);
      expect(valid('payroute', { ...ROUTE, from: '[Northwind](x)' })).toBe(false);
      expect(valid('jobkind', { v: 'bpo', company: 'Northwind ftp://x' })).toBe(false);
      expect(valid('famname', '[Rosa](x)')).toBe(false);
      expect(valid('payroute', { ...ROUTE, who: 'family' })).toBe(false);
      expect(valid('payroute', { ...ROUTE, from: 'Mama' })).toBe(false);
      expect(valid('payroute', { ...ROUTE, days: [15] })).toBe(false);
      expect(valid('payroute', { ...ROUTE, where: 'bank', account: null })).toBe(false);
      expect(valid('payroute', { ...ROUTE, note: 'x' })).toBe(false);
   });
   it('"Your pay": only for the history read on the card now', () => {
      expect(valid('paymatch', { v: 'anyway', path: `${T}/intake-gcash-1.jpg` })).toBe(true);
      expect(valid('paymatch', { v: 'ok', path: `${T}/intake-gcash-9.jpg` })).toBe(false);
      expect(valid('paymatch', { v: 'maybe', path: `${T}/intake-gcash-1.jpg` })).toBe(false);
   });
   it('money to family: no, or an amount', () => {
      expect(valid('famsend', { has: 'no', amount: null })).toBe(true);
      expect(valid('famsend', { has: 'yes', amount: 2_000 })).toBe(true);
      expect(valid('famsend', { has: 'yes', amount: 0 })).toBe(false);
      expect(valid('famsend', { has: 'no', amount: 2_000 })).toBe(false);
   });
   it('the new cards are not on the unstamped rows’ whitelist', () => {
      for (const id of ['jobkind', 'payroute', 'paymatch', 'famsend']) expect(isCardId(id)).toBe(false);
   });
   it('the most one pay can be is the loan form’s', () => expect(PAY_MAX_PESOS).toBe(MAX_PESOS));
});

describe('payroll path: the end', () => {
   const end = (r: IntakeReads, over: IntakeAnswers = {}) => evaluateIntake(walk(r, over).a, r);
   it('left over takes off rent, bills, debts, money to family and betting, from the take-home pay', () => {
      const r = reads(check('matched'), { betting: { total_php: 700, count: 3 } });
      const res = end(r);
      // 18,000 net − 4,000 − 2,500 − 1,500 − 3,000 − betting (the larger of ₱700 seen and the middle of "mid")
      const bet = Math.max(700, G1_MONTH_PHP.mid);
      expect(res.leftOverPhp).toBe(18_000 - 4_000 - 2_500 - 1_500 - 3_000 - bet);
      expect(res.leftOverSum).toEqual({ payPhp: 18_000, net: true, rentPhp: 4_000, billsPhp: 2_500, debtsPhp: 1_500, famPhp: 3_000, betPhp: bet });
      expect(res.holds).toEqual([]);
      expect(res.outcome).toBe('result');
   });
   it('betting a month: the reader’s monthly figure, else the middle of their answer', () => {
      const a = walk(reads()).a;
      expect(payrollBetPhp(a, reads(check('matched'), { betting: { total_php: 900, count: 2 } }))).toBe(900);
      const lines = { history: { bet: { total: 4_000, count: 5 } } } as unknown as Partial<IntakeRead>;
      // The larger of the two (review item K): the history's ₱4,000 over "high", and "high" over a smaller history figure.
      expect(payrollBetPhp({ ...a, g1: 'high' }, reads(check('matched'), lines))).toBe(Math.max(4_000, G1_MONTH_PHP.high));
      expect(payrollBetPhp({ ...a, g1: 'high' }, reads(check('matched'), { betting: { total_php: 100, count: 1 } }))).toBe(G1_MONTH_PHP.high);
      expect(payrollBetPhp(a, reads(check('matched')))).toBe(0);
   });
   it('nothing left is the costs hold', () => {
      expect(end(reads(), { famsend: { has: 'yes', amount: 12_000 } }).holds).toContain('costs');
   });
   it.each(['mismatch', 'not_found'] as const)('%s: the paymatch hold (never a reject)', (status) => {
      const res = end(reads(check(status)), { paymatch: { v: 'anyway', path: `${T}/intake-gcash-1.jpg` } });
      expect(res.holds).toContain('paymatch');
      expect(res.outcome).toBe('held');
      expect(HOLD_LABEL.paymatch.length).toBeGreaterThan(10);
   });
   it('their own name on the money is never their pay: a hold', () => {
      expect(end(reads(check('matched', { from_self: true }))).holds).toContain('paymatch');
   });
   it('no check on the history: a person checks (paycheck hold), never a reject', () => {
      const res = end(reads(null));
      expect(res.holds).not.toContain('paymatch');
      expect(res.holds).toContain('paycheck');
      expect(res.outcome).toBe('held');
      expect(res.flags).toContain('Pay check: the history could not be read');
   });
   it('the company that is on neither paper is flagged, with all three names', () => {
      const r: IntakeReads = { ...ON, proof: payslip({ employer: 'Bayside Foods Inc' }), gcash: history(check('matched', { rows: [{ date: '2026-12-15', amount: 9_000, sender: 'BAYSIDE FOODS' }] })) };
      expect(end(r).flags).toContain('Company said: Northwind Contact Co. · payslip: Bayside Foods Inc · bank sender: BAYSIDE FOODS');
      expect(end(reads()).flags.some((f) => f.startsWith('Company said'))).toBe(false);
      expect(sameCompany('Northwind Contact Co.', 'NORTHWIND CONTACT CO INC')).toBe(true);
      expect(sameCompany('Global Services Inc', 'Global Contact Center')).toBe(false);
   });
   it('the team gets the job and the check', () => {
      expect(end(reads()).payroll).toMatchObject({ kind: 'bpo', company: 'Northwind Contact Co.', employer: 'NORTHWIND CONTACT CO INC', netPhp: 18_000, check: { status: 'matched' } });
   });
   it('the call line says their own pay card, not the worked-out payday', () => {
      expect(end(reads()).callLines).toContain('Northwind Contact Co. pays you ₱9,000 on the 15th and the last day, into BPI — right?');
   });
   it('off the path the same answers end as before (no payroll keys)', () => {
      const res = evaluateIntake(walk(reads()).a, { proof: payslip(), gcash: history(check('matched')) });
      expect(res.payroll).toBeUndefined();
      expect(res.leftOverSum).toBeUndefined();
      expect(res.holds).not.toContain('paymatch');
   });
});

describe('payroll path: the AI chat after the cards', () => {
   it('skipped only when the pay was found and a payslip was read', () => {
      const a = walk(reads()).a;
      const found = () => reads(check('matched', { sender_ok: true }));
      expect(payrollSkipsInterview(a, found())).toBe(true);
      // Review item E: the sender must be their employer for sure, and the company typed must be the payslip's.
      expect(payrollSkipsInterview(a, reads(check('matched', { sender_ok: null })))).toBe(false);
      expect(payrollSkipsInterview(a, { ...found(), proof: payslip({ employer: 'Bayside Foods Inc' }) })).toBe(false);
      expect(payrollSkipsInterview(a, reads(check('matched', { sender_ok: true }, { ...ROUTE, amount: 9_500 })))).toBe(false);
      expect(payrollSkipsInterview(a, reads(check('not_found')))).toBe(false);
      expect(payrollSkipsInterview(a, reads(null))).toBe(false);
      expect(payrollSkipsInterview(a, { ...reads(), proof: payslip({ doc_type: 'bank_statement' }) })).toBe(false);
      expect(payrollSkipsInterview(a, { ...reads(), rules: {} })).toBe(false);
   });
});


// Review of PR #2400 (the reviewer's scripts bypass.ts and band.ts, as tests). The automatic ✅ on the path only when
// the pay was found in the history checked against the pay answer as it is now; every other state waits for a person.
describe('payroll path review: the pay hold cannot be walked around', () => {
   const FULL: IntakeAnswers = { ...POOL, famsend: { has: 'no', amount: null }, debts: { has: 'no', who: [], monthly: null, late: null } };
   const both = (a: IntakeAnswers, r: IntakeReads) => [evaluateIntake(a, r), srvEval.evaluateIntake(a, r)];
   it('as read, not found: paymatch (the reviewer: held [paymatch])', () => {
      for (const res of both({ ...FULL, paymatch: { v: 'anyway', path: `${T}/intake-gcash-1.jpg` } }, reads(check('not_found')))) {
         expect(res.holds).toContain('paymatch');
         expect(res.outcome).toBe('held');
      }
   });
   it('Back, then another amount after the read: the old check no longer counts (was: result [])', () => {
      const a: IntakeAnswers = { ...FULL, payroute: { ...ROUTE, amount: 9_001 } };
      delete a.paymatch;
      for (const res of both(a, reads(check('not_found')))) {
         expect(res.holds).toContain('paycheck');
         expect(res.outcome).toBe('held');
         expect(res.flags).toContain(payCheckFlag('stale'));
      }
      expect(payCheckState(a, reads(check('matched')))).toEqual({ hold: 'paycheck', why: 'stale' });
   });
   it('review round Q1: a "matched" check that does not name the payday it judged is held ("Paydays not checked"), the card stays neutral', () => {
      const old = check('matched');
      delete old.judged;
      expect(payCheckState(FULL, reads(old))).toEqual({ hold: 'paycheck', why: 'unchecked' });
      expect(payCheckState(FULL, reads(check('no_history', { unchecked: 'they said the payday changes' })))).toEqual({ hold: 'paycheck', why: 'unchecked' });
      expect(payMatchView(FULL, reads(old))).toBe('neutral');
      for (const res of both(FULL, reads(old))) expect(res.holds).toContain('paycheck');
   });
   it('review round Q3: a payday between the day the history was read and Send is held ("A payday came after the history was sent")', () => {
      const c = check('matched', { read_day: '2026-12-14', judged: '2026-11-30' });
      expect(payCheckState(FULL, reads(c))).toEqual({ hold: null, why: 'matched' });
      expect(payCheckState(FULL, { ...reads(c), send_day: '2026-12-15' })).toEqual({ hold: null, why: 'matched' });
      expect(payCheckState(FULL, { ...reads(c), send_day: '2026-12-16' })).toEqual({ hold: 'paycheck', why: 'since_read' });
   });
   it('paid in cash: a person checks (was: result [])', () => {
      const cash: PayRoute = { ...ROUTE, where: 'cash', account: null };
      const a: IntakeAnswers = { ...FULL, payroute: cash };
      delete a.paymatch;
      for (const res of both(a, reads(check('cash', {}, cash)))) {
         expect(res.holds).toContain('paycheck');
         expect(res.outcome).toBe('held');
      }
   });
   it('wrong account, a short history, no money in (no_history): a person checks (was: result [])', () => {
      const a: IntakeAnswers = { ...FULL };
      delete a.paymatch;
      for (const res of both(a, reads(check('no_history')))) expect(res.holds).toContain('paycheck');
   });
   it('no history sent at all, and history skipped: a person checks', () => {
      const a: IntakeAnswers = { ...FULL, gcash: { files: [], skipped: true } as never };
      delete a.paymatch;
      for (const res of both(a, { ...ON, proof: payslip() })) {
         expect(res.holds).toContain('paycheck');
         expect(res.flags).toContain(payCheckFlag('no_upload'));
      }
   });
   it('mismatch and their own name: paymatch; found and current: no pay hold', () => {
      for (const res of both({ ...FULL, paymatch: { v: 'anyway', path: `${T}/intake-gcash-1.jpg` } }, reads(check('mismatch')))) expect(res.holds).toContain('paymatch');
      for (const res of both(FULL, reads(check('matched', { from_self: true })))) expect(res.holds).toContain('paymatch');
      for (const res of both(FULL, reads(check('matched')))) {
         expect(res.holds).not.toContain('paymatch');
         expect(res.holds).not.toContain('paycheck');
      }
   });
   it('a history read after Send (nobody there to tap "Your pay"): held for a person, never left incomplete', () => {
      const a: IntakeAnswers = { ...FULL };
      delete a.paymatch;
      for (const res of both(a, reads(check('not_found')))) {
         expect(res.outcome).toBe('held');
         expect(res.holds).toContain('paymatch');
         expect(res.holds).not.toContain('incomplete');
      }
   });
   it('a friend’s name as the company, the friend’s transfers matched, a payslip from another employer: paycheck', () => {
      const friend: PayRoute = { ...ROUTE, from: 'Juan Dela Cruz' };
      const a: IntakeAnswers = { ...FULL, jobkind: { v: 'bpo', company: 'Juan Dela Cruz' }, payroute: friend };
      const r: IntakeReads = {
         ...ON,
         proof: payslip({ employer: 'Bayside Foods Inc' }),
         gcash: history(check('matched', { sender_ok: true, rows: [{ date: '2026-12-15', amount: 9_000, sender: 'JUAN DELA CRUZ' }] }, friend))
      };
      for (const res of both(a, r)) {
         expect(res.holds).toContain('paycheck');
         expect(res.outcome).toBe('held');
         expect(res.flags).toContain('Pay check: the company they typed is not the employer on the payslip');
      }
   });
   it.each(['NORTHWIND CONTACT CO INC', 'Northwind Contact Philippines Corp', 'Northwind Contact Center, Inc.', 'NORTHWIND PHILS. CORPORATION'])(
      'the same company spelled differently on the payslip (%s): not held by this rule',
      (employer) => {
         for (const res of both(FULL, { ...reads(check('matched', { sender_ok: true })), proof: payslip({ employer }) })) {
            expect(res.holds).not.toContain('paycheck');
            expect(res.flags).not.toContain('Pay check: the company they typed is not the employer on the payslip');
         }
      }
   );
   it('no payslip read, or no readable employer on it: unchanged (the history check decides)', () => {
      const friend: PayRoute = { ...ROUTE, from: 'Juan Dela Cruz' };
      const a: IntakeAnswers = { ...FULL, jobkind: { v: 'bpo', company: 'Juan Dela Cruz' }, payroute: friend };
      const gcash = history(check('matched', { sender_ok: true }, friend));
      for (const proof of [undefined, payslip({ employer: null }), payslip({ employer: 'Inc.' }), payslip({ readable: false }), payslip({ doc_type: 'bank_statement' })]) {
         for (const res of both(a, { ...ON, ...(proof ? { proof } : {}), gcash })) {
            expect(res.holds).not.toContain('paycheck');
            expect(res.flags).not.toContain('Pay check: the company they typed is not the employer on the payslip');
         }
      }
   });
   it('each hold has a short team label, and neither is ever a reject', () => {
      expect(HOLD_LABEL.paymatch).toBe('Pay seen in their history, but not as they said');
      expect(HOLD_LABEL.paycheck).toBe('Pay not checked against their history');
   });
   it('sellers and family money: no new hold (the addendum’s rule)', () => {
      const sell: IntakeAnswers = { work: 'sell', sales: 30_000, band: 'b14', lands: 'gcash' };
      expect(payCheckState(sell, ON)).toBeNull();
      expect(payCheckState({ work: 'family', famname: 'Rosa', lands: 'gcash' }, ON)).toBeNull();
   });
});

describe('payroll path review: the band with a payslip (gross / net)', () => {
   const FULL: IntakeAnswers = { ...POOL, famsend: { has: 'no', amount: null }, debts: { has: 'no', who: [], monthly: null, late: null }, mismatch: { v: 'proof_right' } };
   const at = (amount: number, px: Partial<IntakeRead> = {}) => {
      const route: PayRoute = { ...ROUTE, amount };
      const a: IntakeAnswers = { ...FULL, payroute: route };
      const r: IntakeReads = { ...ON, proof: payslip(px), gcash: history(check('matched', {}, route)) };
      return { a, r, res: evaluateIntake(a, r) };
   };
   it('the reviewer’s person (₱9,000 twice, payslip gross ₱22,000 net ₱18,000) lands where today’s full list puts b20', () => {
      const { res } = at(9_000);
      expect(res).toMatchObject({ said: 'b20', tier: 'b20', group: 'g4' });
      const today = evaluateIntake({ ...FULL, payroute: undefined, jobkind: undefined, payday: 'd1530', band: 'b20', worktime: { type: 'full', days: 5, hours: 8 } } as IntakeAnswers, {
         rules: { full_list: true },
         proof: payslip(),
         gcash: history(null)
      });
      expect(today.group).toBe(res.group);
   });
   it('said well above: the existing mismatch card (scaling never hides it)', () => {
      const { a, r } = at(20_000, { monthly_php: 12_000, net_monthly_php: 10_000 });
      const noMismatch = { ...a };
      delete noMismatch.mismatch;
      expect(visibleCards(noMismatch, r).map((c) => c.id)).toContain('mismatch');
   });
   it('said well below: the lower band wins', () => {
      const { res } = at(4_000);
      expect(res.said).toBe('u10');
      expect(res.tier).toBe('u10');
   });
   it('a payslip without a net figure: today’s comparison (said as typed)', () => {
      const { res } = at(9_000, { net_monthly_php: null });
      expect(res).toMatchObject({ said: 'b14', tier: 'b14', group: 'g3' });
   });
});

describe('payroll path review: the real paydays in every sentence', () => {
   it('the call line for pay that changes says a month, never one payment', () => {
      const r: PayRoute = { ...ROUTE, when: 'changes', days: [], amount: 26_000 };
      expect(payPhrase(r)).toBe('about ₱26,000 a month, on days that change');
      expect(payPhrase(ROUTE)).toBe('₱9,000 on the 15th and the last day');
      expect(payDaysText({ when: 'twice', days: [5, 20] })).toBe('on the 5th and the 20th');
   });
   it('the chat’s team line says their own days, not the 15th and 30th', () => {
      const a: IntakeAnswers = { ...POOL, payroute: { ...ROUTE, days: [5, 20] } };
      const s = seedState(a);
      expect(s.story.payDays).toBe('on the 5th and the 20th');
      expect(decide(s, NO_EVIDENCE).summary.join(' ')).toContain('Paid on the 5th and the 20th');
      // Off the path (no pay card): the old words for the old answer.
      expect(seedState({ work: 'job', payday: 'd1530' }).story.payDays ?? null).toBeNull();
   });
});

describe('payroll path: phone and server copies', () => {
   it('the pay card checks are the same file on both sides', () => {
      expect(readFileSync('supabase/functions/_shared/intakePayroll.ts', 'utf8')).toBe(readFileSync('src/lib/intake/payroll.ts', 'utf8'));
   });
   it('the same cards and end for the same answers', () => {
      for (const r of [reads(), reads(check('not_found')), reads(null), reads(check('matched', { from_self: true }))]) {
         const { a } = walk(r);
         expect(srvCards.visibleCards(a, r).map((c) => c.id)).toEqual(visibleCards(a, r).map((c) => c.id));
         expect(srvEval.evaluateIntake(a, r)).toEqual(evaluateIntake(a, r));
         expect(srvCards.payrollSkipsInterview(a, r)).toBe(payrollSkipsInterview(a, r));
      }
   });
});

// The server's compare of a history with the pay card: supabase/functions/_shared/intakePayrollCheck.test.ts (Deno: it
// reads the rows with incomeDocs.ts, which vitest cannot load).

describe('payroll path: the team’s money-left block', () => {
   const signUp = {
      rent: { mode: 'pay', amount: 4_000 },
      bills: { none: false, amount: 2_500 },
      debts: { has: 'yes', monthly: 1_500 },
      jobkind: { v: 'bpo', company: 'Northwind Contact Co.' },
      famsend: { has: 'yes', amount: 3_000 }
   };
   const lc = { from: 'sign_up', answers: signUp, sign_up: signUp };
   const goes = { paper: 'history', days: 30, lines: 10, outPhp: 15_000, kinds: [{ kind: 'betting', label: 'Betting', php: 700, share: 0.05 }], recipients: [], asks: 0, currency: 'PHP' };
   const user = { loan_checkin: lc, pay_route: { ...ROUTE }, pay_route_at: '2026-12-20T00:00:00Z' };
   it('reads the job and money to family from the sign-up answers', () => {
      expect(homeCostsOf(lc)).toMatchObject({ job: { kind: 'bpo', company: 'Northwind Contact Co.' }, famPhp: 3_000 });
   });
   it('takes money to family and betting off, with every line said', () => {
      const h = buildHouseholdBudget({ user, income: null, goes: goes as never })!;
      expect(h.sendsPhp).toBe(3_000);
      expect(h.sendsFromSignUp).toBe(true);
      expect(h.betPhp).toBe(700);
      // said pay ₱18,000 a month − 4,000 − 2,500 − 1,500 − 700 (betting) − 3,000 (family)
      expect(h.leftAfterBills).toBe(6_300);
   });
   it('sellers and family money on the path: "money in", money to family for sellers only', () => {
      const sell = { work: 'sell', lands: 'gcash', famsend: { has: 'yes', amount: 2_000 }, rent: signUp.rent, bills: signUp.bills, debts: signUp.debts };
      expect(homeCostsOf({ from: 'sign_up', answers: sell, sign_up: sell })).toMatchObject({ moneyIn: 'sell', famPhp: 2_000 });
      const fam = { work: 'family', lands: 'gcash', famname: 'Rosa', rent: signUp.rent };
      expect(homeCostsOf({ from: 'sign_up', answers: fam, sign_up: fam })).toMatchObject({ moneyIn: 'family', famPhp: 0 });
      // A seller on an unstamped row (no "where does the money come in" saved): as before.
      const old = { work: 'sell', rent: signUp.rent };
      expect('moneyIn' in homeCostsOf({ from: 'sign_up', answers: old, sign_up: old })).toBe(false);
   });
   it('anyone else: exactly as before (no job, no family from sign-up, no betting line)', () => {
      const plain = { from: 'sign_up', answers: { ...signUp, jobkind: undefined, famsend: undefined }, sign_up: { ...signUp, jobkind: undefined, famsend: undefined } };
      expect('job' in homeCostsOf(plain)).toBe(false);
      const h = buildHouseholdBudget({ user: { ...user, loan_checkin: plain }, income: null, goes: goes as never })!;
      expect(h.sendsPhp).toBe(0);
      expect('betPhp' in h).toBe(false);
      expect('sendsFromSignUp' in h).toBe(false);
   });
});

describe('payroll path: the team’s answer list', () => {
   it('names the new answers in the order asked, payday and band said to be worked out', () => {
      const a = { ...walk(reads()).a, payday: 'd1530', band: 'b14' } as IntakeAnswers;
      const lines = answerLines(a, reads(), null);
      const by = Object.fromEntries(lines.map((l) => [l.card, l]));
      expect(lines.slice(0, 7).map((l) => l.card)).toEqual(['work', 'jobkind', 'jobstart', 'payer', 'payroute', 'payday', 'band']);
      expect(by.payer).toMatchObject({ title: 'Who pays you?', value: 'A company here' });
      expect(by.jobkind).toMatchObject({ title: 'What kind of job?', value: 'Call center or BPO · Northwind Contact Co.' });
      expect(by.payroute.value).toBe('₱9,000 twice (15, last day) into BPI · from Northwind Contact Co.');
      expect(by.famsend.value).toBe('₱3,000 a month');
      expect(by.payday.note).toBe('Worked out from how they get paid');
   });
});

describe('the job asked once: the job card’s guess from what they typed', () => {
   const ask = (a: string) => [{ q: 'Which company or account do you work for?', a }];
   it.each([
      ['Call center agent', null, ask('Northwind Contact Co.'), { v: 'bpo', company: 'Northwind Contact Co.' }],
      ['CSR night shift', 'bpo', ask('at Bluefin Outsourcing'), { v: 'bpo', company: 'Bluefin Outsourcing' }],
      ['customer service rep', null, [], { v: 'bpo', company: null }],
      ['agent', 'bpo', ask('ok'), { v: 'bpo', company: null }],
      // The reader files virtual assistants under bpo: what they typed wins.
      ['Virtual assistant for a US client', 'bpo', ask('Harbor Lane Realty'), { v: 'va', company: 'Harbor Lane Realty' }],
      ['VA', null, ask('my client'), { v: 'va', company: null }],
      ['freelance admin assistant', null, [], { v: 'va', company: null }],
      ['Teacher', 'teacher', [{ q: 'Where do you teach, and what grade?', a: 'Grade 3' }], { v: 'other', company: null }],
      ['Cashier', 'store', ask('Sunrise Mart'), { v: 'other', company: 'Sunrise Mart' }],
      ['', null, ask('Northwind Contact Co.'), { v: null, company: null }],
      [null, null, [], { v: null, company: null }]
   ] as const)('%s (%s) → %j', (job, category, followups, want) => {
      expect(jobkindGuess(job, category, followups)).toEqual(want);
      expect(srvCards.jobkindGuess(job, category, followups)).toEqual(want);
   });
   it('a company name that is a word for "family" or "my company" is not taken', () => {
      for (const a of ['my company', 'Mama', 'family', 'n/a']) expect(jobkindGuess('Call center agent', 'bpo', ask(a)).company).toBeNull();
   });
});

describe('sellers and family money on the path (addendum)', () => {
   const MORE: IntakeAnswers = {
      sales: 30_000,
      band: 'b14',
      lands: 'gcash',
      famwho: 'children',
      famname: 'Rosa',
      famoften: 'month',
      famwhen: 'end',
      billsby: { who: 'me', other: null } as never,
      people: 'two' as never
   };
   const go = (work: 'sell' | 'family', r: IntakeReads, over: IntakeAnswers = {}) => walk(r, { ...MORE, ...over, work });
   it('sellers: where the money comes in after the band, then its history, money to family and a bill', () => {
      const { order } = go('sell', ON);
      for (const id of ['lands', 'gcash', 'famsend', 'bill']) expect(order).toContain(id);
      expect(order.indexOf('lands')).toBe(order.indexOf('band') + 1);
      for (const id of ['jobkind', 'payroute', 'paymatch', 'famname']) expect(order).not.toContain(id);
   });
   it('sellers paid in cash: no history asked by the path (today’s rules, a person checks)', () => {
      const { order } = go('sell', ON, { lands: 'cash' });
      expect(order).toContain('lands');
      expect(order).not.toContain('gcash');
   });
   it('family money: their first name after "Who sends it?", where it arrives, its history and a bill; no money-to-family card', () => {
      const { order } = go('family', ON);
      expect(order.slice(0, 3)).toEqual(['work', 'famwho', 'famname']);
      for (const id of ['lands', 'gcash']) expect(order).toContain(id);
      expect(order).not.toContain('famsend');
      const all = visibleCards(walk(ON, { ...MORE, work: 'family' }).a, ON).map((c) => c.id);
      expect(all).toContain('bill');
   });
   it('family money from parents still ends at "Not yet" on the first card (no name asked)', () => {
      expect(go('family', ON, { famwho: 'parents' }).order).toEqual(['work', 'famwho']);
   });
   it('where the money comes in is a saved answer only on the path', () => {
      expect(evidenceOnly('lands', ON)).toBe(false);
      expect(evidenceOnly('lands', { rules: { evidence: true } })).toBe(true);
   });
   it('the AI chat stays for them, and there is no "Your pay" hold', () => {
      const a = { ...walk(ON, { ...MORE, work: 'sell' }).a };
      expect(payrollSkipsInterview(a, ON)).toBe(false);
   });
   it('their words', () => {
      const sell: IntakeAnswers = { ...MORE, work: 'sell' };
      const fam: IntakeAnswers = { ...MORE, work: 'family' };
      expect(cardTitle('lands', sell, 'en', ON)).toBe('Where does the **money come in**?');
      expect(cardTitle('lands', fam, 'en', ON)).toBe('Where does it **arrive**?');
      expect(cardTitle('lands', sell, 'en', { rules: { evidence: true } })).toBe('Where does your **pay land**?');
      expect(cardTitle('gcash', { ...sell, lands: 'bank' }, 'en', ON)).toBe('Show your last 30 days in your bank');
      expect(cardSub('gcash', 'en', sell, ON)).toBe('We look for money coming in from customers.');
      expect(cardSub('gcash', 'en', fam, ON)).toBe('We look for the money from Rosa.');
   });
   const famReads = (status: PayrollCheck['status'], name = 'Rosa'): IntakeReads => ({
      ...ON,
      proof: payslip(),
      gcash: history({ status, rows: [], from_self: false, route: familyRouteKey(name, 'gcash') })
   });
   it('family money: no money from that name in the history is a flag, never a hold', () => {
      const a = walk(famReads('not_found'), { ...MORE, work: 'family' }).a;
      for (const ev of [evaluateIntake, srvEval.evaluateIntake]) {
         const r = ev(a, famReads('not_found'));
         expect(r.flags).toContain('No money from Rosa seen in the history');
         expect(r.holds).not.toContain('paymatch');
         expect(r.moneyIn).toMatchObject({ group: 'family', lands: 'gcash', name: 'Rosa' });
         expect(ev(a, famReads('matched')).flags).not.toContain('No money from Rosa seen in the history');
         // A check of another name is stale: nothing said.
         expect(ev(a, famReads('not_found', 'Lorna')).flags).not.toContain('No money from Rosa seen in the history');
      }
   });
   it('sellers: money to family and betting come off "left over" too', () => {
      const r0 = reads(null, { betting: { total_php: 700, count: 3 } });
      const a = walk(r0, { ...MORE, work: 'sell', g1: 'mid', g2: 'no' }).a;
      const r = evaluateIntake(a, r0);
      expect(r.leftOverSum).toMatchObject({ famPhp: 3_000, betPhp: Math.max(700, G1_MONTH_PHP.mid) });
      expect(r.moneyIn).toMatchObject({ group: 'sell', lands: 'gcash', name: null, check: null });
      expect(r.payroll).toBeUndefined();
   });
   it('the mirrors walk the same cards', () => {
      for (const work of ['sell', 'family'] as const) {
         const a = walk(ON, { ...MORE, work }).a;
         expect(srvCards.visibleCards(a, ON).map((c) => c.id)).toEqual(visibleCards(a, ON).map((c) => c.id));
      }
   });
   it('the team’s answer list names where the money comes in and who sends it', () => {
      const a = walk(ON, { ...MORE, work: 'family' }).a;
      const by = Object.fromEntries(answerLines(a, ON, null).map((l) => [l.card, l]));
      expect(by.famname.value).toBe('Rosa');
      expect(by.lands).toMatchObject({ title: 'Where does it arrive?', value: 'GCash' });
   });
});

// ── Second review of the fix round (R1–R9): every reviewer scenario, phone and server copies alike (made-up people) ──
describe('payroll path review 2: the holes the second review found', () => {
   const FULL: IntakeAnswers = { ...POOL, famsend: { has: 'no', amount: null }, debts: { has: 'no', who: [], monthly: null, late: null } };
   const both = (a: IntakeAnswers, r: IntakeReads) => [evaluateIntake(a, r), srvEval.evaluateIntake(a, r)];
   const noEmployer = payslip({ employer: undefined });
   const valid = (id: string, v: unknown) => cardById(id)!.valid(v, POOL, reads());

   it('R1: company "Northwind Contact Co." but the pay card names a friend: the friend’s transfers matched → paycheck, chat not skipped', () => {
      const friend: PayRoute = { ...ROUTE, from: 'Maria Ramos' };
      const a: IntakeAnswers = { ...FULL, payroute: friend };
      const rows = [1, 2, 3].map((n) => ({ date: `2026-12-1${n}`, amount: 9_000, sender: 'MARIA RAMOS' }));
      const r: IntakeReads = { ...ON, proof: noEmployer, gcash: history(check('matched', { sender_ok: true, rows }, friend)) };
      for (const res of both(a, r)) {
         expect(res.outcome).toBe('held');
         expect(res.holds).toContain('paycheck');
         expect(res.payroll?.why).toBe('from_other');
         expect(res.flags).toContain('Pay check: the pay card names someone other than the company on the job card');
      }
      expect(payrollSkipsInterview(a, r)).toBe(false);
      expect(srvCards.payrollSkipsInterview(a, r)).toBe(false);
      // Case and spaces are not a difference (the phone copies the company word for word).
      expect(payCheckState({ ...FULL, payroute: { ...ROUTE, from: '  northwind   CONTACT co. ' } }, reads(check('matched', {}, { ...ROUTE, from: '  northwind   CONTACT co. ' })))).toEqual({
         hold: null,
         why: 'matched'
      });
   });

   it('R2: matched on the day and the amount, no sender printed → paycheck "pay seen on the day, but the history does not say who sent it"', () => {
      const r = reads(check('matched', { sender_ok: null, rows: [{ date: '2026-12-15', amount: 9_000, sender: null }] }));
      for (const res of both(FULL, r)) {
         expect(res.outcome).toBe('held');
         expect(res.holds).toContain('paycheck');
         expect(res.payroll?.why).toBe('no_sender');
         expect(res.flags).toContain('Pay check: pay seen on the day, but the history does not say who sent it');
      }
      expect(payrollSkipsInterview(FULL, r)).toBe(false);
      // Named and the company: no pay hold (the only way to the automatic ✅).
      for (const res of both(FULL, reads(check('matched')))) expect(res.holds).not.toContain('paycheck');
   });

   it('R3: a job on the path and the pay card never answered → paycheck "no pay answer", so a strong score cannot take the ✅', () => {
      const a: IntakeAnswers = { ...FULL };
      delete a.payroute;
      delete a.paymatch;
      for (const res of both(a, { ...ON, proof: payslip() })) {
         expect(res.holds).toContain('paycheck');
         expect(res.payroll?.why).toBe('no_answer');
         expect(onlyProofHolds(res.holds)).toBe(false);
      }
      expect(payCheckState({ work: 'job' }, ON)).toEqual({ hold: 'paycheck', why: 'no_answer' });
      // Off the path, or not a job: nothing (as before).
      expect(payCheckState({ work: 'job' }, { rules: { full_list: true } })).toBeNull();
      expect(payCheckState({ work: 'sell' }, ON)).toBeNull();
   });

   it.each([
      ['Concentrix Philippine Services', 'Teleperformance Philippine Inc'],
      ['Accenture Business Services', 'Alorica Business Solutions'],
      ['TaskUs Manila', 'Manila Water Company'],
      ['Maria Santos', 'Santos Trading'],
      ['Juan Dela Cruz', 'Dela Cruz Enterprises'],
      ['Cebu Pacific', 'Cebu Contact Hub'],
      ['Call Center ABC', 'XYZ Call Center Corp'],
      ['Limited', 'Bpo Limited'],
      // Review P14: a very common first word alone, or only generic words, never make two names the same.
      ['First Pacific', 'First Gen'],
      ['First Pacific Inc', 'First Gen Corporation'],
      ['Customer Care Inc', 'Customer Care Asia'],
      ['Golden Contact', 'Golden Arches Development'],
      // Short names joined by "&" are names of their own (review B1, also on this path): never one another.
      ['J&T', 'P&G'],
      ['S&R', 'H&M'],
      ['A&W', 'AT&T'],
      // Review P5 (stricter): one side adds a word that is not a descriptive one ("Air", "Retail"): two companies, a
      // person looks at the payslip (the paycheck hold only; the borrower goes on).
      ['Cebu Pacific', 'Cebu Pacific Air Inc'],
      ['SM', 'SM Retail Inc'],
      ['HP', 'HP Lending'],
      ['S&R', 'S-R Trading'],
      ['P&G', 'P-G Foods'],
      ['A&W', 'A-W Trading Inc'],
      ['E&E Corp', 'E-E Construction'],
      ['7-Eleven', 'Eleven Trading']
   ])('R4: "%s" is not "%s" (either way round, phone and server)', (x, y) => {
      for (const same of [sameCompany, srvEval.sameCompany]) {
         expect(same(x, y)).toBe(false);
         expect(same(y, x)).toBe(false);
      }
   });
   it.each([
      ['Northwind Contact Co.', 'NORTHWIND CONTACT CO INC'],
      ['Northwind Contact Co.', 'Northwind Contact Philippines Corp'],
      ['Northwind Contact Co.', 'Northwind Contact Center, Inc.'],
      ['Northwind Contact Co.', 'NORTHWIND PHILS. CORPORATION'],
      // Review P14: the same whole name stays the same.
      ['First Gen', 'FIRST GEN CORPORATION'],
      ['Customer Care Inc', 'CUSTOMER CARE INCORPORATED'],
      ['First Pacific', 'First Pacific Company Ltd'],
      // Review B1 names on this path: "J&T", "P&G", "AT&T" are compared, never refused or read as nothing.
      ['J&T', 'J&T EXPRESS INC'],
      ['J&T Express', 'J & T EXPRESS PHILS INC'],
      ['P&G', 'P&G PHILIPPINES INC'],
      ['AT&T', 'AT&T Inc']
   ])('R4: "%s" is "%s"', (x, y) => {
      for (const same of [sameCompany, srvEval.sameCompany]) {
         expect(same(x, y)).toBe(true);
         expect(same(y, x)).toBe(true);
      }
   });
   it('B1 on this path: short names joined by "&" can be compared (companyReadable), phone and server', () => {
      for (const n of ['J&T', 'J & T Express Inc', 'P&G', 'S&R', 'H&M', 'A&W', 'E&E Corp', 'AT&T', '3M', 'Zé', '株式会社']) {
         expect(companyReadable(n)).toBe(true);
         expect(srvPayroll.companyReadable(n)).toBe(true);
      }
      for (const n of ['A', 'Inc', 'Corp']) expect(companyReadable(n)).toBe(false);
   });

   it('R5: typed a call center job, then answered as a seller → paycheck "typed a job, then answered as a seller" (server only)', () => {
      const MORE: IntakeAnswers = { sales: 30_000, band: 'b14', lands: 'gcash', people: 'two' as never };
      const sell = walk(ON, { ...MORE, work: 'sell' }).a;
      for (const typed of ['bpo', 'va'] as const) {
         const res = srvEval.evaluateIntake(sell, { ...ON, job_typed: typed });
         expect(res.holds).toContain('paycheck');
         expect(res.flags).toContain('Pay check: typed a job, then answered as a seller');
         expect(res.outcome).not.toBe('rejected');
      }
      // A typed job that is not such a job, an unstamped row, or the phone (no job_typed): nothing new.
      for (const r of [{ ...ON, job_typed: 'other' as const }, ON, { rules: { full_list: true }, job_typed: 'bpo' as const }]) {
         expect(srvEval.evaluateIntake(sell, r).flags).not.toContain('Pay check: typed a job, then answered as a seller');
      }
   });

   it('R6: names refuse real links, phone and server copies; "Northwind Contact Co." is still a name', () => {
      for (const bad of ['t.me/xyz', 'bit.ly/abc', 'www.x.com', 'shop.ph/abc', 'https://acme.com']) {
         expect(valid('jobkind', { v: 'bpo', company: bad })).toBe(false);
         expect(valid('payroute', { ...ROUTE, from: bad })).toBe(false);
         expect(srvCards.cardById('jobkind')!.valid({ v: 'bpo', company: bad }, {}, ON)).toBe(false);
      }
      for (const ok of ['Northwind Contact Co.', 'Northwind Co', 'J. Santos Trading Co. Inc.']) expect(valid('jobkind', { v: 'bpo', company: ok })).toBe(true);
   });

   it('review P9: ONE rule with the database: the shared list (OnlineJobs.ph, Booking.com, J.CO Donuts are names), the same spaces, the same pattern', () => {
      const cases = JSON.parse(readFileSync('supabase/tests/fixtures/name_link_cases.json', 'utf8')) as { refuse: string[]; accept: string[]; spaces: Array<[string, string]> };
      for (const t of cases.refuse) {
         expect(hasLinkText(t), t).toBe(true);
         expect(srvPayroll.hasLinkText(t), t).toBe(true);
      }
      for (const t of cases.accept) {
         expect(hasLinkText(t), t).toBe(false);
         expect(valid('jobkind', { v: 'va', company: t }), t).toBe(true);
         expect(srvCards.cardById('jobkind')!.valid({ v: 'va', company: t }, {}, ON), t).toBe(true);
      }
      for (const [t, want] of cases.spaces) expect(nameText(t)).toBe(want);
      // One letter between no-break spaces: refused on both sides (the database counts the same way).
      expect(valid('jobkind', { v: 'va', company: '\u00a0a\u00a0' })).toBe(false);
      expect(valid('famname', '\u00a0a\u00a0')).toBe(false);
      // The pay card's sender equals the company across a no-break space, a tab and case.
      expect(payCheckState({ ...POOL, jobkind: { v: 'va', company: 'OnlineJobs.ph' }, payroute: { ...ROUTE, from: '\u00a0onlinejobs.PH\t' } }, reads())?.why).not.toBe('from_other');
      // The database's function carries the phone's pattern character for character.
      const sql = readFileSync('supabase/migrations/20261220180000_signup_payroll_path.sql', 'utf8');
      expect(sql).toContain(`!~ '${LINK_PATTERN}'`);
   });

   it('R9: the band the phone saves is the band the end uses (scaled by the payslip)', () => {
      // ₱9,000 twice = ₱18,000 take-home; the payslip counts ₱22,000 over ₱18,000 take-home.
      const r = reads();
      expect(payrollDerived(ROUTE)?.band).toBe('b14');
      expect(payrollDerived(ROUTE, payslipGrossRatio(FULL, r))?.band).toBe(payrollAnswers(FULL, r).band);
      expect(payrollAnswers(FULL, r).band).toBe('b20');
   });
});

describe('payroll path: unnamed pay counts when it is the payslip’s pay and the AI reads it as wages (owner decision, R2 replaced)', () => {
   const FULL: IntakeAnswers = { ...POOL, famsend: { has: 'no', amount: null }, debts: { has: 'no', who: [], monthly: null, late: null } };
   const both = (a: IntakeAnswers, r: IntakeReads) => [evaluateIntake(a, r), srvEval.evaluateIntake(a, r)];
   const SLIP: PayslipFacts = { net: 9_000, gross: 11_000, deductions: 2_000, start: '2026-12-01', end: '2026-12-15', pay_date: '2026-12-15' };
   const COVER = { from: '2026-11-20', to: '2026-12-19' };
   const unnamed = (ai: UnnamedPay['ai'] | null, over: Partial<UnnamedPay> = {}, line = { date: '2026-12-15', amount: 9_000 }): PayrollCheck =>
      check('matched', {
         sender_ok: null,
         rows: [{ ...line, sender: null }],
         unnamed: { ...line, state: 'payslip_ok', net: 9_000, pay_date: '2026-12-15', period: { start: '2026-12-01', end: '2026-12-15' }, cover: COVER, ...(ai ? { ai } : {}), ...over },
         ...(ai?.verdict === 'salary' ? { by: 'payslip' as const } : {})
      });
   // The payslip passed its paper checks (review P3); a saved AI answer is for these very facts (its key, review P5).
   const rs = (c: PayrollCheck, slip: Partial<PayslipFacts> = {}, px: Partial<IntakeRead> = {}): IntakeReads => {
      const r: IntakeReads = { ...ON, proof: payslip({ slip: { ...SLIP, ...slip }, slip_check: { ok: true, why: [] }, ...px }), gcash: history(c) };
      const u = c.unnamed;
      if (!u?.ai || u.ai.key) return r;
      return { ...r, gcash: history({ ...c, unnamed: { ...u, ai: { ...u.ai, key: payAiKey(c, FULL, r, { date: u.date, amount: u.amount }) } } }) };
   };
   const views = (a: IntakeAnswers, r: IntakeReads) => [payMatchView(a, r), srvCards.payMatchView(a, r)];

   it('net equal, on the pay date, the company is the employer, AI "salary" → result, no holds; found; the chat is NOT skipped', () => {
      const r = rs(unnamed({ verdict: 'salary', why: 'Reads like wages landing.' }));
      for (const res of both(FULL, r)) {
         expect(res.outcome).toBe('result');
         expect(res.holds).toEqual([]);
         expect(res.payroll?.why).toBe('by_payslip');
         expect(res.flags.filter((f) => f.startsWith('Pay check:'))).toEqual([]);
      }
      expect(views(FULL, r)).toEqual(['found', 'found']);
      expect(payrollSkipsInterview(FULL, r)).toBe(false);
      expect(srvCards.payrollSkipsInterview(FULL, r)).toBe(false);
   });

   it('AI "not_salary" → held paymatch; the borrower card is the neutral one', () => {
      const r = rs(unnamed({ verdict: 'not_salary', why: 'Reads like a loan payout.' }));
      for (const res of both(FULL, r)) {
         expect(res.outcome).toBe('held');
         expect(res.holds).toContain('paymatch');
         expect(res.payroll?.why).toBe('ai_no');
      }
      expect(views(FULL, r)).toEqual(['neutral', 'neutral']);
   });

   it('AI "unsure", too slow, down → held paycheck "Pay check: not checked by the AI yet"; neutral card', () => {
      for (const ai of [{ verdict: 'unsure', why: null }, { verdict: 'wait', why: null }, { verdict: 'failed', why: null }] as const) {
         const r = rs(unnamed(ai));
         for (const res of both(FULL, r)) {
            expect(res.holds).toContain('paycheck');
            expect(res.holds).not.toContain('paymatch');
            expect(res.flags).toContain('Pay check: not checked by the AI yet');
         }
         expect(views(FULL, r)).toEqual(['neutral', 'neutral']);
      }
   });

   it('the AI answer arriving late as "salary" re-decides the row to no hold', () => {
      const before = rs(unnamed({ verdict: 'wait', why: null }));
      expect(evaluateIntake(FULL, before).holds).toContain('paycheck');
      const after = rs(unnamed({ verdict: 'salary', why: 'Payroll transfer on payday.' }));
      expect(evaluateIntake(FULL, after).holds).toEqual([]);
   });

   it('₱101 off a ₱9,000 net → not counted (₱100 or 1%); ₱100 off counts', () => {
      const line = (amount: number) => ({ date: '2026-12-15', amount });
      expect(unnamedPayState(line(9_101), FULL, rs(unnamed(null)), COVER)).toBe('amount_off');
      expect(unnamedPayState(line(9_100), FULL, rs(unnamed(null)), COVER)).toBe('payslip_ok');
      // 1% of a ₱20,000 net is ₱200.
      expect(unnamedPayState(line(19_801), FULL, rs(unnamed(null), { net: 20_000 }), COVER)).toBe('payslip_ok');
      // A saved "salary" does not survive the evaluation's own check.
      const r = rs(unnamed({ verdict: 'salary', why: 'x' }, {}, line(9_101)));
      for (const res of both(FULL, r)) {
         expect(res.holds).toContain('paymatch');
         expect(res.payroll?.why).toBe('unnamed_off');
      }
   });

   it('the day: 3 days before the pay date to 5 after; no pay date printed → the period end to 7 days after', () => {
      expect(payslipWindow({ pay_date: '2026-12-15', end: '2026-12-15' })).toEqual({ from: '2026-12-12', to: '2026-12-20' });
      expect(payslipWindow({ pay_date: null, end: '2026-12-15' })).toEqual({ from: '2026-12-15', to: '2026-12-22' });
      const r = rs(unnamed(null));
      expect(unnamedPayState({ date: '2026-12-11', amount: 9_000 }, FULL, r, COVER)).toBe('day_off');
      expect(unnamedPayState({ date: '2026-12-20', amount: 9_000 }, FULL, r, COVER)).toBe('payslip_ok');
   });

   it('a payslip for another pay period than the history shows → the one ask, then never again', () => {
      const other = { net: 9_000, start: '2026-11-16', end: '2026-11-30', pay_date: '2026-11-30' };
      const cover = { from: '2026-12-05', to: '2026-12-19' };
      expect(unnamedPayState({ date: '2026-12-15', amount: 9_000 }, FULL, rs(unnamed(null), other), cover)).toBe('other_period');
      const first = rs(unnamed(null, { state: 'other_period', cover }), other);
      expect(views(FULL, first)).toEqual(['ask_period', 'ask_period']);
      for (const res of both(FULL, first)) expect(res.holds).toContain('paymatch');
      const again = rs(unnamed(null, { state: 'other_period', cover, asked: true }), other);
      expect(views(FULL, again)).toEqual(['neutral', 'neutral']);
   });

   it('the company they typed is not the payslip’s employer → held whatever the AI says', () => {
      const r = rs(unnamed({ verdict: 'salary', why: 'x' }), {}, { employer: 'HARBOR LOGISTICS INC' });
      for (const res of both(FULL, r)) {
         expect(res.outcome).toBe('held');
         expect(res.payroll?.why).toBe('unnamed_off');
      }
   });

   it('switch payroll_ai_check off → held paycheck (no AI was asked: verdict "off")', () => {
      const r = rs(unnamed({ verdict: 'off', why: null }));
      for (const res of both(FULL, r)) {
         expect(res.holds).toContain('paycheck');
         expect(res.payroll?.why).toBe('no_sender');
      }
      expect(views(FULL, r)).toEqual(['neutral', 'neutral']);
   });

   it('review P3 / P5 / P10: payslip not checked or failed → paycheck; an answer for other facts → waits; a line failing the rules is paymatch with the switch off', () => {
      const ok = unnamed({ verdict: 'salary', why: 'x' });
      const unchecked = rs(ok, {}, { slip_check: undefined });
      const flagged = rs(ok, {}, { slip_check: { ok: false, why: ['edited'] } });
      for (const [r, why] of [[unchecked, 'slip_unchecked'], [flagged, 'slip_flagged']] as const) {
         for (const res of both(FULL, r)) {
            expect(res.holds).toEqual(['paycheck']);
            expect(res.payroll?.why).toBe(why);
         }
      }
      const stale = rs(unnamed({ verdict: 'salary', why: 'x', key: 'facts-of-another-history' }));
      for (const res of both(FULL, stale)) expect(res.payroll?.why).toBe('ai_wait');
      const off = rs(unnamed({ verdict: 'off', why: null }, {}, { date: '2026-12-15', amount: 9_101 }));
      for (const res of both(FULL, off)) expect([res.holds, res.payroll?.why]).toEqual([['paymatch'], 'unnamed_off']);
   });

   it('the phone got no answer in time (a "timeout" read, no check yet) → the neutral card, never stuck', () => {
      const r: IntakeReads = { ...ON, proof: payslip(), gcash: { ...history(null), status: 'timeout', readable: false } };
      expect(views(FULL, r)).toEqual(['neutral', 'neutral']);
      expect(paymatchShown(FULL, r)).toBe(true);
   });

   it('named pay and nothing on the day are as built', () => {
      expect(views(FULL, reads(check('matched')))).toEqual(['found', 'found']);
      expect(views(FULL, reads(check('not_found')))).toEqual(['not_seen', 'not_seen']);
      expect(views(FULL, reads(check('mismatch')))).toEqual(['not_seen', 'not_seen']);
   });
});
