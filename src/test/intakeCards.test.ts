import { describe, expect, it } from 'vitest';

import {
   backupOptions,
   BAND_IDS,
   type BandId,
   bandOfPhp,
   BANDS,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   paybackOptions,
   visibleCards
} from '@/lib/intake/cards';
import { evaluateIntake, GROUP_FOR_TIER, RESULT_LINE, TIER1_AI_BAR } from '@/lib/intake/evaluate';

// Made-up applicants only. Each persona: the answers, the AI reads, the exact cards they see, the end.
const file = (card: string, n = 1) => ({ files: [{ path: `tok/intake-${card}-${n}.jpg`, name: 'x.jpg', mime: 'image/jpeg', size: 1000 }] });
const read = (card: string, monthly: number | null, extra: Partial<IntakeRead> = {}): IntakeRead => ({
   path: `tok/intake-${card}-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: card === 'proof' ? 'payslip' : card === 'bill' ? 'other' : 'gcash_history',
   monthly_php: monthly,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...extra
});
const short = (b: BandId) => b === 'u10' || b === 'b10';

/** A complete applicant who works (job or sells), answering the "nothing odd" way everywhere. */
const worker = (
   work: 'job' | 'sell',
   band: BandId,
   php: number,
   over: Partial<IntakeAnswers> = {},
   tier: BandId = band
): { a: IntakeAnswers; r: IntakeReads } => {
   const a: IntakeAnswers = {
      work,
      ...(work === 'job' ? { payday: 'end' as const, worktime: { type: 'full' as const, days: 5 } } : { sales: Math.round(php * 1.4) }),
      band,
      ...(band === 'u10' || band === 'b10' || band === 'b14' ? { side: { has: 'no' as const, from: [], amount: null } } : {}),
      proof: file('proof'),
      ...(short(tier)
         ? {
              rent: { mode: 'pay' as const, amount: 3000 },
              bills: { none: false, amount: 1000 },
              late: { v: 'no' as const, amount: null },
              bill: file('bill'),
              backup: 'wait' as const
           }
         : {}),
      ...(tier === 'u10' ? { gcash: file('gcash'), people: 'me' as const } : {}),
      debts: { has: 'no', who: [], monthly: null, late: null },
      purpose: { v: 'bills' },
      payback: 'payday',
      ...over
   };
   const r: IntakeReads = {
      proof: read('proof', php, work === 'sell' ? { doc_type: 'seller_payout' } : {}),
      ...(short(tier) ? { bill: read('bill', null, { amount_due: 900, months_late: 0 }) } : {}),
      ...(tier === 'u10' ? { gcash: read('gcash', 6000, { betting: null, senders: [], regular: true }) } : {})
   };
   return { a, r };
};
const family = (over: Partial<IntakeAnswers> = {}, proofOver: Partial<IntakeRead> = {}) => {
   const a: IntakeAnswers = {
      work: 'family',
      famwho: 'children',
      famoften: 'month',
      famwhen: 'd15',
      band: 'b10',
      proof: file('proof'),
      rent: { mode: 'none', amount: null },
      bills: { none: false, amount: 800 },
      late: { v: 'no', amount: null },
      debts: { has: 'no', who: [], monthly: null, late: null },
      bill: file('bill'),
      people: 'few',
      purpose: { v: 'food' },
      payback: 'payday',
      backup: 'wait',
      ...over
   };
   const r: IntakeReads = {
      proof: read('proof', 12_000, {
         doc_type: 'remittance',
         regular: true,
         senders: [{ label: 'Sender A', months: 3 }],
         betting: null,
         ...proofOver
      }),
      bill: read('bill', null, { months_late: 0 })
   };
   return { a, r };
};
const seq = (a: IntakeAnswers, r: IntakeReads = {}) => visibleCards(a, r).map((c) => c.id);

const JOB_TOP = ['work', 'payday', 'worktime', 'band'];
const LONG_TAIL = ['proof', 'rent', 'bills', 'late', 'debts', 'bill'];

describe('the bands and the harsh check for tier 1 (spec 1d, 2026-11-30)', () => {
   it('band edges: 10,000 / 14,000 / 20,000 / 25,000, upper edges inclusive', () => {
      expect([9_999, 10_000, 14_000, 14_001, 20_000, 20_001, 25_000, 25_001].map(bandOfPhp)).toEqual([
         'u10',
         'b10',
         'b10',
         'b14',
         'b14',
         'b20',
         'b20',
         'b25'
      ]);
      expect(BAND_IDS.map((b) => BANDS[b].slug)).toEqual(['under_10k', '10_14k', '14_20k', '20_25k', '25k_plus']);
      expect(BAND_IDS.map((b) => BANDS[b].lo)).toEqual([0, 10_000, 14_000, 20_000, 25_000]);
   });
   it('tier for each band: 1 (no loan), 2, 3, 4, 4; starts null / 10 / 15 / 15 / 15; the caps are team-only (not in this file)', async () => {
      expect(BAND_IDS.map((b) => GROUP_FOR_TIER[b])).toEqual(['g1', 'g2', 'g3', 'g4', 'g4']);
      // The caps (none / 25 / 35 / 60 / 80) and the team's names are in the team-only table, never in the file the phone runs.
      const { LADDER_GROUPS, LADDER_GROUP_IDS } = await import('@/app/admin/ladderTiers');
      expect(LADDER_GROUP_IDS.map((id) => LADDER_GROUPS[id].top)).toEqual([null, 25, 35, 60, 80]);
      expect(Object.keys(await import('@/lib/intake/evaluate'))).not.toEqual(expect.arrayContaining(['GROUP_TOP']));
      expect(Object.keys(await import('@/lib/intake/evaluate'))).not.toEqual(expect.arrayContaining(['TIER_NAME']));
      expect(TIER1_AI_BAR).toBe(85);
   });
   it('tier 1 with a proof missing (the bill upload was skipped): not now, with the reason; never a result', () => {
      const { a, r } = worker('job', 'u10', 8_000, { bill: { files: [], skipped: true } });
      const out = evaluateIntake(a, { proof: r.proof, gcash: r.gcash });
      expect(out).toMatchObject({ outcome: 'held', group: 'g1', start: null });
      expect(out.holds).toContain('tier1_not_now');
      expect(out.tier1).toEqual({ pass: false, reasons: ['No bill was read'] });
   });
   it('tier 1 with no e-wallet history read, and with no income proof read: not now', () => {
      const { a, r } = worker('job', 'u10', 8_000);
      expect(evaluateIntake(a, { proof: r.proof, bill: r.bill }).tier1).toEqual({ pass: false, reasons: ['No e-wallet history was read'] });
      const noProof = evaluateIntake(a, { bill: r.bill, gcash: r.gcash });
      expect(noProof.tier1?.pass).toBe(false);
      expect(noProof.tier1?.reasons).toContain('No income proof was read');
   });
   it('tier 1 with any flag (would borrow from another app) or any hold (a bill over 2 months late): not now', () => {
      const flagged = worker('job', 'u10', 8_000, { backup: 'app' });
      expect(evaluateIntake(flagged.a, flagged.r).tier1).toEqual({ pass: false, reasons: ['Flag: Would borrow from another app'] });
      const late = worker('job', 'u10', 8_000, { late: { v: 'more2', amount: 900 } });
      const out = evaluateIntake(late.a, late.r);
      expect(out.holds).toEqual(['late', 'tier1_not_now']);
      expect(out.tier1?.reasons).toContain('A bill is more than 2 months late');
   });
   it('tiers 2 to 5 have no harsh check and can end as a plain result', () => {
      for (const [band, php] of [
         ['b10', 12_000],
         ['b14', 17_000],
         ['b20', 22_000],
         ['b25', 28_000]
      ] as const) {
         const { a, r } = worker('job', band, php);
         expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'result', tier1: null });
      }
   });
   it('the result line is the same words for every tier and carries no amount', () => {
      const lines = new Set(Object.values(RESULT_LINE).map((l) => `${l.en}|${l.fil}`));
      expect(lines.size).toBe(1);
      expect([...lines][0]).not.toMatch(/\$|\d/);
   });
});

describe('income questions: personas (card sequence + outcome)', () => {
   it('job ₱28k: short route, tier 4 (over ₱25k alone never reaches tier 5)', () => {
      const { a, r } = worker('job', 'b25', 28_000);
      expect(seq(a, r)).toEqual([...JOB_TOP, 'proof', 'debts', 'purpose', 'payback']);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'result', tier: 'b25', group: 'g4', start: 15, mode: 'budget', holds: [], tier1: null });
      expect(out.flags).toContain('Shows more than ₱25,000 — a person can move them to tier 5');
   });
   it('job ₱22k: short route, g4', () => {
      const { a, r } = worker('job', 'b20', 22_000);
      expect(seq(a, r)).toEqual([...JOB_TOP, 'proof', 'debts', 'purpose', 'payback']);
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'result', group: 'g4', start: 15, holds: [], flags: [] });
   });
   it('job ₱17k: side income asked, tier 3', () => {
      const { a, r } = worker('job', 'b14', 17_000);
      expect(seq(a, r)).toEqual([...JOB_TOP, 'side', 'proof', 'debts', 'purpose', 'payback']);
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'result', group: 'g3', start: 15, mode: 'budget' });
   });
   it('job ₱12k: rent, bills, bill photo and backup; tier 2 at $10', () => {
      const { a, r } = worker('job', 'b10', 12_000);
      expect(seq(a, r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'purpose', 'payback', 'backup']);
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'result', group: 'g2', start: 10, mode: 'budget', leftOverPhp: 8_000, tier1: null });
   });
   it('job ₱8k: the full set; tier 1, the harsh check passes: never a result on its own, a person confirms; treated as tier 2 at $10', () => {
      const { a, r } = worker('job', 'u10', 8_000);
      expect(seq(a, r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'gcash', 'people', 'purpose', 'payback', 'backup']);
      expect(evaluateIntake(a, r)).toMatchObject({
         outcome: 'held',
         holds: ['tier1_pass'],
         tier: 'u10',
         group: 'g2',
         start: 10,
         leftOverPhp: 4_000,
         tier1: { pass: true, reasons: [] }
      });
   });
   it('sells ₱13k: no payday questions, payback says "From my sales"', () => {
      const { a, r } = worker('sell', 'b10', 13_000);
      expect(seq(a, r)).toEqual(['work', 'sales', 'band', 'side', ...LONG_TAIL, 'purpose', 'payback', 'backup']);
      expect(paybackOptions(a).map((o) => o.label.en)).toEqual(['From my sales', 'Family will help', 'Not sure yet']);
      expect(backupOptions(a)[0].label.en).toBe('Wait for my next sales');
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'result', group: 'g2' });
   });
   it('rider ₱18k (sells / freelances): g3', () => {
      const { a, r } = worker('sell', 'b14', 18_000);
      expect(seq(a, r)).toEqual(['work', 'sales', 'band', 'side', 'proof', 'debts', 'purpose', 'payback']);
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'result', group: 'g3' });
   });
   it('part-time ₱9k with side income: "From my side income" is offered', () => {
      const { a, r } = worker('job', 'u10', 9_000, {
         worktime: { type: 'part', days: 3 },
         side: { has: 'yes', from: ['ride'], amount: 2000 },
         payback: 'side'
      });
      expect(seq(a, r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'gcash', 'people', 'purpose', 'payback', 'backup']);
      expect(paybackOptions(a).map((o) => o.id)).toEqual(['payday', 'side', 'family', 'unsure']);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'held', holds: ['tier1_pass'], group: 'g2' });
      // Side income is recorded, never counted.
      expect(out.leftOverPhp).toBe(9_000 - 3_000 - 1_000);
   });
   it('says ₱22k, payslip shows ₱9k: "help us understand", then the full set and tier 1; still claiming 2× → the harsh check says not now, a person decides', () => {
      const { a, r } = worker('job', 'b20', 9_000, { mismatch: { v: 'cash' } }, 'u10');
      expect(seq(a, r)).toEqual([
         ...JOB_TOP,
         'proof',
         'mismatch',
         'rent',
         'bills',
         'late',
         'debts',
         'bill',
         'gcash',
         'people',
         'purpose',
         'payback',
         'backup'
      ]);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({
         outcome: 'held',
         holds: ['unproven', 'tier1_not_now'],
         said: 'b20',
         shown: 'u10',
         tier: 'u10',
         group: 'g1',
         start: null
      });
      expect(out.tier1?.pass).toBe(false);
      expect(out.tier1?.reasons).toEqual(
         expect.arrayContaining(['Said at least twice what the proof shows', 'Flag: Said ₱20–25k, payslip showed ₱9,000'])
      );
      expect(out.flags).toContain('Said ₱20–25k, payslip showed ₱9,000');
      expect(out.callLines[0]).toBe('Your payslip shows about ₱9,000 a month, not ₱20–25k — right?');
   });
   it('says ₱8k, payslip shows ₱22k: the tier stays at what they said (the lower of said and shown), and the said-vs-shown flag means not now', () => {
      const { a, r } = worker('job', 'u10', 22_000);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'held', holds: ['tier1_not_now'], tier: 'u10', group: 'g1', start: null });
      expect(out.tier1).toEqual({ pass: false, reasons: ['Flag: Said under ₱10k, payslip showed ₱22,000'] });
   });
   it('betting heavy: two betting cards, held at the end', () => {
      const base = worker('job', 'u10', 8_000, { g1: 'high', g2: 'often' });
      const r = { ...base.r, gcash: read('gcash', 6000, { betting: { total_php: 3000, count: 9 } }) };
      expect(seq(base.a, r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'gcash', 'g1', 'g2', 'people', 'purpose', 'payback', 'backup']);
      const out = evaluateIntake(base.a, r);
      expect(out.outcome).toBe('held');
      expect(out.holds).toEqual(expect.arrayContaining(['bet', 'betmiss']));
   });
   it('betting mild: asked, no betting hold (tier 1: still a person confirms)', () => {
      const base = worker('job', 'u10', 8_000, { g1: 'low', g2: 'no' });
      const r = { ...base.r, gcash: read('gcash', 6000, { betting: { total_php: 300, count: 2 } }) };
      expect(seq(base.a, r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'gcash', 'g1', 'g2', 'people', 'purpose', 'payback', 'backup']);
      expect(evaluateIntake(base.a, r)).toMatchObject({ outcome: 'held', holds: ['tier1_pass'] });
   });
   it('a bill more than 2 months late: held', () => {
      const { a, r } = worker('job', 'b10', 12_000, { late: { v: 'more2', amount: 4000 } });
      expect(seq(a, r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'purpose', 'payback', 'backup']);
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'held', holds: ['late'] });
   });
   it('rent + bills above income (₱11,000, ₱7,500 + ₱3,800): nothing left → held', () => {
      const { a, r } = worker('job', 'b10', 11_000, { rent: { mode: 'pay', amount: 7500 }, bills: { none: false, amount: 3800 } });
      expect(seq(a, r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'purpose', 'payback', 'backup']);
      const out = evaluateIntake(a, r);
      expect(out.leftOverPhp).toBe(-300);
      expect(out).toMatchObject({ outcome: 'held', holds: ['costs'] });
   });
   it('lending app, late, and the loan is to pay a loan: lending-app card, held, answers disagree', () => {
      const { a, r } = worker('job', 'b10', 12_000, {
         debts: { has: 'yes', who: ['app'], monthly: 1500, late: 'no' },
         appdebt: { total: 4000, why: 'late' },
         purpose: { v: 'loan' }
      });
      expect(seq(a, r)).toEqual([
         ...JOB_TOP,
         'side',
         'proof',
         'rent',
         'bills',
         'late',
         'debts',
         'appdebt',
         'bill',
         'purpose',
         'payback',
         'backup'
      ]);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'held', holds: ['loanloan'] });
      expect(out.flags).toEqual(
         expect.arrayContaining(['Answers disagree: said no payment is late, then said late with the lending app', 'Loan to pay a loan'])
      );
      expect(out.callLines).toContain('You said no payment is late, but you’re late with the lending app — right?');
   });
   it('a lending app on the short route still gets the backup question', () => {
      const { a, r } = worker('job', 'b20', 22_000, {
         debts: { has: 'yes', who: ['app'], monthly: 1000, late: 'no' },
         appdebt: { total: 3000, why: 'limit' },
         backup: 'app'
      });
      expect(seq(a, r)).toEqual([...JOB_TOP, 'proof', 'debts', 'appdebt', 'purpose', 'payback', 'backup']);
      const out = evaluateIntake(a, r);
      expect(out.outcome).toBe('result');
      expect(out.flags).toContain('Would borrow from another app');
   });
   it('spec 3.7: said ₱20k+ gets "Other lending apps / Why add Moodeng?"; having options is neutral', () => {
      const { a, r } = worker('job', 'b20', 22_000, {
         debts: { has: 'yes', who: ['app'], monthly: 1000, late: 'no' },
         appdebt: { total: 3000, why: 'options' },
         backup: 'wait'
      });
      const card = visibleCards(a, r).find((c) => c.id === 'appdebt')!;
      expect(card.options!(a).map((o) => o.id)).toEqual(['options', 'lower', 'limit', 'no', 'late', 'rather']);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'result', holds: [], appCard: 'rich' });
      expect(out.flags).toEqual([]);
      expect(out.callLines).toContain('You use other lending apps and want Moodeng to have options — right?');
      // "I'm late with them" still marks the debt late, as on the other card.
      const late = evaluateIntake({ ...a, appdebt: { total: 3000, why: 'late' } }, r);
      expect(late.flags).toContain('A debt payment is late');
   });
   it('spec 3.7: under ₱20k the card is unchanged and "having options" is not an answer there', () => {
      const { a, r } = worker('job', 'b14', 17_000, {
         debts: { has: 'yes', who: ['app'], monthly: 1000, late: 'no' },
         appdebt: { total: 3000, why: 'options' },
         backup: 'wait'
      });
      const card = visibleCards(a, r).find((c) => c.id === 'appdebt')!;
      expect(card.options!(a).map((o) => o.id)).toEqual(['limit', 'interest', 'no', 'late', 'rather']);
      expect(evaluateIntake(a, r).holds).toContain('incomplete');
      expect(evaluateIntake({ ...a, appdebt: { total: 3000, why: 'limit' } }, r)).toMatchObject({ outcome: 'result', appCard: 'standard' });
   });
   it('health for a family member: held', () => {
      const { a, r } = worker('job', 'b14', 17_000, { purpose: { v: 'health', forWho: 'family' } });
      expect(seq(a, r)).toEqual([...JOB_TOP, 'side', 'proof', 'debts', 'purpose', 'payback']);
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'held', holds: ['health'] });
   });
   it('their own health is not held', () => {
      const { a, r } = worker('job', 'b14', 17_000, { purpose: { v: 'health', forWho: 'me' } });
      expect(evaluateIntake(a, r).outcome).toBe('result');
   });
   it('"Not sure yet" how to pay back: held', () => {
      const { a, r } = worker('job', 'b20', 22_000, { payback: 'unsure' });
      expect(seq(a, r)).toEqual([...JOB_TOP, 'proof', 'debts', 'purpose', 'payback']);
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'held', holds: ['unsure'] });
   });
   it('remittance from children, regular: the long set without side income or GCash; tier 1, the harsh check passes (the history is the e-wallet proof); a person approves', () => {
      const { a, r } = family();
      expect(seq(a, r)).toEqual([
         'work',
         'famwho',
         'famoften',
         'famwhen',
         'band',
         'proof',
         'rent',
         'bills',
         'late',
         'debts',
         'bill',
         'people',
         'purpose',
         'payback',
         'backup'
      ]);
      expect(paybackOptions(a).map((o) => o.label.en)).toEqual(['When my family sends money', 'Not sure yet']);
      expect(backupOptions(a)[0].label.en).toBe('Wait for the next money from family');
      expect(evaluateIntake(a, r)).toMatchObject({
         outcome: 'held',
         holds: ['remit', 'tier1_pass'],
         tier: 'u10',
         group: 'g2',
         start: 10,
         tier1: { pass: true, reasons: [] }
      });
   });
   it('remittance "it changes": still asked when it arrives; a person checks; history that looks regular is flagged', () => {
      const { a, r } = family({ famoften: 'changes', famwhen: 'changes' });
      expect(seq(a, r)).toEqual([
         'work',
         'famwho',
         'famoften',
         'famwhen',
         'band',
         'proof',
         'rent',
         'bills',
         'late',
         'debts',
         'bill',
         'people',
         'purpose',
         'payback',
         'backup'
      ]);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'held', holds: ['famirreg', 'tier1_not_now'], group: 'g1', start: null });
      expect(out.flags).toContain('Said it changes, history showed it regular');
   });
   it('allowance from parents: not yet, after two cards', () => {
      const a: IntakeAnswers = { work: 'family', famwho: 'parents' };
      expect(seq(a)).toEqual(['work', 'famwho']);
      expect(evaluateIntake(a)).toMatchObject({ outcome: 'not_yet', notYetReason: 'allowance', group: null, start: null });
   });
   it('other relatives, irregular: not yet after three cards', () => {
      const a: IntakeAnswers = { work: 'family', famwho: 'relatives', famoften: 'changes' };
      expect(seq(a)).toEqual(['work', 'famwho', 'famoften']);
      expect(evaluateIntake(a)).toMatchObject({ outcome: 'not_yet', notYetReason: 'relatives_irregular' });
   });
   it('other relatives, regular: questions go on, a person checks', () => {
      const { a, r } = family({ famwho: 'relatives' });
      expect(evaluateIntake(a, r)).toMatchObject({ outcome: 'held', holds: ['relatives', 'tier1_not_now'] });
   });
   it('student: not yet after one card', () => {
      expect(seq({ work: 'student' })).toEqual(['work']);
      expect(evaluateIntake({ work: 'student' })).toMatchObject({ outcome: 'not_yet', notYetReason: 'student' });
   });
   it('nothing right now: not yet after one card', () => {
      expect(seq({ work: 'none' })).toEqual(['work']);
      expect(evaluateIntake({ work: 'none' })).toMatchObject({ outcome: 'not_yet', notYetReason: 'nothing' });
   });
   it('"No bills" asks who pays them; an amount afterwards drops that card and its answer', () => {
      const base = worker('job', 'b10', 12_000, { bills: { none: true, amount: null }, billsby: { who: 'family' } });
      expect(seq(base.a, base.r)).toEqual([
         ...JOB_TOP,
         'side',
         'proof',
         'rent',
         'bills',
         'billsby',
         'late',
         'debts',
         'bill',
         'purpose',
         'payback',
         'backup'
      ]);
      expect(evaluateIntake(base.a, base.r).callLines).toContain(
         'You pay about ₱3,000 rent a month, and your parents or family pay the bills — right?'
      );
      const changed = { ...base.a, bills: { none: false, amount: 1500 } };
      expect(seq(changed, base.r)).toEqual([...JOB_TOP, 'side', ...LONG_TAIL, 'purpose', 'payback', 'backup']);
      expect(evaluateIntake(changed, base.r).callLines).toContain('You pay about ₱3,000 rent and ₱1,500 bills a month — right?');
   });
   it('changing the band back and forth re-routes and forgets answers on cards no longer shown', () => {
      const low = worker('job', 'u10', 8_000);
      const highAnswers = { ...low.a, band: 'b25' as const };
      const highReads = { proof: read('proof', 28_000) };
      expect(seq(highAnswers, highReads)).toEqual([...JOB_TOP, 'proof', 'debts', 'purpose', 'payback']);
      const high = evaluateIntake(highAnswers, highReads);
      expect(high).toMatchObject({ outcome: 'result', group: 'g4', leftOverPhp: null });
      expect(high.callLines.some((l) => /rent/.test(l))).toBe(false);
      const back = evaluateIntake(low.a, low.r);
      expect(back).toMatchObject({ outcome: 'held', holds: ['tier1_pass'], group: 'g2', leftOverPhp: 4_000 });
   });
   it('proof unreadable: questions follow what they said; held with "Proof could not be read"', () => {
      const { a } = worker('job', 'b20', 22_000, { mismatch: { v: 'proof_right' } });
      const r: IntakeReads = { proof: { ...read('proof', null), status: 'unreadable', readable: false } };
      // Nothing usable on the proof: the "help us understand" card is asked too.
      expect(seq(a, r)).toEqual([...JOB_TOP, 'proof', 'mismatch', 'debts', 'purpose', 'payback']);
      const out = evaluateIntake(a, r);
      // No proof read: nobody is placed above the second band, whatever they said.
      expect(out).toMatchObject({ outcome: 'held', holds: ['no_read'], said: 'b20', tier: 'b10', group: 'g2', shown: null });
      expect(out.flags).toContain('Proof could not be read');
   });
   it('proof read timed out: same as no read', () => {
      const { a } = worker('job', 'b14', 17_000);
      expect(seq(a, {})).toEqual([...JOB_TOP, 'side', 'proof', 'debts', 'purpose', 'payback']);
      const out = evaluateIntake(a, {});
      expect(out).toMatchObject({ outcome: 'held', holds: ['no_read'], said: 'b14', tier: 'b10', group: 'g2' });
   });
   it('a read for an older file is ignored (stale)', () => {
      const { a, r } = worker('job', 'b20', 22_000);
      const stale = { proof: { ...r.proof!, path: 'tok/intake-proof-old.jpg' } };
      expect(evaluateIntake(a, stale).holds).toContain('no_read');
   });
   it('the server finds a lower income than the phone saw: missing answers → a person checks', () => {
      // The phone finished the short route; the server read shows ₱9k, so rent/bills etc. were never asked.
      const { a } = worker('job', 'b20', 22_000);
      const out = evaluateIntake(a, { proof: read('proof', 9_000) });
      expect(out.holds).toContain('incomplete');
      expect(out.outcome).toBe('held');
   });
   it('a bill read showing 3 months unpaid holds even when they said under 2 months', () => {
      const base = worker('job', 'b10', 12_000, { late: { v: 'little', amount: 1500 } });
      const r = { ...base.r, bill: read('bill', null, { months_late: 3 }) };
      const out = evaluateIntake(base.a, r);
      expect(out.holds).toContain('late');
      expect(out.flags).toContain('Said a bill is under 2 months late, bill showed 3 months');
   });
   it('a half-month payslip is flagged; non-payslip proof says "Proof showed"', () => {
      const half = worker('job', 'b14', 17_000);
      const r = { proof: read('proof', 17_000, { period_days: 15 }) };
      expect(evaluateIntake(half.a, r).flags).toContain('Half-month payslip (doubled)');
      const sell = worker('sell', 'b20', 16_000, {}, 'b14');
      expect(evaluateIntake(sell.a, sell.r).flags).toContain('Said ₱20–25k, proof showed ₱16,000');
   });
   it('holds never appear before the end: an unfinished flow is incomplete, not decided', () => {
      const out = evaluateIntake({ work: 'job', payday: 'end' });
      expect(out.outcome).toBe('held');
      expect(out.holds).toContain('incomplete');
   });
});

describe('spec 3.8: big numbers must be proven ("help us understand")', () => {
   // The worked case: a business owner says ₱40,000 a month (the ₱25k+ band); the bank statement shows ₱11,773.
   const business = (over: Partial<IntakeAnswers> = {}, extraPhp: number | null = null) => {
      const a: IntakeAnswers = {
         work: 'sell',
         sales: 40_000,
         band: 'b25',
         proof: file('proof'),
         debts: { has: 'no', who: [], monthly: null, late: null },
         purpose: { v: 'stock' },
         payback: 'payday',
         ...over
      };
      const r: IntakeReads = {
         proof: read('proof', 11_773, { doc_type: 'bank_statement' }),
         ...(extraPhp != null
            ? { extra: { ...read('extra', extraPhp, { doc_type: 'gcash_history' }), path: 'tok/intake-extra-1.jpg' } }
            : {})
      };
      return { a, r };
   };
   const shortTail = {
      rent: { mode: 'pay' as const, amount: 3000 },
      bills: { none: false, amount: 1000 },
      late: { v: 'no' as const, amount: null },
      bill: file('bill'),
      backup: 'wait' as const
   };
   const extraFile = { files: [{ path: 'tok/intake-extra-1.jpg', name: 'x.jpg', mime: 'image/jpeg', size: 1 }] };

   it('sellers are asked sales first, then what they keep; only the second is the band; both are kept', () => {
      const { a, r } = business();
      expect(seq(a, r).slice(0, 5)).toEqual(['work', 'sales', 'band', 'proof', 'mismatch']);
      expect(evaluateIntake(a, r).said).toBe('b25');
   });
   it('worked case, "The proof is right": ₱11,773 is used (g2), no said-vs-shown flag, no hold', () => {
      const { a, r } = business({ mismatch: { v: 'proof_right' }, ...shortTail });
      expect(seq(a, r)).toEqual([
         'work',
         'sales',
         'band',
         'proof',
         'mismatch',
         'rent',
         'bills',
         'late',
         'debts',
         'bill',
         'purpose',
         'payback',
         'backup'
      ]);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'result', tier: 'b10', group: 'g2', holds: [] });
      expect(out.flags.some((f) => f.startsWith('Said ₱25k+'))).toBe(false);
      expect(out.mismatch).toEqual({ saidPhp: 25_000, shownPhp: 11_773, answer: 'proof_right', again: null, keptPhp: null });
   });
   it('worked case, "That was sales": the kept amount, and the lower of kept and shown', () => {
      const { a, r } = business({ mismatch: { v: 'sales', kept: 14_000 }, ...shortTail });
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'result', tier: 'b10', group: 'g2', holds: [] });
      expect(out.flags).toContain('Said the first figure was sales; keeps about ₱14,000');
      // Keeping ₱30,000 against ₱11,773 proven is still more than twice: a person decides.
      expect(evaluateIntake({ ...a, mismatch: { v: 'sales', kept: 30_000 } }, r).holds).toContain('unproven');
   });
   it('worked case, "I get the rest in cash": flagged as unproven, group from the proof, a person decides', () => {
      const { a, r } = business({ mismatch: { v: 'cash' }, ...shortTail });
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'held', holds: ['unproven'], tier: 'b10', group: 'g2' });
      expect(out.flags).toContain('Says the rest comes in cash (unproven, not counted)');
   });
   it('worked case, "It\'s in another account": one more upload is read and added; enough → moves on', () => {
      const { a, r } = business({ mismatch: { v: 'other_account', ...extraFile } }, 9_000);
      expect(seq(a, r)).toEqual(['work', 'sales', 'band', 'proof', 'mismatch', 'debts', 'purpose', 'payback']);
      const out = evaluateIntake(a, r);
      expect(out).toMatchObject({ outcome: 'result', shownPhp: 20_773, tier: 'b20', group: 'g4', holds: [] });
      expect(out.flags).toContain('Sent another account: it showed ₱9,000 a month');
   });
   it('worked case, another account that still does not add up: the card once more (no further upload), then on', () => {
      const { a, r } = business({ mismatch: { v: 'other_account', ...extraFile }, ...shortTail }, 2_000);
      expect(seq(a, r).slice(3, 7)).toEqual(['proof', 'mismatch', 'mismatch2', 'rent']);
      const card = visibleCards(a, r).find((c) => c.id === 'mismatch2')!;
      expect(card.options!(a).map((o) => o.id)).toEqual(['proof_right', 'sales', 'cash']);
      // ₱25,000 against ₱13,773 is under 2×: flagged (cash is unproven), not held.
      const cash = evaluateIntake({ ...a, mismatch2: { v: 'cash' } }, r);
      expect(cash).toMatchObject({ holds: [], shownPhp: 13_773, tier: 'b10' });
      expect(cash.flags).toContain('Says the rest comes in cash (unproven, not counted)');
      expect(evaluateIntake({ ...a, mismatch2: { v: 'proof_right' } }, r)).toMatchObject({ outcome: 'result', holds: [] });
   });
   it('the 1.5× boundary: said ₱20,000 (bottom of ₱20–25k) against ₱13,334 → no card; ₱13,333 → card', () => {
      const at = (php: number) => worker('job', 'b20', php, {}, 'b10');
      expect(seq(at(13_334).a, at(13_334).r)).not.toContain('mismatch');
      expect(seq(at(13_333).a, at(13_333).r)).toContain('mismatch');
   });
   it('the 2× boundary after the card: ₱20,000 against ₱10,000 → a person decides; ₱10,001 → no hold', () => {
      const at = (php: number) => worker('job', 'b20', php, { mismatch: { v: 'cash' } }, 'b10');
      expect(evaluateIntake(at(10_000).a, at(10_000).r).holds).toContain('unproven');
      expect(evaluateIntake(at(10_001).a, at(10_001).r).holds).not.toContain('unproven');
   });
   it('an unproven claim never raises the group', () => {
      const { a, r } = business({ mismatch: { v: 'cash' }, ...shortTail });
      expect(evaluateIntake(a, r).group).toBe('g2');
   });
});
