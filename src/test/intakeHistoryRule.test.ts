import { describe, expect, it } from 'vitest';

import { type BandId, type IntakeAnswers, type IntakeRead, type IntakeReads, proofIsHistory, visibleCards } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { evidenceOf, limitsOf, seedState } from '@/lib/intake/interview';
import { decide } from '@/lib/intake/interviewDecide';

// Spec "3.11 update" (Emma + George, 2026-11-30): a 30-day bank or e-wallet history from EVERY applicant;
// tiers 1–2 still add one bill; where the history itself shows the income one upload serves as both.
// Behind prescreen_config.history_all, stamped on the pre-screening at its start (reads.rules.history30).
// Off: the cards and the interview are exactly as before (the card-sequence tests in intakeCards.test.ts).

const file = (card: string) => ({ files: [{ path: `tok/intake-${card}-1.jpg`, name: 'x.jpg', mime: 'image/jpeg', size: 1000 }] });
const read = (card: string, monthly: number | null, extra: Partial<IntakeRead> = {}): IntakeRead => ({
   path: `tok/intake-${card}-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: card === 'proof' ? 'payslip' : 'gcash_history',
   monthly_php: monthly,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...extra
});
const PHP: Record<BandId, number> = { u10: 8_000, b10: 12_000, b14: 17_000, b20: 22_000, b25: 30_000 };
const ON = { rules: { history30: true } };
const job = (band: BandId, over: Partial<IntakeAnswers> = {}): IntakeAnswers => ({
   work: 'job',
   payday: 'end',
   worktime: { type: 'full', days: 5 },
   band,
   proof: file('proof'),
   ...over
});
const ids = (a: IntakeAnswers, r: IntakeReads) => visibleCards(a, r).map((c) => c.id);

describe('the 30-day statement from every applicant (the cards)', () => {
   it.each(['u10', 'b10', 'b14', 'b20', 'b25'] as BandId[])(
      'band %s: the history card is asked; one bill only in the two lowest bands',
      (band) => {
         const a = job(band);
         const on = ids(a, { ...ON, proof: read('proof', PHP[band]) });
         const off = ids(a, { proof: read('proof', PHP[band]) });
         expect(on).toContain('gcash');
         expect(on.includes('bill')).toBe(band === 'u10' || band === 'b10');
         // Off: only the lowest band, as before.
         expect(off.includes('gcash')).toBe(band === 'u10');
      }
   );
   it('a proof that is a month of bank / e-wallet history showing the income serves as both', () => {
      const statement = read('proof', 22_000, { doc_type: 'bank_statement', period_days: 31 });
      const a = job('b20');
      expect(proofIsHistory(a, { proof: statement })).toBe(true);
      expect(ids(a, { ...ON, proof: statement })).not.toContain('gcash');
      // Too short a history, a payslip, or a history with no income figure: the history card is still asked.
      for (const p of [
         read('proof', 22_000, { doc_type: 'bank_statement', period_days: 10 }),
         read('proof', 22_000, { doc_type: 'payslip', period_days: 31 }),
         read('proof', null, { doc_type: 'bank_statement', period_days: 31 })
      ])
         expect(ids(a, { ...ON, proof: p })).toContain('gcash');
   });
   it('the end waits for the history: an unanswered history card is a hold, never a result', () => {
      const a = job('b25', {
         rent: { mode: 'none', amount: null },
         bills: { none: true, amount: null },
         debts: { has: 'no', who: [], monthly: null, late: null },
         purpose: { v: 'bills' },
         payback: 'payday'
      });
      const r = { ...ON, proof: read('proof', 30_000) };
      expect(evaluateIntake(a, r).holds).toContain('incomplete');
      expect(evaluateIntake({ ...a, gcash: file('gcash') }, { ...r, gcash: read('gcash', 30_000) }).holds).not.toContain('incomplete');
      // Without the rule this applicant needs no history.
      expect(evaluateIntake(a, { proof: read('proof', 30_000) }).holds).not.toContain('incomplete');
   });
});

describe('the 30-day statement from every applicant (the interview)', () => {
   const top = job('b25');
   it('the top bands: asked for the history only with the rule (or when something does not add up, as before)', () => {
      const on = evidenceOf(top, { ...ON, proof: read('proof', 30_000) });
      const off = evidenceOf(top, { proof: read('proof', 30_000) });
      expect(on.history30).toBe(true);
      expect(limitsOf(seedState(top, on), on).history).toBe(true);
      expect(limitsOf(seedState(top, off), off).history).toBe(false);
   });
   it('missing history: on the team checklist for every income level, and no automatic pass; the proof may be it', () => {
      const ev = evidenceOf(top, { ...ON, proof: read('proof', 30_000) }, { own: true, recent: true });
      const d = decide(seedState(top, ev), ev);
      expect(d.missingEvidence).toContain('30-day e-wallet / bank history');
      expect(d.personWhy.join(' | ')).toMatch(/Missing for this income level: 30-day e-wallet \/ bank history/);
      expect(d.route).toBe('person');
      // The proof is a month of bank history that shows the income: nothing is missing.
      const statement = evidenceOf(top, { ...ON, proof: read('proof', 30_000, { doc_type: 'bank_statement', period_days: 30 }) });
      expect(statement.hasHistory).toBe(true);
      expect(decide(seedState(top, statement), statement).missingEvidence).not.toContain('30-day e-wallet / bank history');
      // Without the rule the top band has no history requirement (unchanged).
      const off = evidenceOf(top, { proof: read('proof', 30_000) });
      expect(decide(seedState(top, off), off).missingEvidence).not.toContain('30-day e-wallet / bank history');
   });
});
