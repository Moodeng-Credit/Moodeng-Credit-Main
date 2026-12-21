// Cases shared by voucherModeCopy.fixtures.test.ts (vouchers-mode fixtures) and voucherModeCopy.modes.test.ts.
import type { MyRewards } from '@/lib/friendReferrals';
import type { SpinResult } from '@/lib/spinWheel';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import type { DashboardV2Model } from '@/views/dashboard-v2/types';

export const PROFILE_STATES = ['loading', 'claimable', 'pending', 'sent', 'rejected', 'none'] as const;

const rewards = (over: Partial<MyRewards['streak']>, extra: Partial<MyRewards> = {}): MyRewards => ({
   ...SAMPLE_STATES.verified.rewards,
   ...extra,
   streak: { ...SAMPLE_STATES.verified.rewards.streak, ...over }
});
export const MILESTONE_CASES: Record<string, DashboardV2Model> = {
   nothing: { ...SAMPLE_STATES.verified, pandesal: 40, rewards: rewards({ current: 1, best: 1 }) },
   streak3Prime: { ...SAMPLE_STATES.verified, pandesal: 250, rewards: rewards({ current: 3, best: 3 }) },
   all: { ...SAMPLE_STATES.verified, pandesal: 450, rewards: rewards({ current: 5, best: 5 }) }
};

export const SPIN_RESULTS: SpinResult[] = [
   { spinId: 's1', prize: 'grab100', amountPhp: 100, expiresAt: null, nextAt: null, test: false },
   { spinId: 's2', prize: 'food50', amountPhp: 50, expiresAt: null, nextAt: null, test: false },
   { spinId: 's3', prize: 'locked50', amountPhp: 50, expiresAt: null, nextAt: null, test: false },
   { spinId: 's4', prize: 'none', amountPhp: null, expiresAt: null, nextAt: null, test: false }
];
