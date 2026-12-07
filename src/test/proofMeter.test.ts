// "Your approval chances" meter and the EVIDENCE sign-up cards (switch evidence_signup, owner 2026-12-07: "every
// answer should interact with the meter"). Pure: src/lib/statement/meter.ts.
//   - each row: a tap on job start / where pay lands / GCredit, a GScore screen read and "Here is what I see" → OK
//     move it up one answer step; a GScore left for the call and an open "This is wrong" move it down half a step;
//     changing an answer adds nothing; none of it ever changes the zone or leaves a miss open;
//   - switch off (the fields absent): the same place and zone as the meter before, for the existing cases.
import { describe, expect, it } from 'vitest';

import type { IntakeAnswers } from '@/lib/intake/cards';
import { evidenceMeterOf, isMiss, type MeterFacts, meterFill, meterOf, meterZone, NO_FACTS } from '@/lib/statement/meter';

const f = (p: Partial<MeterFacts>): MeterFacts => ({ ...NO_FACTS, ...p });
/** Facts with the evidence cards' numbers for these answers (the switch on). */
const on = (base: Partial<MeterFacts>, answers: IntakeAnswers, seen: 'none' | 'ok' | 'wrong' = 'none'): MeterFacts =>
   f({ ...base, ...evidenceMeterOf(answers, seen) });
// Away from both ends of the zone, so every step shows.
const MID: Partial<MeterFacts> = { answered: 3 };
const MID_PROOF: Partial<MeterFacts> = { answered: 3, proof: true };
const STEP = 0.06;

/** The meter's place before this change, copied as it was (2026-12-01): the switch off must give exactly this. */
const ZONES = { low: [0.04, 0.32], ok: [0.36, 0.64], good: [0.68, 0.98] } as const;
const zoneBefore = (x: MeterFacts): keyof typeof ZONES => {
   const zone = !(x.proof || x.days > 0) ? 'low' : x.days >= x.minDays ? 'good' : 'ok';
   if (!x.pending) return zone;
   return zone === 'good' ? 'ok' : 'low';
};
const fillBefore = (x: MeterFacts) => {
   const [lo, hi] = ZONES[zoneBefore(x)];
   const along = Math.min(1, 0.35 + Math.min(x.answered, 10) * 0.06) - (x.skips + x.wrong) * 0.22;
   return Math.round((lo + Math.max(0, Math.min(1, along)) * (hi - lo)) * 1000) / 1000;
};

describe('evidence cards move the meter inside its zone (switch on)', () => {
   it('a tap on job start: one answer step up, the same as an older income card', () => {
      const before = on(MID, {});
      const after = on(MID, { jobstart: '4to12' });
      expect(meterOf(after, before).move).toBe('up');
      expect(meterFill(after) - meterFill(before)).toBeCloseTo(meterFill(f({ answered: 4 })) - meterFill(f({ answered: 3 })), 3);
      expect(meterZone(after)).toBe(meterZone(before));
   });
   it('a tap on where pay lands and on GCredit (yes or no): one step up each', () => {
      const a = on(MID, { jobstart: 'gt12' });
      const b = on(MID, { jobstart: 'gt12', lands: 'gcash' });
      const c = on(MID, { jobstart: 'gt12', lands: 'gcash', gcredit: 'no' });
      const d = on(MID, { jobstart: 'gt12', lands: 'gcash', gcredit: 'yes' });
      expect(meterOf(b, a).move).toBe('up');
      expect(meterOf(c, b).move).toBe('up');
      expect(meterFill(c)).toBe(meterFill(d));
      expect(evidenceMeterOf({ jobstart: 'gt12', lands: 'gcash', gcredit: 'yes' })).toEqual({ evidenceUp: 3, evidenceDown: 0 });
   });
   it('a GScore screen read: one step up', () => {
      const before = on(MID, { lands: 'gcash', gcredit: 'yes' });
      const after = on(MID, { lands: 'gcash', gcredit: 'yes', gscore: { status: 'read' } });
      expect(meterOf(after, before).move).toBe('up');
      expect(meterFill(after) - meterFill(before)).toBeCloseTo(STEP * 0.28, 3);
   });
   it('GScore "Okay, in the call" or 3 failed reads: a small step down (half a step, far less than a miss), same zone, no miss open', () => {
      const before = on(MID_PROOF, { lands: 'gcash', gcredit: 'yes' });
      for (const status of ['call', 'cant'] as const) {
         const after = on(MID_PROOF, { lands: 'gcash', gcredit: 'yes', gscore: { status } });
         expect(meterOf(after, before).move).toBe('down');
         const drop = meterFill(before) - meterFill(after);
         expect(drop).toBeCloseTo((STEP / 2) * 0.28, 3);
         expect(drop).toBeLessThan(meterFill(f(MID_PROOF)) - meterFill(f({ ...MID_PROOF, skips: 1 })));
         expect(meterZone(after)).toBe('ok');
         expect(after.pending).toBeUndefined();
      }
      expect(isMiss('less')).toBe(false);
   });
   it('"Here is what I see" → OK: one step up', () => {
      const answers: IntakeAnswers = { jobstart: 'gt12', lands: 'maya' };
      expect(meterOf(on(MID_PROOF, answers, 'ok'), on(MID_PROOF, answers)).move).toBe('up');
      expect(meterFill(on(MID_PROOF, answers, 'ok')) - meterFill(on(MID_PROOF, answers))).toBeCloseTo(STEP * 0.28, 3);
   });
   it('"This is wrong": a small step down until they send again; sending again and OK puts it back', () => {
      const answers: IntakeAnswers = { jobstart: 'gt12', lands: 'maya' };
      const read = on(MID_PROOF, answers);
      const wrong = on(MID_PROOF, answers, 'wrong');
      expect(meterOf(wrong, read).move).toBe('down');
      expect(meterFill(read) - meterFill(wrong)).toBeCloseTo((STEP / 2) * 0.28, 3);
      expect(meterZone(wrong)).toBe(meterZone(read));
      // Sent again ('wrong' → 'none'): back where it was; then OK: as if OK the first time.
      expect(meterOf(on(MID_PROOF, answers), wrong).move).toBe('up');
      expect(meterFill(on(MID_PROOF, answers))).toBe(meterFill(read));
      expect(meterFill(on(MID_PROOF, answers, 'ok'))).toBeGreaterThan(meterFill(read));
   });
   it('changing an answer already given adds no step (cards answered, not taps)', () => {
      const a = on(MID, { jobstart: 'lt4', lands: 'gcash', gcredit: 'no' });
      const b = on(MID, { jobstart: 'gt12', lands: 'bank', gcredit: 'yes' });
      expect(meterOf(b, a).move).toBeNull();
      expect(meterFill(b)).toBe(meterFill(a));
      // GScore: "in the call" one day, read the next: the down is replaced by the up (never both).
      expect(evidenceMeterOf({ gscore: { status: 'call' } })).toEqual({ evidenceUp: 0, evidenceDown: 1 });
      expect(evidenceMeterOf({ gscore: { status: 'read' } })).toEqual({ evidenceUp: 1, evidenceDown: 0 });
   });
   it('never leaves its zone, however many evidence ups or downs', () => {
      for (const base of [{}, { proof: true }, { days: 30 }, { proof: true, skips: 2 }, { answered: 10, days: 12 }] as Partial<MeterFacts>[]) {
         const z = meterZone(f(base));
         const [lo, hi] = ZONES[z];
         for (const ev of [
            { evidenceUp: 5, evidenceDown: 0 },
            { evidenceUp: 0, evidenceDown: 2 },
            { evidenceUp: 40, evidenceDown: 40 }
         ]) {
            const x = f({ ...base, ...ev });
            expect(meterZone(x)).toBe(z);
            expect(meterFill(x)).toBeGreaterThanOrEqual(lo);
            expect(meterFill(x)).toBeLessThanOrEqual(hi);
         }
      }
   });
   it('only the evidence card answers count; the older cards are counted as before', () => {
      expect(evidenceMeterOf({ work: 'job', band: 'u10', side: { has: 'no' } } as IntakeAnswers)).toEqual({ evidenceUp: 0, evidenceDown: 0 });
   });
});

describe('switch off: the meter exactly as before', () => {
   // The cases of the existing meter tests (src/test/proofRequired.test.ts) and a grid around them.
   const CASES: Partial<MeterFacts>[] = [
      { answered: 0 },
      { answered: 25 },
      { answered: 3 },
      { answered: 4 },
      { answered: 6, skips: 1 },
      { answered: 6, skips: 1, wrong: 1 },
      { proof: true },
      { days: 12 },
      { days: 29 },
      { answered: 6, days: 30, wrong: 2 },
      { answered: 6, wrong: 2 },
      { days: 30, pending: true },
      { proof: true, pending: true },
      { pending: true },
      { answered: 9, days: 30, skips: 1, pending: true },
      { answered: 9, days: 30, skips: 1 },
      { proof: true, skips: 9, wrong: 9 }
   ];
   for (let a = 0; a <= 12; a += 3) for (const s of [0, 1, 2]) CASES.push({ answered: a, skips: s, proof: a % 2 === 0, days: a * 3 });
   it('the same place and zone for every case (fields absent)', () => {
      for (const c of CASES) {
         const x = f(c);
         expect(meterFill(x), JSON.stringify(c)).toBe(fillBefore(x));
         expect(meterZone(x), JSON.stringify(c)).toBe(zoneBefore(x));
      }
   });
   it('evidence answers given but the switch off (fields not passed): nothing moves', () => {
      expect(meterFill(f(MID))).toBe(fillBefore(f(MID)));
      expect(meterFill(f({ ...MID, evidenceUp: 0, evidenceDown: 0 }))).toBe(fillBefore(f(MID)));
   });
});
