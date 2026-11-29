import { describe, expect, it } from 'vitest';

import { groupText, type Ladder, ladderText } from '@/app/admin/user/LadderRow';
import { LADDER5_FROM } from '@/config/creditTiers';

// The team's one-line description of a borrower's ladder on /admin/user/:id. Team only: groups and pesos are
// never shown to borrowers. Made-up people.

const NEW = '2026-11-20T00:00:00+07:00';
const SEPTEMBER = '2026-09-15T00:00:00+07:00';
const EARLY = '2026-08-15T00:00:00+07:00';
const LATER = LADDER5_FROM + 90 * 86_400_000; // long after the switch: no "loans funded before Dec 8" note
const text = (ladder: Ladder, joined = NEW, now = LATER) => ladderText(ladder, joined, now);

describe('admin ladder row: the group in plain words, from the one ladder table', () => {
   it('names every group the same way the ladder table defines it', () => {
      expect(groupText('g1')).toBe('under ₱10k: starts $10, +$2 a month, pay any time, top $25');
      expect(groupText('g2')).toBe('₱10k–15k: starts $15, +$5 a month, pay any time, top $35');
      expect(groupText('g3')).toBe('₱15k–20k: starts $15, +$10 a loan, pay in the 2nd half, top $45');
      expect(groupText('g4')).toBe('₱20k–25k: starts $15, +$10 a loan, pay in the 2nd half, top $60');
      expect(groupText('g5')).toBe('₱25k+: starts $15, +$10 a loan, pay in the 2nd half, top $80');
   });
   it('sign-up answer', () => {
      expect(text({ ceiling: 25, source: 'sign_up', group: 'g1', answered: true })).toBe(
         'ladder · under ₱10k: starts $10, +$2 a month, pay any time, top $25 (from their sign-up answer)'
      );
      expect(text({ ceiling: 60, source: 'sign_up', group: 'g4', answered: false })).toBe(
         'ladder · ₱20k–25k: starts $15, +$10 a loan, pay in the 2nd half, top $60 (from their sign-up answer) · never answered income (default)'
      );
   });
   it('approved proof shows the figure and until when it counts', () => {
      expect(text({ ceiling: 80, source: 'income_proof', group: 'g5', monthly_php: 30000, proof_until: '2027-02-20' })).toBe(
         'ladder · ₱25k+: starts $15, +$10 a loan, pay in the 2nd half, top $80 (from approved income proof) · shows ₱30,000/month, counts until 2027-02-20'
      );
   });
   it('an AI-read payslip: marked as not confirmed, with the kind of payslip', () => {
      expect(
         text({
            ceiling: 45,
            source: 'ai_evidence',
            group: 'g3',
            monthly_php: 17500,
            proof_until: '2027-02-20',
            evidence: 'document',
            base_ceiling: 35
         })
      ).toBe(
         'ladder · ₱15k–20k: starts $15, +$10 a loan, pay in the 2nd half, top $45 (from an AI-read payslip, not yet confirmed) · shows ₱17,500/month, counts until 2027-02-20 · uploaded payslip'
      );
   });
   it('an AI-read payslip that shows enough for the top group: says a person can confirm it', () => {
      const line = text({
         ceiling: 60,
         source: 'ai_evidence',
         group: 'g4',
         monthly_php: 30000,
         evidence: 'pre_screening',
         review_for: 'g5'
      });
      expect(line).toContain('₱20k–25k: starts $15, +$10 a loan, pay in the 2nd half, top $60');
      expect(line).toContain('pre-screening payslip');
      expect(line).toContain('Shows enough for a higher group (₱25k+: starts $15, +$10 a loan, pay in the 2nd half, top $80)');
      expect(line).toContain('a person can confirm it');
   });
   it("the team's number: the group, their own top, and the note", () => {
      expect(text({ ceiling: 30, source: 'team', group: 'g2', team_ceiling: 30, team_note: 'call notes' })).toBe(
         'ladder · ₱10k–15k: starts $15, +$5 a month, pay any time, top $35 · top $30 for them (set by the team) · "call notes"'
      );
      expect(text({ ceiling: 50, source: 'team', group: 'g2', team_ceiling: 50, team_group: 'g2' })).toContain('top $50 for them');
   });
   it('someone who keeps a higher top from before the change', () => {
      expect(text({ ceiling: 60, source: 'sign_up', group: 'g3', grandfathered: true, group_top: 45, answered: true })).toBe(
         "ladder · ₱15k–20k: starts $15, +$10 a loan, pay in the 2nd half, top $45 · keeps top $60 (had a loan before the change; nobody's top goes down) (from their sign-up answer)"
      );
   });
   it('a member from before September 2026 has no group: the old rules, said plainly', () => {
      expect(text({ ceiling: 140, source: 'income_proof', group: null, monthly_php: 30000 }, EARLY)).toBe(
         'legacy (joined before Sept 2026): old ladder steps, pay in the 2nd half, top $140 (from approved income proof) · shows ₱30,000/month'
      );
      expect(text({ ceiling: 35, source: 'sign_up', group: null, answered: true }, EARLY)).toContain('old ladder');
   });
   // 2026-11-29 (spec 1b): the October "Track A" date no longer picks the wording. A September joiner is on
   // the ladder (plain +$10), exactly like a November joiner; only a legacy joiner (before 2026-09-01) the
   // team put in a +$10 group keeps the old steps.
   it('a September joiner is on the ladder like everyone: no old-ladder steps', () => {
      const september = text({ ceiling: 60, source: 'sign_up', group: 'g4', answered: true }, SEPTEMBER);
      expect(september).toBe(text({ ceiling: 60, source: 'sign_up', group: 'g4', answered: true }, NEW));
      expect(september.startsWith('ladder · ')).toBe(true);
      expect(september).not.toContain('old ladder');
      expect(september).not.toContain('legacy');
   });
   it('a legacy joiner in a +$10 group keeps the old steps; in a monthly-budget group there is nothing to add', () => {
      expect(text({ ceiling: 60, source: 'team', group: 'g4', team_group: 'g4' }, EARLY)).toContain(
         'legacy joiner: old ladder steps ($15, $20, $40, $60 …)'
      );
      expect(text({ ceiling: 35, source: 'team', group: 'g2', team_group: 'g2' }, EARLY)).not.toContain('old ladder steps');
   });
   it('the legacy cut-off is the step function\'s own (isLegacyJoiner, 2026-09-01 Bangkok), not October', () => {
      const lastLegacy = '2026-08-31T23:59:00+07:00';
      const firstLadder = '2026-09-01T00:00:00+07:00';
      expect(text({ ceiling: 60, source: 'team', group: 'g4', team_group: 'g4' }, lastLegacy)).toContain('legacy joiner');
      expect(text({ ceiling: 60, source: 'team', group: 'g4', team_group: 'g4' }, firstLadder)).not.toContain('legacy');
   });
   it('around the switch it also says which rule their older loans follow', () => {
      const near = LADDER5_FROM - 86_400_000;
      expect(text({ ceiling: 35, source: 'sign_up', group: 'g2', old_rule: 'spin', answered: true }, NEW, near)).toContain(
         'loans funded before Dec 8: first spin ladder (+$2–5, pay any time)'
      );
      expect(text({ ceiling: 60, source: 'sign_up', group: 'g4', old_rule: 'step', answered: true }, NEW, near)).toContain(
         'loans funded before Dec 8: +$10 steps, 2nd half'
      );
      expect(text({ ceiling: 35, source: 'sign_up', group: 'g2', old_rule: 'spin', answered: true })).not.toContain('Dec 8');
   });
   it('an answer it does not know never breaks the page', () => {
      expect(text({ ceiling: 35, source: 'something_new' as Ladder['source'], group: 'g9' as Ladder['group'] })).toContain('top $35');
   });
});
