import { describe, expect, it, vi } from 'vitest';

// Spec 6f on the other borrower screens: level cards and the before-you-repay carousel never offer more
// than the usable limit; the game says "5-6", not "loan shark". Made-up numbers.

vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => false,
   getSupabaseBrowserClient: () => ({ rpc: vi.fn() })
}));

const { withUsableLimit } = await import('@/views/profile/components/tabs/useDashboardData');
const { withoutPacedLevelUp } = await import('@/views/dashboard-v2/components/FastRepayNotice');
const { lessonFor } = await import('@/lib/sharkChomp');

type Level = Parameters<typeof withUsableLimit>[0][number];
const level = (amount: number, unlocked: boolean, extra: Partial<Level> = {}): Level => ({
   id: `tier-${amount}`,
   amount,
   unlocked,
   unlockRequirement: unlocked ? '' : 'Locked',
   isMaxCredit: false,
   ...extra
});

describe('level cards with a usable limit below the stored one', () => {
   const cards = [level(15, true), level(25, true), level(35, true, { requestable: true }), level(45, false, { unlockRequirement: 'Borrow & repay the full $35 to unlock' })];
   it('no Request on a card above the usable limit; the next level’s "$35" line reads Locked', () => {
      const out = withUsableLimit(cards, 35, 25);
      expect(out.find((c) => c.amount === 35)?.requestable).toBe(false);
      expect(out.find((c) => c.amount === 45)?.unlockRequirement).toBe('Locked');
      // Earned levels stay earned (milestones read them).
      expect(out.filter((c) => c.unlocked).map((c) => c.amount)).toEqual([15, 25, 35]);
   });
   it('no usable limit, or not below: exactly as before', () => {
      expect(withUsableLimit(cards, 35, null)).toBe(cards);
      expect(withUsableLimit(cards, 35, 35)).toBe(cards);
   });
});

describe('before-you-repay carousel', () => {
   const notice = { loanId: 'l1', fundedAt: null, countsFrom: new Date(0), zone: 'Asia/Manila', levelUp: { from: 35, to: 45 }, rewardLine: null, reward: null };
   it('paced: the limit-up slide goes; with nothing left the carousel does not open', () => {
      expect(withoutPacedLevelUp(true, notice as never)).toBeNull();
      expect(withoutPacedLevelUp(true, { ...notice, rewardLine: 'food' } as never)?.levelUp).toBeNull();
      expect(withoutPacedLevelUp(false, notice as never)).toBe(notice);
   });
});

describe('Shark Chomp says 5-6', () => {
   it('no "loan shark" in the lessons', () => {
      const texts = Array.from({ length: 6 }, (_, i) => lessonFor(i + 1)).flatMap((l) => [l.title, l.text, l.tip ?? '']);
      expect(texts.join(' ')).not.toMatch(/loan shark/i);
      expect(texts.join(' ')).toContain('5-6');
   });
});
