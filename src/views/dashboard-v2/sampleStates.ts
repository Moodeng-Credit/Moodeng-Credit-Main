import { EMPTY_REWARDS } from '@/lib/friendReferrals';
import { toDashboardV2MilestoneList, toDashboardV2Milestones } from '@/views/dashboard-v2/dashboardV2Model';
import type { DashboardV2Model, DashboardV2PreviewState } from '@/views/dashboard-v2/types';
import { buildReputationMilestones } from '@/views/dashboard/dashboardHelpers';

/** End of the day `days` from now, like a real loan's deadline. */
const sampleDeadline = (days: number) => new Date(new Date().setHours(24, 0, 0, 0) + days * 864e5).toISOString();

// SAMPLE DATA: values copied from the Figma frames so each design state can be reviewed as drawn.

// Milestones come from the real shared definitions, evaluated for a borrower with no loans yet.
const SAMPLE_ALL_MILESTONES = toDashboardV2MilestoneList(
   buildReputationMilestones({ creditLevels: [], borrowerLoans: [], isVerified: true })
);
const SAMPLE_MILESTONES = toDashboardV2Milestones(buildReputationMilestones({ creditLevels: [], borrowerLoans: [], isVerified: true }));

// Not in the Figma: a borrower who repaid their first loan on time and can claim the food voucher.
const REWARDED_ALL_MILESTONES = SAMPLE_ALL_MILESTONES.map((milestone, index) => ({
   ...milestone,
   status: index < 3 ? ('unlocked' as const) : index === 3 ? ('next' as const) : ('locked' as const)
}));

// Emma's video demo: two loans funded, so "post a request" and "get funded" are done.
const DEMO_ALL_MILESTONES = SAMPLE_ALL_MILESTONES.map((milestone, index) => ({
   ...milestone,
   status: index < 2 ? ('unlocked' as const) : index === 2 ? ('next' as const) : ('locked' as const)
}));

const SAMPLE_BASE: Omit<
   DashboardV2Model,
   'isVerified' | 'pandesal' | 'mood' | 'creditLevel' | 'creditLimit' | 'creditInUse' | 'creditHint' | 'dues' | 'summary' | 'hasOverdue'
> = {
   firstName: 'Jimmy',
   daysLive: 6,
   tier: 'rookie',
   showConnectWallet: true,
   showWithdraw: false,
   milestones: SAMPLE_MILESTONES,
   allMilestones: SAMPLE_ALL_MILESTONES,
   pandesalGoal: 50,
   referralCode: 'SDOIVU01381',
   rewards: EMPTY_REWARDS,
   insightsHref: '/dashboard'
};

export const SAMPLE_STATES: Record<Exclude<DashboardV2PreviewState, 'real'>, DashboardV2Model> = {
   unverified: {
      ...SAMPLE_BASE,
      isVerified: false,
      pandesal: 0,
      mood: 'waiting',
      creditLevel: 0,
      creditLimit: 0,
      creditInUse: 0,
      creditHint: { highlight: 'Verify', rest: ' to unlock your $15 loan' },
      summary: { repaymentsTotal: 0, active: 0, pending: 0, defaulted: 0 },
      dues: [],
      hasOverdue: false
   },
   verified: {
      ...SAMPLE_BASE,
      isVerified: true,
      pandesal: 30,
      mood: 'loan',
      creditLevel: 1,
      creditLimit: 15,
      creditInUse: 6.68,
      creditHint: { highlight: '$15', rest: ' full-limit loan unlocks LV.2' },
      summary: { repaymentsTotal: 1, active: 5, pending: 1.68, defaulted: 0 },
      dues: [
         // Not halfway yet: the reward line names the dates that count.
         {
            id: 'sample-due-1',
            amount: 5,
            daysRemaining: 5,
            deadline: sampleDeadline(5),
            rewardFrom: sampleDeadline(1),
            // A full-limit $15 loan in its last week: the "Your next loan" card shows "best days".
            fundedAt: sampleDeadline(-25),
            principal: 15,
            lenderName: 'Maricar Cruz',
            isOverdue: false
         },
         {
            id: 'sample-due-2',
            amount: 1.68,
            daysRemaining: 13,
            deadline: sampleDeadline(13),
            lenderName: 'Milagros Reyes',
            isOverdue: false
         }
      ],
      hasOverdue: false,
      // Not in the Figma: shows where the live dashboard's "Withdraw your USDC" button sits.
      showWithdraw: true,
      rewards: { ...EMPTY_REWARDS, streak: { current: 0, best: 0, nextStep: 1, toGo: 1, nextPhp: 50 } }
   },
   // Verified, nothing borrowed: the full line, "Nothing to pay" and "Request a loan".
   noLoan: {
      ...SAMPLE_BASE,
      isVerified: true,
      pandesal: 30,
      mood: 'repaid',
      creditLevel: 1,
      creditLimit: 15,
      creditInUse: 0,
      creditHint: { highlight: '$15', rest: ' full-limit loan unlocks LV.2' },
      summary: { repaymentsTotal: 1, active: 0, pending: 0, defaulted: 0 },
      dues: [],
      hasOverdue: false,
      rewards: { ...EMPTY_REWARDS, streak: { current: 0, best: 0, nextStep: 1, toGo: 1, nextPhp: 50 } }
   },
   defaulted: {
      ...SAMPLE_BASE,
      isVerified: true,
      pandesal: 30,
      mood: 'repaid',
      creditLevel: 1,
      creditLimit: 15,
      creditInUse: 9.68,
      creditHint: { highlight: '$15', rest: ' full-limit loan unlocks LV.2' },
      summary: { repaymentsTotal: 1, active: 5, pending: 1.68, defaulted: 3 },
      dues: [
         { id: 'sample-due-0', amount: 3, daysRemaining: -3, deadline: sampleDeadline(-3), lenderName: 'Maricar Cruz', isOverdue: true },
         { id: 'sample-due-1', amount: 5, daysRemaining: 5, deadline: sampleDeadline(5), lenderName: 'Maricar Cruz', isOverdue: false },
         {
            id: 'sample-due-2',
            amount: 1.68,
            daysRemaining: 13,
            deadline: sampleDeadline(13),
            lenderName: 'Milagros Reyes',
            isOverdue: false
         }
      ],
      hasOverdue: true
   },
   rewarded: {
      ...SAMPLE_BASE,
      isVerified: true,
      pandesal: 75,
      tier: 'rising',
      mood: 'repaid',
      creditLevel: 2,
      creditLimit: 20,
      creditInUse: 0,
      creditHint: { highlight: '$20', rest: ' full-limit loan unlocks a $25 limit' },
      milestones: REWARDED_ALL_MILESTONES.slice(0, 3),
      allMilestones: REWARDED_ALL_MILESTONES,
      summary: { repaymentsTotal: 18, active: 0, pending: 0, defaulted: 0 },
      dues: [],
      hasOverdue: false,
      rewards: {
         invitedCount: 2,
         qualifiedCount: 1,
         wasReferred: false,
         streak: { current: 2, best: 2, nextStep: 3, toGo: 1, nextPhp: 50 },
         claimable: [
            { reward: 'first_on_time_repayment', friendReferralId: null, amountPhp: 50 },
            { reward: 'referral_inviter', friendReferralId: 'sample-referral-1', amountPhp: 100 },
            { reward: 'tier_rising', friendReferralId: null, amountPhp: 50 }
         ],
         claims: []
      }
   },
   // Not in the Figma: the same borrower after their food voucher was sent — the "Your Moo-meal is
   // here!" card with how-to steps.
   get voucherSent(): DashboardV2Model {
      return {
         ...SAMPLE_STATES.rewarded,
         rewards: {
            ...SAMPLE_STATES.rewarded.rewards,
            claimable: [],
            claims: [
               {
                  id: 'sample-claim-1',
                  reward: 'first_on_time_repayment',
                  friendReferralId: null,
                  status: 'sent',
                  brand: 'food',
                  amountPhp: 50,
                  sentAt: '2026-10-28T02:00:00Z',
                  receivedAt: null,
                  receiptIssueAt: null,
                  links: ['https://plum.gift/sample']
               }
            ]
         }
      };
   },
   // The same voucher after they tapped "Didn't get it": how to message us on Messenger.
   get voucherMissing(): DashboardV2Model {
      const sent = SAMPLE_STATES.voucherSent;
      return {
         ...sent,
         rewards: { ...sent.rewards, claims: sent.rewards.claims.map((claim) => ({ ...claim, receiptIssueAt: '2026-10-29T02:00:00Z' })) }
      };
   },
   // Not in the Figma: Emma's video demo (moodeng.app/borrower-demo) — a borrower with two active
   // loans, $15 and $20, both on time.
   demo: {
      ...SAMPLE_BASE,
      isVerified: true,
      showConnectWallet: false,
      showWithdraw: true,
      pandesal: 45,
      mood: 'loan',
      milestones: DEMO_ALL_MILESTONES.slice(0, 3),
      allMilestones: DEMO_ALL_MILESTONES,
      creditLevel: 3,
      creditLimit: 35,
      creditInUse: 35,
      creditHint: { highlight: '$35', rest: ' full-limit loan unlocks a $45 limit' },
      summary: { repaymentsTotal: 0, active: 35, pending: 0, defaulted: 0 },
      dues: [
         { id: 'demo-due-1', amount: 15, daysRemaining: 4, deadline: sampleDeadline(4), lenderName: 'Maricar Cruz', isOverdue: false },
         { id: 'demo-due-2', amount: 20, daysRemaining: 11, deadline: sampleDeadline(11), lenderName: 'Milagros Reyes', isOverdue: false }
      ],
      hasOverdue: false
   }
};
