import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { LocalizationProvider } from '@/i18n';
import { screenCoverage } from '@/i18n/coverage/fil';
import { EMPTY_REWARDS, isValidInviteCode, normalizeInviteCode, parseMyRewards } from '@/lib/friendReferrals';
import { type Loan, LoanStatus, RepaymentStatus } from '@/types/loanTypes';
import DashboardV2Hero from '@/views/dashboard-v2/components/DashboardV2Hero';
import { MilestonePopup } from '@/views/dashboard-v2/components/DashboardV2Popups';
import {
   LoanSummarySection,
   MilestonesSection,
   RewardsWaitingCard,
   UpcomingDuesSection,
   VoucherFollowUpCard
} from '@/views/dashboard-v2/components/DashboardV2Sections';
import {
   buildInviteLink,
   getCreditLevelProgress,
   getMoodengMood,
   getMoodengTier,
   getNextTierGoal,
   getVoucherFollowUp,
   getVoucherState,
   OWN_VOUCHER,
   REFERRAL_VOUCHERS,
   toDashboardV2MilestoneList,
   toDashboardV2Milestones
} from '@/views/dashboard-v2/dashboardV2Model';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import { voucherMissingMessage } from '@/views/dashboard-v2/voucherMissingMessage';
import type { DashboardMilestone } from '@/views/dashboard/dashboardHelpers';

const buildPaidLoan = (overrides: Partial<Loan>): Loan => ({
   id: 'loan',
   trackingId: 'loan',
   borrowerUser: 'borrower',
   lenderUser: 'lender',
   borrowerWallet: '0x1',
   lenderWallet: '0x2',
   loanAmount: 15,
   repaidAmount: 18,
   totalRepaymentAmount: 18,
   reason: 'test',
   loanStatus: LoanStatus.LENT,
   repaymentStatus: RepaymentStatus.PAID,
   dueDate: '2026-05-20T00:00:00.000Z',
   coin: 'USDC',
   hash: [],
   createdAt: '2026-05-10T00:00:00.000Z',
   updatedAt: '2026-05-18T00:00:00.000Z',
   ...overrides
});

const buildMilestone = (id: string, status: DashboardMilestone['status'], points: number): DashboardMilestone => ({
   id,
   pointSourceId: id,
   title: id,
   description: '',
   status,
   eyebrow: '',
   outcome: '',
   benefit: '',
   points,
   actionTo: '/request-board'
});

describe('dashboard v2 Moodeng tiers', () => {
   it('maps pandesal (trust points) to the design tiers', () => {
      expect(getMoodengTier(0)).toBe('rookie');
      expect(getMoodengTier(59)).toBe('rookie');
      expect(getMoodengTier(60)).toBe('rising');
      expect(getMoodengTier(200)).toBe('prime');
      expect(getMoodengTier(399)).toBe('prime');
      expect(getMoodengTier(400)).toBe('apex');
      expect(getMoodengTier(1200)).toBe('apex');
   });

   it('picks the Moodeng mood from verification and loan state', () => {
      expect(getMoodengMood({ isVerified: true, hasUnpaidFundedLoan: true, hasRepaidLoan: false, hasOverdueLoan: true })).toBe('waiting');
      expect(getMoodengMood({ isVerified: false, hasUnpaidFundedLoan: true, hasRepaidLoan: true })).toBe('waiting');
      expect(getMoodengMood({ isVerified: true, hasUnpaidFundedLoan: true, hasRepaidLoan: true })).toBe('loan');
      expect(getMoodengMood({ isVerified: true, hasUnpaidFundedLoan: false, hasRepaidLoan: true })).toBe('repaid');
      expect(getMoodengMood({ isVerified: true, hasUnpaidFundedLoan: false, hasRepaidLoan: false })).toBe('waiting');
   });
});

describe('dashboard v2 credit level progress', () => {
   it('asks unverified borrowers to verify: "$15" while the ladder gate is closed (staging), "first loan" once open', () => {
      expect(getCreditLevelProgress({ creditLimit: 15, isVerified: false, loans: [] })).toEqual({
         level: 0,
         progress: 0,
         hint: { highlight: 'Verify', rest: ' to unlock your $15 loan' }
      });
      expect(getCreditLevelProgress({ creditLimit: 15, isVerified: false, loans: [], ladderLive: true })).toEqual({
         level: 0,
         progress: 0,
         hint: { highlight: 'Verify', rest: ' to unlock your first loan' }
      });
   });

   it('asks for a full-limit loan when none is open', () => {
      const result = getCreditLevelProgress({ creditLimit: 15, isVerified: true, loans: [] });
      expect(result.level).toBe(1);
      expect(result.progress).toBe(0);
      expect(result.hint).toEqual({ highlight: '$15', rest: ' full-limit loan unlocks a $25 limit' });
   });

   it('ignores repaid trust-building loans however much they add up to', () => {
      // $20 limit, repaid $15 + $17 — still needs a full $20 loan.
      const loans = [buildPaidLoan({ id: 'a', loanAmount: 15 }), buildPaidLoan({ id: 'b', loanAmount: 17 })];
      expect(getCreditLevelProgress({ creditLimit: 20, isVerified: true, loans }).hint).toEqual({
         highlight: '$20',
         rest: ' full-limit loan unlocks a $25 limit'
      });
   });

   it('shows what is left to repay on an open full-limit loan', () => {
      const loans = [
         buildPaidLoan({ id: 'open', loanAmount: 20, repaidAmount: 12, totalRepaymentAmount: 24, repaymentStatus: RepaymentStatus.PARTIAL })
      ];
      const result = getCreditLevelProgress({ creditLimit: 20, isVerified: true, loans });
      expect(result.level).toBe(2);
      expect(result.progress).toBeCloseTo(0.5);
      expect(result.hint).toEqual({ highlight: '$12.00', rest: ' left to repay for a $25 limit' });
   });

   it('does not treat an open trust-building loan as progress', () => {
      const loans = [buildPaidLoan({ id: 'small', loanAmount: 10, repaidAmount: 0, repaymentStatus: RepaymentStatus.UNPAID })];
      expect(getCreditLevelProgress({ creditLimit: 20, isVerified: true, loans }).hint.rest).toBe(' full-limit loan unlocks a $25 limit');
   });

   it('handles the top level', () => {
      expect(getCreditLevelProgress({ creditLimit: 135, isVerified: true, loans: [] }).hint.highlight).toBe('Top');
   });
});

describe('dashboard v2 milestones', () => {
   it('shows the three design milestones and skips verification', () => {
      const milestones = toDashboardV2Milestones([
         buildMilestone('verify-identity', 'next', 30),
         buildMilestone('first-loan-request', 'locked', 10),
         buildMilestone('first-funded-loan', 'locked', 15),
         buildMilestone('first-on-time-repayment', 'locked', 20),
         buildMilestone('two-on-time-streak', 'locked', 25)
      ]);

      expect(milestones.map((milestone) => [milestone.id, milestone.status, milestone.reward])).toEqual([
         ['first-loan-request', 'next', '+10 Pandesal'],
         ['first-funded-loan', 'locked', '+15 Pandesal'],
         ['first-on-time-repayment', 'locked', '₱50 food voucher']
      ]);
   });

   it('keeps completed milestones and moves "next" to the first open one', () => {
      const milestones = toDashboardV2Milestones([
         buildMilestone('first-loan-request', 'unlocked', 10),
         buildMilestone('first-funded-loan', 'unlocked', 15),
         buildMilestone('first-on-time-repayment', 'locked', 20)
      ]);

      expect(milestones.map((milestone) => milestone.status)).toEqual(['unlocked', 'unlocked', 'next']);
   });
});

describe('dashboard v2 sample states render', () => {
   // Dashboard sections now read the active language (useLocalization), so render them inside the
   // same provider the app uses. The test browser reports English, so the copy asserted below is English.
   const render = (element: ReturnType<typeof createElement>) =>
      renderToStaticMarkup(createElement(LocalizationProvider, null, createElement(MemoryRouter, null, element)));

   it('renders the hero for each design state', () => {
      const unverifiedHero = render(createElement(DashboardV2Hero, { model: SAMPLE_STATES.unverified, showRealAvatar: false }));
      expect(unverifiedHero).toContain('First loan');
      // Gate closed (the default): today's copy, word for word (switches-off review V3).
      expect(unverifiedHero).toContain(' to unlock your $15 loan');
      expect(unverifiedHero).toContain('Get verified to unlock your first $15 loan.');
      const openHero = render(createElement(DashboardV2Hero, { model: SAMPLE_STATES.unverified, showRealAvatar: false, ladderLive: true }));
      expect(openHero).toContain('Get verified to unlock your first loan.');
      // Verified: the top-right shows borrowing room ($15 limit − $6.68 in use).
      const verifiedHero = render(createElement(DashboardV2Hero, { model: SAMPLE_STATES.verified, showRealAvatar: false }));
      expect(verifiedHero).toContain('$8.32');
      expect(verifiedHero).toContain(' of $15 left');
   });

   it('renders the overdue row with Pay Now and empty dues copy', () => {
      expect(render(createElement(UpcomingDuesSection, { model: SAMPLE_STATES.defaulted }))).toContain('Pay Now');
      expect(render(createElement(UpcomingDuesSection, { model: SAMPLE_STATES.unverified }))).toContain('No Active Loans');
   });

   it('renders milestones and loan summary values', () => {
      expect(
         render(
            createElement(MilestonesSection, {
               model: SAMPLE_STATES.verified,
               allMilestonesHref: '/x',
               onGet: () => undefined,
               onClaim: () => undefined
            })
         )
      ).toContain('Post your first loan request');
      expect(render(createElement(LoanSummarySection, { model: SAMPLE_STATES.defaulted }))).toContain('3.00');
   });

   it('shows how to use a sent voucher, then asks if it worked', () => {
      const claim = SAMPLE_STATES.voucherSent.rewards.claims[0];
      const food = render(createElement(VoucherFollowUpCard, { claim, onAnswer: () => undefined }));
      expect(food).toContain('Your Moo-meal is here!');
      expect(food).toContain('How to use it');
      expect(food).toContain('Show the code at the counter. Enjoy!');
      expect(food).toContain('Open my voucher');
      expect(food).toContain('I got it ✅');

      const grab = render(
         createElement(VoucherFollowUpCard, { claim: { ...claim, brand: 'grabmart' as const }, onAnswer: () => undefined })
      );
      expect(grab).toContain('Open the Grab app and go to Mart.');
      expect(grab).not.toContain('Show the code at the counter');

      // A Giftaway eGift (gft.ph): show-the-code steps, and Grab gets a link, not a code to copy.
      const giftaway = render(
         createElement(VoucherFollowUpCard, { claim: { ...claim, links: ['https://gft.ph/abc'] }, onAnswer: () => undefined })
      );
      expect(giftaway).toContain('Burger King');
      expect(giftaway).not.toContain('Collect the voucher');
      const giftawayGrab = render(
         createElement(VoucherFollowUpCard, {
            claim: { ...claim, brand: 'grabmart' as const, links: ['https://gft.ph/g'] },
            onAnswer: () => undefined
         })
      );
      expect(giftawayGrab).toContain('Save the voucher in your Grab app on your phone.');
      expect(giftawayGrab).toContain('Open my voucher');
      expect(giftawayGrab).not.toContain('Show my GrabMart code');

      // Once confirmed, the steps go away.
      const enjoyed = render(
         createElement(VoucherFollowUpCard, { claim: { ...claim, receivedAt: new Date().toISOString() }, onAnswer: () => undefined })
      );
      expect(enjoyed).toContain('Enjoy your Moo-meal!');
      expect(enjoyed).not.toContain('How to use it');
   });

   it('tells them how to message us when a voucher did not arrive', () => {
      const claim = SAMPLE_STATES.voucherSent.rewards.claims[0];
      const missing = render(
         createElement(VoucherFollowUpCard, { claim: { ...claim, receiptIssueAt: new Date().toISOString() }, onAnswer: () => undefined })
      );
      expect(missing).toContain('Didn&#x27;t get it? Message us');
      expect(missing).toContain('Copy &amp; message us on Messenger');
      expect(missing).toContain(`Voucher ID: ${claim.id.slice(0, 8).toUpperCase()}`);
      expect(missing).not.toContain('href="/help"');

      // Still being prepared: just a small link until they open it.
      const cooking = render(
         createElement(VoucherFollowUpCard, { claim: { ...claim, status: 'pending' as const }, onAnswer: () => undefined })
      );
      expect(cooking).toContain('Not here after a day? Message us');
      expect(cooking).not.toContain('Copy &amp; message us');

      expect(voucherMissingMessage({ ...claim, status: 'pending' as const })).toContain("hasn't arrived yet");
      for (const phrase of ["Didn't get it? Message us", 'Copy & message us on Messenger', 'Not here after a day? Message us']) {
         expect(screenCoverage[phrase]).toBeTruthy();
      }
   });

   it('shows every waiting reward with how to claim', () => {
      const card = render(
         createElement(RewardsWaitingCard, { claimable: SAMPLE_STATES.rewarded.rewards.claimable, onClaim: () => undefined })
      );
      expect(card.replace(/<!-- -->/g, '')).toContain('You have ₱200 in rewards!');
      expect(card).toContain('food vouchers are waiting for you');
      expect(card).toContain('How to claim');
      expect(card).toContain('Claim my reward');
      expect(card).toContain('Claim them one at a time.');
      const one = render(
         createElement(RewardsWaitingCard, { claimable: SAMPLE_STATES.rewarded.rewards.claimable.slice(0, 1), onClaim: () => undefined })
      );
      expect(one).toContain('food voucher is waiting for you');
      expect(one).not.toContain('one at a time');
   });

   it('has Filipino copy for every voucher how-to line', () => {
      for (const phrase of [
         'Your Moo-meal is here!',
         'How to use it',
         'Tap "Open my voucher" below.',
         'Pick Jollibee, Chowking, Greenwich, Mang Inasal or Red Ribbon, then tap "Collect the voucher".',
         'If it asks, enter your phone or email and the one-time code they send you.',
         'Your code shows up. Tap "Send me a copy" to keep it.',
         'Show the code at the counter. Enjoy!',
         'Tap "Show my GrabMart code" below, then Copy.',
         'Open the Grab app and go to Mart.',
         'Use the code at checkout. Your email has the exact steps.',
         'Did it work?',
         'Tap "Open my voucher" below. It was also sent to your phone or email.',
         'Show the code to the cashier at any Jollibee, Chowking, Mang Inasal, Greenwich, Red Ribbon, Burger King, Yoshinoya or Panda Express.',
         'Enjoy! Use it all in one order.',
         'Save the voucher in your Grab app on your phone.',
         'Use it on GrabMart, GrabFood or GrabCar, all in one order.',
         'You have ₱',
         'in rewards!',
         'How to claim',
         'Tap "Claim my reward" below.',
         'Pick your treat: Jollibee & more, or GrabMart.',
         'We send the voucher to your email and Messenger. Show the code at the store.',
         'Claim my reward'
      ]) {
         expect(screenCoverage[phrase], phrase).toBeTruthy();
      }
   });
});

describe('dashboard v2 all milestones', () => {
   it('lists every borrower milestone except verification, with the top reward flagged', () => {
      const list = toDashboardV2MilestoneList([
         buildMilestone('verify-identity', 'unlocked', 10),
         buildMilestone('first-loan-request', 'unlocked', 10),
         buildMilestone('first-funded-loan', 'locked', 15),
         buildMilestone('trusted-borrower-candidate', 'locked', 75)
      ]);

      expect(list.map((milestone) => [milestone.id, milestone.status, milestone.points, milestone.isTopReward])).toEqual([
         ['first-loan-request', 'unlocked', 10, false],
         ['first-funded-loan', 'next', 15, false],
         ['trusted-borrower-candidate', 'locked', 75, true]
      ]);
      expect(list[2].title).toBe('Become a trusted borrower');
   });

   it('sets the feeding goal to the next Moodeng tier', () => {
      expect(getNextTierGoal(10)).toBe(60);
      expect(getNextTierGoal(60)).toBe(200);
      expect(getNextTierGoal(400)).toBeNull();
   });

   it('builds an encoded invite link', () => {
      expect(buildInviteLink('maria cruz', 'https://moodeng.app')).toBe('https://moodeng.app/invite/maria%20cruz');
      expect(buildInviteLink('ABCDEF12345', 'null')).toBe('https://moodeng.app/invite/ABCDEF12345');
   });

   it('renders the milestone popup reward and call to action', () => {
      const milestone = SAMPLE_STATES.verified.milestones[0];
      const html = renderToStaticMarkup(
         createElement(
            MemoryRouter,
            null,
            createElement(MilestonePopup, { milestone, isVerified: true, onClose: () => undefined, onVerify: () => undefined })
         )
      );
      expect(html).toContain('Feed Moodeng to level up.');
      expect(html).toContain('Request Loan &amp; Feed Moodeng');
   });
});

describe('friend referrals client', () => {
   it('validates and normalizes invite codes', () => {
      expect(isValidInviteCode(' sdoivu01381 ')).toBe(true);
      expect(normalizeInviteCode(' sdoivu01381 ')).toBe('SDOIVU01381');
      expect(isValidInviteCode('BOOST5')).toBe(false);
   });

   it('parses get_my_rewards() defensively', () => {
      expect(parseMyRewards(null)).toEqual(EMPTY_REWARDS);
      const parsed = parseMyRewards({
         invitedCount: '2',
         qualifiedCount: 1,
         wasReferred: true,
         claimable: [{ reward: 'referral_inviter', friendReferralId: 'r1', amountPhp: '100' }],
         claims: [
            {
               id: 'c1',
               reward: 'first_on_time_repayment',
               friendReferralId: null,
               status: 'pending',
               brand: 'food' as const,
               amountPhp: 50,
               sentAt: null,
               receivedAt: null,
               receiptIssueAt: null,
               links: []
            }
         ]
      });
      expect(parsed.invitedCount).toBe(2);
      expect(parsed.claimable[0]).toEqual({ reward: 'referral_inviter', friendReferralId: 'r1', amountPhp: 100 });
      expect(parsed.claims[0].status).toBe('pending');
   });

   it('reports voucher state from the server data', () => {
      const rewards = parseMyRewards({
         claimable: [{ reward: 'referral_inviter', friendReferralId: 'r1', amountPhp: 100 }],
         claims: [
            {
               id: 'c1',
               reward: 'first_on_time_repayment',
               friendReferralId: null,
               status: 'sent',
               brand: 'food' as const,
               amountPhp: 50,
               sentAt: null,
               receivedAt: null,
               receiptIssueAt: null,
               links: []
            }
         ]
      });
      expect(getVoucherState(rewards, OWN_VOUCHER).state).toBe('sent');
      expect(getVoucherState(rewards, REFERRAL_VOUCHERS)).toEqual({
         state: 'claimable',
         voucher: { reward: 'referral_inviter', friendReferralId: 'r1', amountPhp: 100 }
      });
      expect(getVoucherState(EMPTY_REWARDS, OWN_VOUCHER).state).toBe('none');
   });

   it('asks "did it arrive?" for a week after sending, then drops the card', () => {
      const now = Date.parse('2026-12-10T09:00:00Z');
      const base = {
         id: 'c1',
         reward: 'first_on_time_repayment',
         friendReferralId: null,
         status: 'sent',
         brand: 'food',
         amountPhp: 50,
         sentAt: null,
         receivedAt: null,
         receiptIssueAt: null,
         links: []
      };
      const claim = (over: Record<string, unknown>) => parseMyRewards({ claims: [{ ...base, ...over }] });
      // Sent 2 days ago, not confirmed: still asked.
      expect(getVoucherFollowUp(claim({ sentAt: '2026-12-08T09:00:00Z' }), now)?.id).toBe('c1');
      // Sent in November, never confirmed: no card (vouchers ended 2026-12-03).
      expect(getVoucherFollowUp(claim({ sentAt: '2026-11-12T09:30:13Z' }), now)).toBeNull();
      // Sent with no send time on record: no card.
      expect(getVoucherFollowUp(claim({}), now)).toBeNull();
      // Old voucher confirmed today: the thank-you card shows for 3 days, then goes.
      expect(getVoucherFollowUp(claim({ sentAt: '2026-11-12T09:30:13Z', receivedAt: '2026-12-10T08:00:00Z' }), now)?.id).toBe('c1');
      expect(getVoucherFollowUp(claim({ sentAt: '2026-11-12T09:30:13Z', receivedAt: '2026-12-01T08:00:00Z' }), now)).toBeNull();
      // Being prepared: always shown. Rejected: never.
      expect(getVoucherFollowUp(claim({ status: 'pending' }), now)?.id).toBe('c1');
      expect(getVoucherFollowUp(claim({ status: 'rejected' }), now)).toBeNull();
      // The preview sample still shows its card.
      expect(getVoucherFollowUp(SAMPLE_STATES.voucherSent.rewards)).not.toBeNull();
   });
});
