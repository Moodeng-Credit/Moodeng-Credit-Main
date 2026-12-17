// Switch signup_full_list ON (rules.full_list stamped at the start of the pre-screening): the longer list of cards,
// what each new answer must look like, the end (left over off a payslip's net pay, the costs hold in every band, the
// bill only for bills or school), the interview's evidence, the meter, and the phone and server copies agreeing.
// Made-up answers only.
import { describe, expect, it } from 'vitest';

import { answerValue } from '@/app/admin/incomeCheck/incomeCheckModel';
import {
   cardById,
   evidenceOnly,
   firstOpenCard,
   fullList,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   isCardId,
   SAVED_CARD_IDS,
   visibleCards
} from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { withEvidenceRule, withoutEvidence } from '@/lib/intake/evidence';
import { evidenceOf, limitsOf, nextQuestion, seedState } from '@/lib/intake/interview';
import { decide } from '@/lib/intake/interviewDecide';
import { flowCards } from '@/lib/intake/ui';
import { varietyPicture } from '@/lib/intake/variety';
import { FULL_LIST_METER_STEPS, meterFill, NO_FACTS } from '@/lib/statement/meter';
import { STATES } from '@/test/signupFullListStates';

import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';
import * as srvInterview from '../../supabase/functions/_shared/intakeInterview';

const FULL = { full_list: true } as const;
const file = (name: string) => ({ files: [{ path: `${'a'.repeat(32)}/${name}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const read = (monthly: number, extra: Partial<IntakeRead> = {}): IntakeRead => ({
   path: `${'a'.repeat(32)}/intake-proof-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: monthly,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...extra
});
const on = (reads: IntakeReads = {}): IntakeReads => ({ ...reads, rules: { ...(reads.rules ?? {}), ...FULL } });
const ids = (a: IntakeAnswers, r: IntakeReads) => visibleCards(a, r).map((c) => c.id);

/** Answers for every card a walk may meet; walk() answers whatever opens next, in order. */
const POOL: IntakeAnswers = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6, hours: 8 },
   jobstart: 'gt12',
   band: 'b14',
   side: { has: 'no', from: [], amount: null },
   proof: file('intake-proof-1.jpg'),
   mismatch: { v: 'proof_right' },
   rent: { mode: 'pay', amount: 5_000 },
   bills: { none: false, amount: 4_000 },
   billsby: { who: 'family' },
   late: { v: 'no', amount: null },
   debts: { has: 'yes', who: ['family'], monthly: 3_000, late: 'no' },
   apphist: { used: 'yes', why: 'interest', gscore: 640 },
   gcash: file('intake-gcash-1.jpg'),
   g1: 'low',
   g2: 'no',
   people: 'few',
   purpose: { v: 'food' },
   bill: file('intake-bill-1.jpg'),
   payback: 'payday',
   backup: 'wait'
};
const walk = (reads: IntakeReads, over: IntakeAnswers = {}): { a: IntakeAnswers; order: string[] } => {
   const pool = { ...POOL, ...over } as Record<string, unknown>;
   const a: Record<string, unknown> = {};
   const order: string[] = [];
   for (let i = 0; i < 40; i++) {
      const open = firstOpenCard(a as IntakeAnswers, reads);
      if (!open) break;
      if (pool[open.id] === undefined) throw new Error(`no answer for ${open.id}`);
      if (order.includes(open.id)) throw new Error(`${open.id} is still open after its answer`);
      a[open.id] = pool[open.id];
      order.push(open.id);
   }
   return { a: a as IntakeAnswers, order };
};

describe('signup_full_list on: the cards', () => {
   it('is read from rules.full_list only (missing or anything but true = off)', () => {
      expect(fullList(on())).toBe(true);
      for (const r of [{}, { rules: {} }, { rules: { full_list: 'true' } }, { rules: { history30: true } }, null, undefined])
         expect(fullList(r as IntakeReads)).toBe(false);
   });

   it('a job, top band: hours, how long, side, rent, bills, backup and lending apps are all asked; no bill for food', () => {
      const r = on({ proof: read(30_000) });
      const { order } = walk(r, { band: 'b25' });
      expect(order).toEqual([
         'work',
         'payday',
         'worktime',
         'jobstart',
         'band',
         'side',
         'proof',
         'rent',
         'bills',
         'debts',
         'apphist',
         'purpose',
         'payback',
         'backup'
      ]);
      // The same person without the rule: none of those.
      const off = walk({ proof: read(30_000) }, { band: 'b25' }).order;
      for (const id of ['jobstart', 'side', 'rent', 'bills', 'apphist']) expect(off).not.toContain(id);
   });

   it('the bill photo comes right after the loan’s reason, only for bills or school', () => {
      const r = on({ proof: read(30_000) });
      for (const v of ['bills', 'school'] as const) {
         const { order } = walk(r, { band: 'b25', purpose: { v } });
         expect(order.indexOf('bill')).toBe(order.indexOf('purpose') + 1);
      }
      for (const purpose of [{ v: 'food' }, { v: 'health', forWho: 'me' }, { v: 'loan' }] as IntakeAnswers['purpose'][])
         expect(walk(r, { band: 'b25', purpose }).order).not.toContain('bill');
      // The lowest band too: no bill for food with the rule (today it is always asked there).
      const low = on({ proof: read(8_000) });
      expect(walk(low, { band: 'u10' }).order).not.toContain('bill');
      expect(walk({ proof: read(8_000) }, { band: 'u10' }).order).toContain('bill');
   });

   it('who pays the bills only when there are none; family money gets rent and bills; sell gets how long', () => {
      const r = on({ proof: read(30_000) });
      expect(walk(r, { band: 'b25', bills: { none: true, amount: null } }).order).toContain('billsby');
      expect(walk(r, { band: 'b25' }).order).not.toContain('billsby');
      const fam = walk(r, { work: 'family', famwho: 'children', famoften: 'month', famwhen: 'start', band: 'b20' }).order;
      for (const id of ['rent', 'bills', 'backup', 'apphist']) expect(fam).toContain(id);
      expect(fam).not.toContain('jobstart');
      expect(walk(r, { work: 'sell', sales: 30_000, band: 'b20' }).order).toContain('jobstart');
   });

   it('someone who owes a lending app gets the app card with the GScore, never the lending-apps-before card', () => {
      const r = on({ proof: read(30_000) });
      const { a, order } = walk(r, {
         band: 'b25',
         debts: { has: 'yes', who: ['app'], monthly: 1_000, late: 'no' },
         appdebt: { total: 3_000, why: 'limit', gscore: null }
      });
      expect(order).toContain('appdebt');
      expect(order).not.toContain('apphist');
      const appdebt = cardById('appdebt')!;
      expect(appdebt.valid({ total: 3_000, why: 'limit' }, a, r)).toBe(false);
      expect(appdebt.valid({ total: 3_000, why: 'limit', gscore: 1001 }, a, r)).toBe(false);
      expect(appdebt.valid({ total: 3_000, why: 'limit', gscore: 12.5 }, a, r)).toBe(false);
      expect(appdebt.valid({ total: 3_000, why: 'limit', gscore: 0 }, a, r)).toBe(true);
      expect(appdebt.valid({ total: 3_000, why: 'limit', gscore: null }, a, r)).toBe(true);
      // Without the rule the GScore is not asked (and an old answer without one stays complete).
      expect(appdebt.valid({ total: 3_000, why: 'limit' }, a, {})).toBe(true);
   });

   it('the new answers: exact shapes only', () => {
      const r = on();
      const a = POOL;
      const worktime = cardById('worktime')!;
      expect(worktime.valid({ type: 'full', days: 6, hours: 8 }, a, r)).toBe(true);
      expect(worktime.valid({ type: 'full', days: 6, hours: 24 }, a, r)).toBe(true);
      for (const hours of [0, 25, 7.5, null, '8', undefined]) expect(worktime.valid({ type: 'full', days: 6, hours }, a, r)).toBe(false);
      expect(worktime.valid({ type: 'full', days: 6 }, a, {})).toBe(true);
      const apphist = cardById('apphist')!;
      expect(apphist.valid({ used: 'no', why: null, gscore: null }, a, r)).toBe(true);
      expect(apphist.valid({ used: 'no', why: 'limit', gscore: null }, a, r)).toBe(false);
      expect(apphist.valid({ used: 'no' }, a, r)).toBe(false);
      for (const why of ['limit', 'interest', 'no', 'late', 'options', 'rather'])
         expect(apphist.valid({ used: 'yes', why, gscore: 500 }, a, r)).toBe(true);
      expect(apphist.valid({ used: 'yes', why: 'limit', gscore: null }, a, r)).toBe(true);
      expect(apphist.valid({ used: 'yes', why: 'limit' }, a, r)).toBe(false);
      expect(apphist.valid({ used: 'yes', why: 'bogus', gscore: 500 }, a, r)).toBe(false);
      expect(apphist.valid({ used: 'yes', why: 'limit', gscore: 500, extra: 1 }, a, r)).toBe(false);
      const jobstart = cardById('jobstart')!;
      for (const v of ['lt4', '4to12', 'gt12']) expect(jobstart.valid(v, a, r)).toBe(true);
      expect(jobstart.valid('soon', a, r)).toBe(false);
   });

   it('how long in this job is a saved answer with the rule (kept by withoutEvidence, counted as open), evidence only without', () => {
      expect(isCardId('jobstart')).toBe(false);
      expect(SAVED_CARD_IDS).toContain('jobstart');
      expect(evidenceOnly('jobstart', on())).toBe(false);
      expect(evidenceOnly('jobstart', {})).toBe(true);
      expect(evidenceOnly('gscore', on())).toBe(true);
      const r = on({ proof: read(30_000) });
      const { a } = walk(r, { band: 'b25' });
      expect(withoutEvidence(a, r).answers.jobstart).toBe('gt12');
      expect(withoutEvidence(a, {}).answers.jobstart).toBeUndefined();
      const { jobstart: _j, ...missing } = a;
      expect(evaluateIntake(missing, r).holds).toContain('incomplete');
      expect(evaluateIntake(a, r).holds).not.toContain('incomplete');
   });
});

describe('signup_full_list on: the end', () => {
   it('left over comes off the payslip’s NET pay (the tier stays on the counted pay), and ≤0 holds in every band', () => {
      // Counted pay ₱30,000 (the tier), net pay ₱12,000; rent 5,000 + bills 4,000 + debts 3,000 = 12,000 → nothing left.
      const r = on({ proof: read(30_000, { net_monthly_php: 12_000 }) });
      const { a } = walk(r, { band: 'b25' });
      const res = evaluateIntake(a, r);
      expect(res.leftOverPhp).toBe(0);
      expect(res.leftOverSum).toEqual({ payPhp: 12_000, net: true, rentPhp: 5_000, billsPhp: 4_000, debtsPhp: 3_000 });
      expect(res.holds).toContain('costs');
      expect(res.shownPhp).toBe(30_000);
      expect(res.tier).toBe('b25');
      // More net pay: something left, no costs hold.
      const r2 = on({ proof: read(30_000, { net_monthly_php: 20_000 }) });
      const res2 = evaluateIntake(walk(r2, { band: 'b25' }).a, r2);
      expect(res2.leftOverPhp).toBe(8_000);
      expect(res2.holds).not.toContain('costs');
   });

   it('no net pay on the read (older reads, statements): the income figure, as before', () => {
      const r = on({ proof: read(30_000) });
      const res = evaluateIntake(walk(r, { band: 'b25' }).a, r);
      expect(res.leftOverPhp).toBe(30_000 - 12_000);
      expect(res.leftOverSum).toMatchObject({ payPhp: 30_000, net: false });
      const st = on({ proof: read(30_000, { doc_type: 'bank_statement', net_monthly_php: 1_000 }) });
      expect(evaluateIntake(walk(st, { band: 'b25' }).a, st).leftOverSum).toMatchObject({ net: false, payPhp: 30_000 });
   });

   it('only half the month’s payslips: left over is not worked out, so nobody is held for "nothing left" on half a pay', () => {
      for (const half of [{ pay_halves: { got: ['Nov 1-15'], full: false, need: 'Nov 16-30' } }, { period_days: 15 }]) {
         const r = on({ proof: read(30_000, { net_monthly_php: 11_000, ...half }) });
         const { a } = walk(r, { band: 'b25' });
         const res = evaluateIntake(a, r);
         expect(res.leftOverPhp).toBeNull();
         expect(res.leftOverSum).toBeUndefined();
         expect(res.holds).not.toContain('costs');
         expect(evidenceOf(a, r).leftOverPhp).toBeNull();
      }
      // Both halves in: worked out again.
      const full = on({ proof: read(30_000, { net_monthly_php: 22_000, pay_halves: { got: ['Nov 1-15', 'Nov 16-30'], full: true } }) });
      expect(evaluateIntake(walk(full, { band: 'b25' }).a, full).leftOverPhp).toBe(10_000);
   });

   it('without the rule there is no leftOverSum and the high bands never get the costs hold', () => {
      const r = { proof: read(30_000, { net_monthly_php: 1_000 }) };
      const res = evaluateIntake(
         { ...walk(r, { band: 'b25' }).a, rent: { mode: 'pay', amount: 50_000 }, bills: { none: false, amount: 1 } },
         r
      );
      expect(res.leftOverSum).toBeUndefined();
      expect(res.holds).not.toContain('costs');
   });

   it('tier 1: "No bill was read" only counts when the bill was asked', () => {
      const r = on({ proof: read(8_000) });
      const food = evaluateIntake(walk(r, { band: 'u10' }).a, r);
      expect(JSON.stringify(food.tier1 ?? {})).not.toContain('No bill was read');
      const bills = evaluateIntake(walk(r, { band: 'u10', purpose: { v: 'bills' } }).a, r);
      expect(JSON.stringify(bills.tier1 ?? {})).toContain('No bill was read');
   });

   it('the interview: a bill nobody asked for is never asked for, and left over follows the net pay', () => {
      const r = on({ proof: read(8_000, { net_monthly_php: 6_000 }) });
      const { a } = walk(r, {
         band: 'u10',
         rent: { mode: 'pay', amount: 1_000 },
         bills: { none: false, amount: 1_000 },
         debts: { has: 'no', who: [], monthly: null, late: null }
      });
      const ev = evidenceOf(a, r);
      // Not asked = not asked for later either, but never a proof given (no points, not "all proofs").
      expect(ev.hasBill).toBe(false);
      expect(ev.billWaived).toBe(true);
      expect(ev.leftOverPhp).toBe(4_000);
      const s = seedState(a, ev);
      expect(limitsOf(s, ev).bill).toBe(false);
      expect(JSON.stringify(decide(s, ev))).not.toContain('one bill');
      // For a loan for bills the bill is asked as before.
      const rb = on({ proof: read(8_000) });
      const forBills = evidenceOf(
         walk(rb, { band: 'u10', purpose: { v: 'bills' }, debts: { has: 'no', who: [], monthly: null, late: null } }).a,
         rb
      );
      expect(forBills.billWaived).toBeUndefined();
      expect(limitsOf(seedState({}, forBills), forBills).bill).toBe(true);
      const q = nextQuestion(s, ev);
      expect(q.done ? null : q.id).not.toBe('photo:bill');
   });
});

describe('signup_full_list on: the meter', () => {
   it('along a real full-list walk every saved answer moves it up, never down (the 11th answer on too)', () => {
      const r = on({ proof: read(8_000) });
      const { a, order } = walk(r, { band: 'u10', purpose: { v: 'bills' } });
      const seen: IntakeAnswers = {};
      let last = -1;
      const fills: number[] = [];
      for (const id of order) {
         (seen as Record<string, unknown>)[id] = (a as Record<string, unknown>)[id];
         const answered = Object.keys(withoutEvidence(seen, r).answers).length;
         const fill = meterFill({ ...NO_FACTS, proof: true, answered, steps: FULL_LIST_METER_STEPS });
         expect(fill, id).toBeGreaterThan(last);
         last = fill;
         fills.push(fill);
      }
      expect(order.length).toBeGreaterThan(10);
      expect(fills[10]).toBeGreaterThan(fills[9]);
   });
   it('every saved answer still moves it on a long list (10 answers no longer reach the top)', () => {
      const at = (answered: number, steps?: number) => meterFill({ ...NO_FACTS, proof: true, answered, ...(steps ? { steps } : {}) });
      // Without steps: exactly as before.
      expect(at(10)).toBe(at(14));
      // With 20 saved cards: the 11th..20th answer still move it.
      for (let n = 10; n < 20; n++) expect(at(n + 1, 20)).toBeGreaterThanOrEqual(at(n, 20));
      expect(at(20, 20)).toBe(at(10));
      expect(at(11, 20)).toBeGreaterThan(at(10, 20));
   });
});

describe('signup_full_list on: the team view and the pictures', () => {
   it('the answers view words the new answers', () => {
      expect(answerValue('worktime', { type: 'full', days: 6, hours: 8 }, POOL, null)).toContain('6 days a week · 8 hours a day');
      expect(answerValue('worktime', { type: 'full', days: 6, hours: 12 }, POOL, null)).toContain('12 hours or more a day');
      expect(answerValue('worktime', { type: 'full', days: 6 }, POOL, null)).not.toContain('hours');
      expect(answerValue('jobstart', '4to12', POOL, null)).toBe('4 to 12 months');
      expect(answerValue('apphist', { used: 'no', why: null, gscore: null }, POOL, null)).toBe('Never borrowed from a lending app');
      expect(answerValue('apphist', { used: 'yes', why: 'interest', gscore: 640 }, POOL, null)).toBe(
         'Borrowed from a lending app before · why not there now: Interest too high · GScore 640'
      );
      expect(answerValue('apphist', { used: 'yes', why: 'late', gscore: null }, POOL, null)).toContain('GScore: doesn’t know');
      expect(answerValue('appdebt', { total: 3_000, why: 'limit', gscore: 500 }, POOL, null)).toContain('· GScore 500');
      expect(answerValue('appdebt', { total: 3_000, why: 'limit' }, POOL, null)).not.toContain('GScore');
   });

   it('with the evidence pictures on too, no two cards in a row look the same', () => {
      for (const over of [
         { band: 'b25' },
         { band: 'u10', purpose: { v: 'bills' } },
         { work: 'sell', sales: 30_000, band: 'b20' }
      ] as IntakeAnswers[]) {
         const r = withEvidenceRule(on({ proof: read(over.band === 'u10' ? 8_000 : 30_000) }), true, false, false);
         const { a } = walk(on({ proof: read(over.band === 'u10' ? 8_000 : 30_000) }), over);
         const list = flowCards(a, r).map((c) => ({ id: c.id, pic: varietyPicture(c.id) }));
         const same = list.slice(1).filter((x, i) => x.pic.scene === list[i].pic.scene && x.pic.pose === list[i].pic.pose);
         expect(same.map((x) => x.id)).toEqual([]);
      }
   });
});

describe('signup_full_list on: phone and server agree', () => {
   const fullStates = STATES.map((s) => ({ ...s, r: on(s.r) }));
   it.each(fullStates.map((s) => [s.name, s] as const))('%s', (_n, { a, r }) => {
      expect(srvCards.visibleCards(a, r).map((c) => c.id)).toEqual(ids(a, r));
      expect(srvCards.firstOpenCard(a, r)?.id ?? null).toEqual(firstOpenCard(a, r)?.id ?? null);
      expect(JSON.parse(JSON.stringify(srvEval.evaluateIntake(a, r)))).toEqual(JSON.parse(JSON.stringify(evaluateIntake(a, r))));
      const ev = evidenceOf(a, r);
      expect(JSON.parse(JSON.stringify(srvInterview.evidenceOf(a, r)))).toEqual(JSON.parse(JSON.stringify(ev)));
   });
});
