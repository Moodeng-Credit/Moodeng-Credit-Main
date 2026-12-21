import { describe, expect, it } from 'vitest';

import * as team from '@/app/admin/ladderTiers';
import { BAND_IDS, type BandId, bandOfPhp, BANDS, type IntakeAnswers, type IntakeReads } from '@/lib/intake/cards';
import { evaluateIntake, GROUP_FOR_TIER } from '@/lib/intake/evaluate';
import { evidenceOf, seedState } from '@/lib/intake/interview';
import { decide, proposedTier } from '@/lib/intake/interviewDecide';

import * as server from '../../supabase/functions/_shared/creditAndPoints.ts';
import * as serverEngine from '../../supabase/functions/_shared/intakeInterview.ts';
import * as serverDecide from '../../supabase/functions/_shared/intakeInterviewDecide.ts';

// ONE source of truth for someone's tier (spec 1d, 3.8): the income interview's team decision calls the
// ladder's own proven-income rule (ladderGroupForEvidence: the lower of said and shown, no proof ⇒ at most
// tier 2, an AI-read proof at most tier 4, edges ₱10,000 / 14,000 / 20,000 / 25,000, upper edges inclusive).
// The same evidence goes to the interview, to the ladder and to the income questions' evaluator (whose band
// → tier map is what the ladder later reads, through users.monthly_income); all three must agree.

const file = (card: string) => ({ files: [{ path: `t/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const proofRead = (php: number) => ({
   proof: {
      path: 't/intake-proof-1.jpg',
      status: 'read' as const,
      readable: true,
      doc_type: 'payslip',
      monthly_php: php,
      period_days: 30,
      currency: 'PHP',
      warnings: []
   }
});
const EDGES = [8_000, 9_999, 10_000, 12_000, 14_000, 14_001, 17_000, 20_000, 20_001, 22_000, 25_000, 25_001, 31_000, 60_000];
/** The lowest figure inside an answer band (what they claimed at least). */
const bandFloor = (b: BandId) => {
   const lo = BANDS[b].lo;
   if (lo <= 0) return BANDS[b].mid;
   return bandOfPhp(lo) === b ? lo : lo + 1;
};

type Case = { name: string; a: IntakeAnswers; r: IntakeReads; said: number; shown: number | null; family: boolean };
const cases = (): Case[] => {
   const out: Case[] = [];
   for (const work of ['job', 'family'] as const)
      for (const band of BAND_IDS)
         for (const shown of [null, ...EDGES]) {
            const a: IntakeAnswers = {
               work,
               ...(work === 'family' ? { famwho: 'partner', famoften: 'month', famwhen: 'end' } : { payday: 'd1530' }),
               band,
               proof: file('proof')
            } as IntakeAnswers;
            const r: IntakeReads = shown == null ? {} : proofRead(shown);
            // In their band, the proof's figure is the claim; otherwise the least they claimed.
            const said = shown != null && bandOfPhp(shown) === band ? shown : bandFloor(band);
            out.push({ name: `${work} · said ${band} · shown ${shown ?? 'none'}`, a, r, said, shown, family: work === 'family' });
         }
   return out;
};

describe('one rule for the tier: the interview, the ladder and the income questions agree', () => {
   it('the ladder rule, both copies (website team table and edge functions), on the edges', () => {
      for (const said of [null, ...EDGES])
         for (const shown of [null, ...EDGES]) {
            const a = team.ladderGroupForEvidence(said, shown);
            const b = server.ladderGroupForEvidence(said, shown);
            expect(a && { id: a.group.id, basis: a.basis, review5: a.review5 }).toEqual(
               b && { id: b.group.id, basis: b.basis, review5: b.review5 }
            );
         }
      const t = (said: number | null, shown: number | null) => server.ladderGroupForEvidence(said, shown)?.group.tier ?? null;
      // the lower of said and shown
      expect(t(40_000, 11_773)).toBe(2);
      expect(t(12_000, 30_000)).toBe(2);
      // the upper edges are inclusive
      expect([
         t(null, 9_999),
         t(null, 10_000),
         t(null, 14_000),
         t(null, 14_001),
         t(null, 20_000),
         t(null, 20_001),
         t(null, 25_000)
      ]).toEqual([1, 2, 2, 3, 3, 4, 4]);
      // no proof: never above tier 2; nothing at all: no tier
      expect([t(8_000, null), t(12_000, null), t(30_000, null), t(null, null)]).toEqual([1, 2, 2, null]);
      // an AI-read proof: at most tier 4, flagged for a person; a team-approved document may place tier 5
      expect(server.ladderGroupForEvidence(null, 25_001)).toMatchObject({ review5: true, group: { id: 'g4' } });
      expect(server.ladderGroupForEvidence(null, 25_001, { teamApproved: true })).toMatchObject({ review5: false, group: { id: 'g5' } });
   });

   it.each(cases().map((c) => [c.name, c] as const))('%s', (_name, c) => {
      const ev = evidenceOf(c.a, c.r);
      const state = seedState(c.a, ev);
      const d = decide(state, ev);
      // 1. the interview's team decision = the ladder's rule on the same said / shown figures
      const ladder = server.ladderGroupForEvidence(c.said, c.shown);
      const want = c.family ? 1 : (ladder?.group.tier ?? null);
      expect(d.tier).toBe(want);
      expect(proposedTier(state, ev)?.review5 ?? false).toBe(!c.family && Boolean(ladder?.review5));
      // 2. the income questions' evaluator gives the same tier (its band → tier map)
      const res = evaluateIntake(c.a, c.r);
      if (res.tier) expect(Number(GROUP_FOR_TIER[res.tier].slice(1)), 'evaluator').toBe(want);
      // 3. the server's copies give the same answer
      const sEv = serverEngine.evidenceOf(c.a, c.r);
      expect(serverDecide.decide(serverEngine.seedState(c.a, sEv), sEv).tier).toBe(want);
   });

   it('an applicant who says the third band and shows more keeps the third band (not one lower)', () => {
      const a = { work: 'job', payday: 'd1530', band: 'b14', proof: file('proof') } as IntakeAnswers;
      const ev = evidenceOf(a, proofRead(30_000));
      expect(decide(seedState(a, ev), ev)).toMatchObject({ tier: 3, usedPhp: 14_001 });
   });
});
