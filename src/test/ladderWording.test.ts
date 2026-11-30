import { describe, expect, it } from 'vitest';

import { getNextCreditTier, isLegacyJoiner } from '@/config/creditTiers';
import { adminLadderLabel, ladderCardView, ladderKind } from '@/lib/ladderWording';

// The wording rule (spec 2026-11-29, 1b): legacy = joined before 2026-09-01 Bangkok, decided by the same
// isLegacyJoiner the step function (getNextCreditTier) uses. The October "Track A" date picks nothing.

const LEGACY = '2026-08-15T00:00:00+07:00';
const SEPTEMBER = '2026-09-15T00:00:00+07:00'; // was "Track A" (before October): NOT legacy any more
const NOVEMBER = '2026-11-20T00:00:00+07:00';

describe('ladderKind follows the step function', () => {
   it('legacy only before 2026-09-01 Bangkok', () => {
      expect(ladderKind(LEGACY)).toBe('legacy');
      expect(ladderKind('2026-08-31T23:59:59+07:00')).toBe('legacy');
      expect(ladderKind('2026-09-01T00:00:00+07:00')).toBe('ladder');
      expect(ladderKind(SEPTEMBER)).toBe('ladder');
      expect(ladderKind(NOVEMBER)).toBe('ladder');
      expect(ladderKind(null)).toBe('ladder');
      expect(ladderKind('not a date')).toBe('ladder');
   });
   it('agrees with isLegacyJoiner and with the step the server takes', () => {
      for (const joined of [LEGACY, SEPTEMBER, NOVEMBER]) {
         expect(ladderKind(joined) === 'legacy').toBe(isLegacyJoiner(joined));
         // Legacy: $20 → $40 (old ladder). Ladder: never more than +$10.
         const step = getNextCreditTier(20, joined) - 20;
         expect(step > 10).toBe(ladderKind(joined) === 'legacy');
      }
   });
});

describe('admin label: "legacy" vs "ladder", plainly', () => {
   it('badges', () => {
      expect(adminLadderLabel(LEGACY).badge).toBe('Legacy');
      expect(adminLadderLabel(SEPTEMBER).badge).toBe('Ladder');
      expect(adminLadderLabel(NOVEMBER).badge).toBe('Ladder');
      expect(adminLadderLabel(LEGACY).title).toContain('legacy');
      expect(adminLadderLabel(SEPTEMBER).title).toContain('ladder');
      expect(adminLadderLabel(SEPTEMBER).title).not.toContain('Oct');
   });
});

describe('borrower card wording (CreditTrackCard)', () => {
   it('legacy joiners see their own old-ladder steps', () => {
      expect(ladderCardView(LEGACY, 20, 'en')?.steps).toEqual([20, 40, 60]);
      expect(ladderCardView(LEGACY, 15, 'fil')?.steps).toEqual([15, 20, 40]);
   });
   it('September and later joiners get no fixed-step card (their rule depends on their own group)', () => {
      expect(ladderCardView(SEPTEMBER, 20, 'en')).toBeNull();
      expect(ladderCardView(NOVEMBER, 20, 'en')).toBeNull();
      expect(ladderCardView(NOVEMBER, 16, 'en')).toBeNull();
   });
   it('no card at the top or without a limit', () => {
      expect(ladderCardView(LEGACY, 0, 'en')).toBeNull();
      expect(ladderCardView(LEGACY, 140, 'en')).toBeNull();
   });
   it('never implies other borrowers have other rules, and avoids the banned words', () => {
      for (const language of ['en', 'fil'] as const) {
         const view = ladderCardView(LEGACY, 20, language);
         expect(view).not.toBeNull();
         const words = `${view?.title} ${view?.body} ${view?.button}`.toLowerCase();
         for (const banned of ['early', 'maaga', 'wallet', 'loan shark', 'limited', 'level', 'track', 'others', 'iba']) {
            expect(words).not.toContain(banned);
         }
      }
   });
});
