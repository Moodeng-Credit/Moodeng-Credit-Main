import { createElement, createRef, type ReactNode } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { formatDate } from '@/utils/dateFormatters';

import { countsFromAt, evaluateCreditProgression, getFullLimitLoans, isRepaidOnTime, isTooEarlyRepay } from '@/lib/creditLeveling';
import type { User } from '@/types/authTypes';
import type { Loan } from '@/types/loanTypes';
import LoanRequestModal from '@/views/dashboard/components/LoanRequestModal';
import { buildCreditLevels } from '@/views/profile/components/tabs/useDashboardData';
import { buildBorrowerTimelineEvents } from '@/views/user-profile/ProgressHistory';
import { EARLY_RULE_ALL_FROM as EARLY_RULE_ALL_FROM_APP, earlyRuleCutover as earlyRuleCutoverApp } from '@/lib/creditLeveling';
import {
   EARLY_RULE_ALL_FROM as EARLY_RULE_ALL_FROM_SERVER,
   earlyRuleCutover as earlyRuleCutoverServer
} from '../../supabase/functions/_shared/creditAndPoints.ts';

// These tests pin the growth rules from BEFORE the early-rule-for-all cutover (migration 20261202080000,
// EARLY_RULE_ALL_FROM): their repayments are dated after it, so it is switched off for this file, as clearing
// the server's setting would. src/test/earlyRepayPlay.test.ts tests the cutover itself.
beforeAll(() => {
   earlyRuleCutoverApp.at = Infinity;
   earlyRuleCutoverServer.at = Infinity;
});
afterAll(() => {
   earlyRuleCutoverApp.at = EARLY_RULE_ALL_FROM_APP;
   earlyRuleCutoverServer.at = EARLY_RULE_ALL_FROM_SERVER;
});

// Push reminders need a real browser; in tests the device "can't do push", so the step doesn't require it.
// The pre-KYC gate reads its RPC through react-query; these tests cover borrowers it doesn't hold.
vi.mock('@/hooks/usePreKycGate', () => ({
   PRE_KYC_CONNECT_PATH: '/onboarding/connect',
   JOURNEY_V2_PATH: '/onboarding/verify',
   needsJourneyV2: () => false,
   needsPrescreen: () => false,
   PRESCREEN_PATH: '/screen',
   fetchPrescreenPath: async () => ({ on_path: false }),
   readPrescreenPath: async () => ({ on_path: false }),
   usePreKycGate: () => ({ isGated: false, isLoading: false, v2: null, prescreen: null })
}));

// Wallet last switch (react-query, no provider here): off, so the wallet-first rules below still hold.
vi.mock('@/hooks/useWalletLast', () => ({
   fetchWalletLast: async () => false,
   useWalletLast: () => ({ walletLast: false, isLoading: false })
}));

// Proof-of-income steps: none in these tests (and no QueryClientProvider to fetch them with).
vi.mock('@/hooks/useIncomeDocRequirement', () => ({
   useIncomeDocFacts: () => ({ steps: [], doc: null, lastFundedAt: null })
}));
// "Before you send: show your income": never asked in these tests (it fetches through React Query).
vi.mock('@/hooks/useIncomeAsk', () => ({
   useIncomeAsk: () => ({ dashboard: false, loanRequest: false, reason: 'signed_out' })
}));
// "Which do you use most?" (second_contact_question switch): not asked here, for the same reason as below.
vi.mock('@/hooks/useSecondContactAsk', () => ({ useSecondContactAsk: () => false }));
// Surprise video questions (video_questions switch): none due in these tests (it fetches through React Query).
vi.mock('@/hooks/useVideoQuestions', () => ({
   useVideoQuestions: () => ({ due: false, isLoading: false, markDone: () => undefined })
}));
vi.mock('@/hooks/usePushNotifications', () => ({
   usePushNotifications: () => ({
      isSupported: false,
      permission: 'unsupported',
      isSubscribed: false,
      isBusy: false,
      enable: async () => 'unsupported',
      disable: async () => undefined
   })
}));

vi.mock('@/components/worldId/WorldIDVerification', () => ({
   default: ({ children }: { children: ({ open }: { open: () => void }) => ReactNode }) =>
      children({
         open: () => undefined
      })
}));

vi.mock('react-router-dom', async () => {
   const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');

   return {
      ...actual,
      useNavigate: () => vi.fn()
   };
});

vi.mock('react-redux', async () => {
   const actual = await vi.importActual<typeof import('react-redux')>('react-redux');
   return {
      ...actual,
      useDispatch: () => vi.fn(),
      useSelector: () => undefined
   };
});

vi.mock('@/components/ToastSystem/hooks/useToast', () => ({
   useToast: () => ({
      showToast: vi.fn(),
      showToastByConfig: vi.fn(),
      removeToast: vi.fn(),
      clearAllToasts: vi.fn()
   }),
   default: () => ({
      showToast: vi.fn(),
      showToastByConfig: vi.fn(),
      removeToast: vi.fn(),
      clearAllToasts: vi.fn()
   })
}));

const baseUser: User = {
   id: 'user-1',
   username: 'moodeng',
   email: 'user@moodeng.xyz',
   isWorldId: 'ACTIVE',
   mal: 1,
   nal: 0,
   cs: 15,
   // Track B (joined after October 2026); Track A tests set an earlier createdAt.
   createdAt: '2026-11-01T00:00:00.000Z',
   updatedAt: '2025-01-02T00:00:00.000Z'
};

const createLoan = (overrides: Partial<Loan>): Loan => ({
   id: 'loan-1',
   trackingId: 'TRACK-1',
   borrowerUser: 'user-1',
   lenderUser: 'lender-1',
   loanAmount: 15,
   repaidAmount: 15,
   totalRepaymentAmount: 15,
   reason: 'Test',
   loanStatus: 'Lent',
   repaymentStatus: 'Paid',
   dueDate: '2025-02-01T00:00:00.000Z',
   coin: 'USDC',
   hash: [],
   createdAt: '2025-01-10T00:00:00.000Z',
   updatedAt: '2025-01-20T00:00:00.000Z',
   ...overrides
});

describe('Credit leveling logic', () => {
   it('increments limit after on-time full repayment at the current limit', () => {
      const evaluation = evaluateCreditProgression({
         currentLimit: 15,
         isVerified: true,
         repaidAmount: 25,
         totalRepaymentAmount: 25,
         loanAmount: 15,
         dueDate: '2025-02-01T00:00:00.000Z',
         paidAt: '2025-01-31T00:00:00.000Z'
      });

      expect(evaluation.shouldLevelUp).toBe(true);
      expect(evaluation.nextLimit).toBe(25);
   });

   it('progresses $10 a level', () => {
      const evaluation = evaluateCreditProgression({
         currentLimit: 25,
         isVerified: true,
         repaidAmount: 30,
         totalRepaymentAmount: 30,
         loanAmount: 25,
         dueDate: '2025-02-01T00:00:00.000Z',
         paidAt: '2025-01-31T00:00:00.000Z'
      });

      expect(evaluation.shouldLevelUp).toBe(true);
      expect(evaluation.nextLimit).toBe(35);
   });

   it('moves an old-ladder limit to the next new level ($20 → $25)', () => {
      const evaluation = evaluateCreditProgression({
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 25,
         totalRepaymentAmount: 25,
         loanAmount: 20,
         dueDate: '2026-12-01T00:00:00.000Z',
         paidAt: '2026-11-30T00:00:00.000Z',
         fundedAt: '2026-11-20T00:00:00.000Z'
      });

      expect(evaluation.nextLimit).toBe(25);
   });

   it('plain +$10 for everyone who is not legacy, even for a loan funded before the Nov 14 switch ($20 → $25); legacy keeps $20 → $40', () => {
      const input = {
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 25,
         totalRepaymentAmount: 25,
         loanAmount: 20,
         dueDate: '2026-12-01T00:00:00.000Z',
         paidAt: '2026-11-30T00:00:00.000Z',
         fundedAt: '2026-11-10T00:00:00.000Z'
      };

      expect(evaluateCreditProgression({ ...input, joinedAt: '2026-09-01T00:00:00.000Z' })).toMatchObject({
         shouldLevelUp: true,
         nextLimit: 25
      });
      expect(evaluateCreditProgression({ ...input, joinedAt: '2026-10-05T00:00:00.000Z' })).toMatchObject({
         shouldLevelUp: true,
         nextLimit: 25
      });
      expect(evaluateCreditProgression({ ...input, joinedAt: '2026-08-15T00:00:00.000Z' })).toMatchObject({
         shouldLevelUp: true,
         nextLimit: 40
      });
      // Funded after the switch, Track B: the new ladder.
      expect(
         evaluateCreditProgression({ ...input, fundedAt: '2026-11-15T00:00:00.000Z', joinedAt: '2026-10-05T00:00:00.000Z' })
      ).toMatchObject({ shouldLevelUp: true, nextLimit: 25 });
   });

   it('stops at the top limit', () => {
      const evaluation = evaluateCreditProgression({
         currentLimit: 135,
         isVerified: true,
         repaidAmount: 150,
         totalRepaymentAmount: 150,
         loanAmount: 135,
         dueDate: '2026-12-01T00:00:00.000Z',
         paidAt: '2026-11-30T00:00:00.000Z'
      });

      expect(evaluation.shouldLevelUp).toBe(false);
      expect(evaluation.nextLimit).toBe(135);
   });

   it('does NOT level up a full-limit loan that was repaid late (on time is required since 2026-11-30); only a legacy borrower still does', async () => {
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      const late = {
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 25,
         totalRepaymentAmount: 25,
         loanAmount: 20,
         dueDate: '2025-02-01T00:00:00.000Z',
         paidAt: '2025-02-03T00:00:00.000Z'
      };
      for (const evaluate of [evaluateCreditProgression, server.evaluateCreditProgression]) {
         // No join date known, joined on the cut-off day, joined in October or November 2026: not legacy.
         for (const joinedAt of [
            undefined,
            null,
            '2026-09-01T00:00:00+07:00',
            '2026-09-19T00:00:00Z',
            '2026-10-08T00:00:00Z',
            '2026-11-20T00:00:00Z'
         ]) {
            const evaluation = evaluate({ ...late, joinedAt });
            expect(evaluation.isLate, String(joinedAt)).toBe(true);
            expect(evaluation.shouldLevelUp, String(joinedAt)).toBe(false);
         }
         // A legacy borrower (joined before 2026-09-01 Bangkok) keeps the rule they had: lateness does not block.
         for (const joinedAt of ['2026-08-19T00:00:00Z', '2026-08-31T16:59:59Z', '2025-01-01T00:00:00Z']) {
            const evaluation = evaluate({ ...late, joinedAt });
            expect(evaluation.isLate, joinedAt).toBe(true);
            expect(evaluation.shouldLevelUp, joinedAt).toBe(true);
            expect(evaluation.nextLimit, joinedAt).toBe(40);
         }
         // D1 (owner, 2026-11-30): Indonesia (market 'ID') is exempt, whenever they joined: late still levels
         // up, by the +$10 step (the bigger old step stays with the join date). Any other market, or none
         // known, goes by the join date alone.
         for (const joinedAt of ['2026-09-19T00:00:00Z', '2026-10-15T00:00:00Z', '2026-11-20T00:00:00Z']) {
            const indonesia = evaluate({ ...late, joinedAt, market: 'ID' });
            expect(indonesia.isLate, joinedAt).toBe(true);
            expect(indonesia.shouldLevelUp, joinedAt).toBe(true);
            expect(indonesia.nextLimit, joinedAt).toBe(25);
            for (const market of [undefined, null, 'PH', 'id', '']) {
               expect(evaluate({ ...late, joinedAt, market }).shouldLevelUp, `${joinedAt} ${String(market)}`).toBe(false);
            }
         }
         expect(evaluate({ ...late, joinedAt: '2026-08-19T00:00:00Z', market: 'ID' })).toMatchObject({ shouldLevelUp: true, nextLimit: 40 });
         // The same loan paid on time levels everyone up.
         for (const joinedAt of [undefined, '2026-10-08T00:00:00Z', '2026-08-19T00:00:00Z']) {
            const onTime = evaluate({ ...late, paidAt: '2025-01-31T00:00:00.000Z', joinedAt });
            expect(onTime.isLate, String(joinedAt)).toBe(false);
            expect(onTime.shouldLevelUp, String(joinedAt)).toBe(true);
         }
      }
   });
   it('does not level up until the full-limit loan is fully repaid', () => {
      const evaluation = evaluateCreditProgression({
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 10,
         totalRepaymentAmount: 25,
         loanAmount: 20,
         dueDate: '2025-02-01T00:00:00.000Z',
         paidAt: '2025-01-31T00:00:00.000Z'
      });

      expect(evaluation.shouldLevelUp).toBe(false);
   });

   it('treats a repayment made on the due date itself as on time', () => {
      const evaluation = evaluateCreditProgression({
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 25,
         totalRepaymentAmount: 25,
         loanAmount: 20,
         // due at midnight UTC, repaid later the same day — must not be flagged late
         dueDate: '2025-02-01T00:00:00.000Z',
         paidAt: '2025-02-01T12:24:00.000Z'
      });

      expect(evaluation.isLate).toBe(false);
      expect(evaluation.shouldLevelUp).toBe(true);
   });

   it('does not level up a trust-building loan even when principal + interest reaches the limit', () => {
      // $20 limit, $17 requested, $20 repaid on time — still a trust-building loan.
      const evaluation = evaluateCreditProgression({
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 20,
         totalRepaymentAmount: 20,
         loanAmount: 17,
         dueDate: '2025-02-01T00:00:00.000Z',
         paidAt: '2025-01-31T00:00:00.000Z'
      });

      expect(evaluation.isFullyRepaid).toBe(true);
      expect(evaluation.shouldLevelUp).toBe(false);
   });

   it('levels up a request above the current limit', () => {
      const evaluation = evaluateCreditProgression({
         currentLimit: 35,
         isVerified: true,
         repaidAmount: 50,
         totalRepaymentAmount: 50,
         loanAmount: 40,
         dueDate: '2025-02-01T00:00:00.000Z',
         paidAt: '2025-01-31T00:00:00.000Z'
      });

      expect(evaluation.shouldLevelUp).toBe(true);
      expect(evaluation.nextLimit).toBe(45);
   });
});

describe('isRepaidOnTime', () => {
   it("is on time until the end of the due day on the borrower's clock (Manila by default)", () => {
      expect(isRepaidOnTime('2025-02-01T00:00:00.000Z', '2025-02-01T00:00:00.000Z')).toBe(true);
      // 11:59 PM Manila on Feb 1 = 15:59Z; midnight Manila = 16:00Z.
      expect(isRepaidOnTime('2025-02-01T15:59:59.000Z', '2025-02-01T00:00:00.000Z')).toBe(true);
      expect(isRepaidOnTime('2025-02-01T16:00:00.000Z', '2025-02-01T00:00:00.000Z')).toBe(false);
      expect(isRepaidOnTime('2025-01-31T12:00:00.000Z', '2025-02-01T00:00:00.000Z')).toBe(true);
   });

   it("uses the loan's own zone when it has one", () => {
      // Los Angeles: Feb 1 ends Feb 2 08:00Z (PST).
      expect(isRepaidOnTime('2025-02-02T07:59:00.000Z', '2025-02-01T00:00:00.000Z', 'America/Los_Angeles')).toBe(true);
      expect(isRepaidOnTime('2025-02-02T08:00:00.000Z', '2025-02-01T00:00:00.000Z', 'America/Los_Angeles')).toBe(false);
   });
});

describe('LoanRequestModal borrowing gate', () => {
   const sharedProps = {
      clickOutsideRef: createRef<HTMLDivElement>(),
      isOpen: true,
      onClose: () => undefined,
      loanAmount: '',
      setLoanAmount: () => undefined,
      totalRepaymentAmount: '',
      setTotalRepaymentAmount: () => undefined,
      reason: '',
      setReason: () => undefined,
      days: '',
      today: '2025-01-01',
      handleDays: () => undefined,
      handleSubmit: () => undefined,
      onReferralApplied: () => undefined,
      isSubmitting: false,
      availableCreditLimit: 0
   };

   it("locks the form for a borrower who hasn't finished onboarding (no wallet yet)", () => {
      const markup = renderToStaticMarkup(
         createElement(LoanRequestModal, {
            ...sharedProps,
            showVerify: true,
            user: { ...baseUser, isWorldId: 'INACTIVE' }
         })
      );

      // Their next onboarding step (step 1 of 3: wallet) on the card, and the fields shown locked.
      expect(markup).toContain('Step 1 of 3');
      expect(markup).toContain('Set up your wallet<span aria-hidden="true"> →</span>');
      expect(markup).toContain('inert=""');
      expect(markup).toContain('aria-label="Finish setting up first to request a loan"');
      // The submit button is deliberately NOT disabled — a dead button swallows the tap. It stays
      // live so it can answer with the reason, which sits in the blocker note it points at.
      expect(markup).toContain('aria-describedby="loan-verify-blocker"');
      expect(markup).not.toMatch(/type="submit"[^>]*disabled=""/);
   });

   const approvedUnverifiedUser = {
      ...baseUser,
      isWorldId: 'INACTIVE',
      walletAddress: '0x1111111111111111111111111111111111111111',
      loanAccessStatus: 'approved'
   } as User;

   it('lets a borrower through onboarding fill in the form, with the ID check as the last step', () => {
      const markup = renderToStaticMarkup(
         createElement(LoanRequestModal, {
            ...sharedProps,
            showVerify: true,
            canUseReferralBoost: false,
            user: approvedUnverifiedUser
         })
      );

      expect(markup).toContain('Last step: verify your ID');
      // The papers and the video questions come before it, so the form's own button does not promise the ID check yet.
      expect(markup).toContain('Make Your Request');
      expect(markup).toContain('When you send this, you&#x27;ll verify your ID');
      expect(markup).not.toContain('inert=""');
   });

   it('offers a code before the ID check, as a small link on the terms: the form opens on its first real card', () => {
      const markup = renderToStaticMarkup(
         createElement(LoanRequestModal, {
            ...sharedProps,
            showVerify: true,
            canUseReferralBoost: true,
            user: approvedUnverifiedUser
         })
      );

      expect(markup).toContain('Have an invite code?');
      expect(markup).toContain('Set your loan terms');
      expect(markup).not.toContain('Have a referral code?');
   });

   describe('borrower flow split (call/approval gate)', () => {
      const render = (user: User, loanFlow: 'open' | 'call' | 'approval') =>
         renderToStaticMarkup(
            createElement(LoanRequestModal, {
               ...sharedProps,
               showVerify: false,
               availableCreditLimit: 15,
               offersInviteCode: false,
               loanFlow,
               user
            })
         );

      it('sends a new borrower WITHOUT a referral to "Let\u2019s connect" in the call flow', () => {
         const markup = render({ ...baseUser, loanAccessStatus: 'none' }, 'call');
         expect(markup).toContain('Let&#x27;s connect');
         expect(markup).not.toContain('Set your loan terms');
      });

      it('also gates a new REFERRED borrower — their call is Emma\u2019s setup call — even in the approval flow', () => {
         for (const flow of ['call', 'approval'] as const) {
            const markup = render({ ...baseUser, loanAccessStatus: 'none', hasReferral: true }, flow);
            expect(markup).toContain('Let&#x27;s connect');
            expect(markup).toContain('call with Emma');
            expect(markup).not.toContain('Set your loan terms');
         }
      });

      it('does not put a waiting borrower back through the referral card', () => {
         const markup = renderToStaticMarkup(
            createElement(LoanRequestModal, {
               ...sharedProps,
               showVerify: false,
               availableCreditLimit: 15,
               canUseReferralBoost: true,
               offersInviteCode: true,
               loanFlow: 'call',
               user: { ...baseUser, loanAccessStatus: 'pending' }
            })
         );
         expect(markup).not.toContain('Have a referral code?');
         expect(markup).not.toContain('Have an invite code?');
         expect(markup).toContain('See you on the call');
      });

      it('shows the "see you on the call" card while an unreferred borrower waits', () => {
         const markup = render({ ...baseUser, loanAccessStatus: 'pending' }, 'call');
         expect(markup).toContain('See you on the call');
      });

      it('changes nothing in the open flow — no gate for anyone', () => {
         const markup = render({ ...baseUser, loanAccessStatus: 'none' }, 'open');
         expect(markup).toContain('Set your loan terms');
      });

      it('keeps today\u2019s open flow for referred borrowers: straight to the form, no call step', () => {
         const markup = render({ ...baseUser, loanAccessStatus: 'none', hasReferral: true }, 'open');
         expect(markup).toContain('Set your loan terms');
         // terms, bio1, bio2, job (no job saved yet), contacts
         expect(markup).toContain('Step 1 of 5');
      });

      it('skips the job and contact steps once the account has them (job, Messenger ID, WhatsApp)', () => {
         const markup = render(
            {
               ...baseUser,
               loanAccessStatus: 'none',
               hasReferral: true,
               incomeType: 'full-time',
               profession: 'call center agent',
               hasVerifiedContact: true,
               hasMessengerLink: true,
               whatsappVerified: true
            },
            'open'
         );
         expect(markup).toContain('Set your loan terms');
         expect(markup).not.toContain('Step 1 of');
      });

      it('asks for both lines when Messenger was only marked verified by hand (no Messenger ID)', () => {
         const markup = render(
            {
               ...baseUser,
               loanAccessStatus: 'none',
               hasReferral: true,
               incomeType: 'full-time',
               profession: 'call center agent',
               hasVerifiedContact: true,
               hasMessengerLink: false,
               whatsappVerified: false
            },
            'open'
         );
         expect(markup).toContain('Step 1 of 2');
      });

      // "Why now?" (switch why_now_card): off = the same form as always; on = the card first, no form yet.
      const repeatBorrower = {
         ...baseUser,
         loanAccessStatus: 'approved',
         incomeType: 'full-time',
         profession: 'call center agent',
         hasVerifiedContact: true,
         hasMessengerLink: true,
         whatsappVerified: true
      } as User;
      const renderWhyNow = (whyNowCard?: boolean) =>
         renderToStaticMarkup(
            createElement(LoanRequestModal, {
               ...sharedProps,
               showVerify: false,
               availableCreditLimit: 15,
               offersInviteCode: false,
               loanFlow: 'open',
               user: repeatBorrower,
               ...(whyNowCard === undefined ? {} : { whyNowCard })
            } as unknown as Parameters<typeof LoanRequestModal>[0])
         );

      it('why-now off (prop missing or false): identical markup, terms form, no card', () => {
         const before = renderWhyNow();
         expect(renderWhyNow(false)).toBe(before);
         expect(before).toContain('Set your loan terms');
         expect(before).toContain('id="reason"');
         expect(before).not.toContain('Why now?');
         expect(before).not.toContain('data-step="why-now"');
      });

      it('why-now on: the card comes first, before the reason step, with its own title', () => {
         const markup = renderWhyNow(true);
         expect(markup).toContain('data-step="why-now"');
         expect(markup).toContain('No wrong answers. It helps us say yes faster.');
         expect(markup).not.toContain('id="reason"');
         expect(markup).not.toContain('Set your loan terms');
      });

      it('why-now on but an Indonesia loan: never shown', () => {
         const markup = renderToStaticMarkup(
            createElement(LoanRequestModal, {
               ...sharedProps,
               showVerify: false,
               availableCreditLimit: 15,
               offersInviteCode: false,
               loanFlow: 'open',
               user: repeatBorrower,
               whyNowCard: true,
               idLoanRules: { amounts: [5, 10], maxTermDays: 14 }
            } as unknown as Parameters<typeof LoanRequestModal>[0])
         );
         expect(markup).not.toContain('data-step="why-now"');
      });

      it('lets an approved borrower apply without a referral', () => {
         const markup = render({ ...baseUser, loanAccessStatus: 'approved' }, 'call');
         expect(markup).toContain('Set your loan terms');
      });
   });

   it('uses the verified credit limit when showing the loan cap', () => {
      const markup = renderToStaticMarkup(
         createElement(LoanRequestModal, {
            ...sharedProps,
            showVerify: false,
            user: { ...baseUser, cs: 40 },
            availableCreditLimit: 40,
            offersInviteCode: false
         })
      );

      expect(markup).toContain('Limit: $40');
   });

   it('shows remaining available credit after the current limit is used', () => {
      const markup = renderToStaticMarkup(
         createElement(LoanRequestModal, {
            ...sharedProps,
            showVerify: false,
            user: { ...baseUser, cs: 20 },
            availableCreditLimit: 0,
            offersInviteCode: false
         })
      );

      expect(markup).toContain('Limit: $0');
   });
});

describe('Dashboard credit level carousel', () => {
   it('builds tiers for a new verified user with a $15 limit', () => {
      const tiers = buildCreditLevels({ user: baseUser, loans: [] });

      // The level they have plus the next two, never the whole ladder.
      expect(tiers.map((tier) => tier.amount)).toEqual([15, 25, 35]);
      expect(tiers[0].unlocked).toBe(true);
      expect(tiers[1].unlockRequirement).toBe('Borrow & repay the full $15 to unlock');
   });

   it('gate CLOSED (the default): the cards follow staging, a September joiner keeps the old ladder ($20 → $40 → $60)', () => {
      const user = { ...baseUser, cs: 20, createdAt: '2026-09-15T00:00:00+07:00' };
      expect(buildCreditLevels({ user, loans: [] }).map((tier) => tier.amount)).toEqual([15, 20, 40, 60]);
   });

   it('a September 2026 joiner sees plain +$10 like everyone: $20 → $25 → $35', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, cs: 20, createdAt: '2026-09-19T00:00:00.000Z' },
         loans: [createLoan({ loanAmount: 20, loanStatus: 'Lent', repaymentStatus: 'Unpaid', fundedAt: '2026-11-05T10:05:00Z' })]
      }, true);
      expect(tiers.map((tier) => tier.amount)).toEqual([15, 20, 25, 35]);
      expect(tiers.find((tier) => tier.amount === 25)?.unlockRequirement).toBe('Borrow & repay the full $20 to unlock');
   });

   it('a legacy borrower (joined before September 2026) sees the old ladder: $20 → $40 → $60', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, cs: 20, createdAt: '2026-08-19T00:00:00.000Z' },
         loans: [createLoan({ loanAmount: 20, loanStatus: 'Lent', repaymentStatus: 'Unpaid', fundedAt: '2026-11-05T10:05:00Z' })]
      });
      expect(tiers.map((tier) => tier.amount)).toEqual([15, 20, 40, 60]);
      expect(tiers.find((tier) => tier.amount === 40)?.unlockRequirement).toBe('Borrow & repay the full $20 to unlock');
   });

   it('Track B with an open $20 loan funded before the switch highlights $25 (no old $40 step any more)', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, cs: 20 },
         loans: [createLoan({ loanAmount: 20, loanStatus: 'Lent', repaymentStatus: 'Unpaid', fundedAt: '2026-11-05T10:05:00Z' })]
      }, true);
      expect(tiers.map((tier) => tier.amount)).toEqual([15, 20, 25, 35]);
      expect(tiers.find((tier) => tier.amount === 25)?.unlockRequirement).toBe('Borrow & repay the full $20 to unlock');
   });

   it('Track B with an open $20 loan funded after the switch highlights $25', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, cs: 20 },
         loans: [createLoan({ loanAmount: 20, loanStatus: 'Lent', repaymentStatus: 'Unpaid', fundedAt: '2026-11-15T10:05:00Z' })]
      });
      expect(tiers.map((tier) => tier.amount)).toEqual([15, 20, 25, 35]);
      expect(tiers.find((tier) => tier.amount === 25)?.unlockRequirement).toBe('Borrow & repay the full $20 to unlock');
   });

   it('an open $20 loan funded after the switch highlights $25', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, cs: 20 },
         loans: [createLoan({ loanAmount: 20, loanStatus: 'Lent', repaymentStatus: 'Unpaid', fundedAt: '2026-11-15T10:00:00Z' })]
      });
      expect(tiers.map((tier) => tier.amount)).toEqual([15, 20, 25, 35]);
      expect(tiers.find((tier) => tier.amount === 25)?.unlockRequirement).toBe('Borrow & repay the full $20 to unlock');
   });

   it('builds tiers for an experienced user with multiple repayments', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, cs: 60 },
         loans: [
            createLoan({
               loanAmount: 20,
               updatedAt: '2025-01-15T00:00:00.000Z'
            }),
            createLoan({
               id: 'loan-2',
               loanAmount: 40,
               updatedAt: '2025-02-15T00:00:00.000Z'
            })
         ]
      });

      // $60 is from the old ladder: it gets its own card, then the next new levels.
      expect(tiers.map((tier) => tier.amount)).toEqual([15, 25, 35, 45, 55, 60, 65, 75]);
      expect(tiers.find((tier) => tier.amount === 60)?.unlocked).toBe(true);
      expect(tiers.find((tier) => tier.amount === 65)?.unlockRequirement).toBe('Borrow & repay the full $60 to unlock');
   });

   it('locks tiers for unverified users', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, isWorldId: 'INACTIVE', cs: 0 },
         loans: []
      });

      expect(tiers.every((tier) => !tier.unlocked)).toBe(true);
      expect(tiers[0].unlockRequirement).toContain('Verify your identity');
   });

   it('dates each unlocked tier by the full-limit loan that unlocked it, skipping trust-building loans', () => {
      const tiers = buildCreditLevels({
         user: { ...baseUser, cs: 40 },
         loans: [
            createLoan({ id: 'full-15', loanAmount: 15, creditLimitAtRepayment: 15, updatedAt: '2025-01-10T00:00:00.000Z' }),
            createLoan({ id: 'trust-17', loanAmount: 17, creditLimitAtRepayment: 20, updatedAt: '2025-02-10T00:00:00.000Z' }),
            createLoan({ id: 'full-20', loanAmount: 20, creditLimitAtRepayment: 20, updatedAt: '2025-03-10T00:00:00.000Z' })
         ]
      });

      // Repaid before the switch: $20 unlocked $40 on the old ladder.
      expect(tiers.find((tier) => tier.amount === 40)?.date).toBe(formatDate('2025-03-10T00:00:00.000Z'));
      expect(tiers.find((tier) => tier.amount === 45)?.unlockRequirement).toBe('Borrow & repay the full $40 to unlock');
   });
});

describe('getFullLimitLoans (credit- vs trust-building)', () => {
   it('uses the recorded limit: $15 at $15 is full-limit, then $17 at $20 is trust-building', () => {
      const first = createLoan({ id: 'a', loanAmount: 15, creditLimitAtRepayment: 15 });
      const second = createLoan({ id: 'b', loanAmount: 17, repaidAmount: 20, totalRepaymentAmount: 20, creditLimitAtRepayment: 20 });
      const full = getFullLimitLoans([second, first]);
      expect(full.get(first)).toBe(15);
      expect(full.has(second)).toBe(false);
   });

   it('a repaid loan with no recorded limit (unverified borrower) is never full-limit', () => {
      const unrecorded = createLoan({ id: 'a', loanAmount: 15 });
      expect(getFullLimitLoans([unrecorded]).size).toBe(0);
   });

   it('uses the limit recorded at repayment: a $20 loan on a $40 limit is trust-building', () => {
      const tierAmountButSmall = createLoan({ id: 'a', loanAmount: 20, creditLimitAtRepayment: 40 });
      const fullLimit = createLoan({ id: 'b', loanAmount: 40, creditLimitAtRepayment: 40 });
      const full = getFullLimitLoans([tierAmountButSmall, fullLimit]);
      expect(full.has(tierAmountButSmall)).toBe(false);
      expect(full.get(fullLimit)).toBe(40);
   });

   it('counts an open loan at the current limit only when asked, and never test or refunded loans', () => {
      const open = createLoan({ id: 'open', loanAmount: 20, repaidAmount: 0, totalRepaymentAmount: 24, repaymentStatus: 'Unpaid' });
      const openSmall = createLoan({ id: 'small', loanAmount: 10, repaidAmount: 0, totalRepaymentAmount: 12, repaymentStatus: 'Unpaid' });
      const testLoan = createLoan({ id: 'test', loanAmount: 15, isTest: true });
      const refunded = createLoan({ id: 'refunded', loanAmount: 15, refundedAt: '2026-09-11T00:00:00.000Z' });
      expect(getFullLimitLoans([open]).size).toBe(0);
      const full = getFullLimitLoans([open, openSmall, testLoan, refunded], 20);
      expect([...full.keys()].map((loan) => loan.id)).toEqual(['open']);
   });
});

describe('Borrower progress timeline', () => {
   const eventsFor = (loans: Loan[], cs = 20) => buildBorrowerTimelineEvents({ ...baseUser, cs }, loans, true);

   it('labels a tier-amount loan below the limit as trust-building, with no level-up', () => {
      const events = eventsFor(
         [createLoan({ id: 'a', loanAmount: 20, creditLimitAtRepayment: 40, fundedAt: '2026-09-01T00:00:00.000Z' })],
         40
      );
      expect(events.some((event) => event.type === 'trust_building_loan_funded')).toBe(true);
      expect(events.some((event) => event.type === 'credit_limit_unlocked')).toBe(false);
   });

   // Growth is only shown where this page can know it (ProgressHistory): a late loan grows the limit only for
   // a borrower who joined before 2026-09-01, or when it was repaid before the on-time rule (2026-11-30).
   const lateLoan = (over: Partial<Loan> = {}) =>
      createLoan({
         id: 'late',
         loanAmount: 15,
         creditLimitAtRepayment: 15,
         dueDate: '2026-09-01T00:00:00.000Z',
         repaidAt: '2026-09-20T00:00:00.000Z',
         updatedAt: '2026-09-20T00:00:00.000Z',
         ...over
      });
   const unlockedOf = (events: ReturnType<typeof eventsFor>) => events.find((event) => event.type === 'credit_limit_unlocked');

   it('a late full-limit loan from before the on-time rule still shows its growth, with no "Level N"', () => {
      const unlocked = unlockedOf(eventsFor([lateLoan()]));
      expect(unlocked?.amount).toBe(20);
      expect(unlocked?.description).toBe('Credit limit grew to $20.');
      expect(unlocked?.description).not.toMatch(/Level \d/);
   });
   it('paid late from 2026-11-30: no growth is shown (it did not grow), except for a borrower who joined before 2026-09-01', () => {
      const late = lateLoan({ dueDate: '2026-12-01T00:00:00.000Z', repaidAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' });
      expect(unlockedOf(eventsFor([late]))).toBeUndefined();
      const legacy = buildBorrowerTimelineEvents({ ...baseUser, cs: 20, createdAt: '2026-08-01T00:00:00.000Z' }, [late], true);
      expect(unlockedOf(legacy)?.description).toMatch(/^Credit limit grew to \$\d+\.$/);
   });
   it('D1: an Indonesia loan (market ID) keeps showing its growth, late or not, before and after the switch', () => {
      const late = lateLoan({ market: 'ID', dueDate: '2026-12-01T00:00:00.000Z', repaidAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' });
      expect(unlockedOf(eventsFor([late]))?.description).toBe('Credit limit grew to $25.');
      const after = lateLoan({ market: 'ID', dueDate: '2026-12-30T00:00:00.000Z', repaidAt: '2027-01-03T00:00:00.000Z', updatedAt: '2027-01-03T00:00:00.000Z' });
      expect(unlockedOf(eventsFor([after]))?.description).toBe('Credit limit grew to $25.');
   });
   it('paid on time before the switch: the growth is shown', () => {
      const onTime = lateLoan({ dueDate: '2026-12-06T00:00:00.000Z', repaidAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z' });
      expect(unlockedOf(eventsFor([onTime]))?.description).toMatch(/^Credit limit grew to \$\d+\.$/);
   });
   it('from the switch the raise is the server\'s (and is claimed): this page shows no made-up number', () => {
      const after = lateLoan({ dueDate: '2026-12-30T00:00:00.000Z', repaidAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z' });
      expect(unlockedOf(eventsFor([after]))).toBeUndefined();
      // A borrower who joined before 2026-09-01 has no tiers: unchanged.
      const legacy = buildBorrowerTimelineEvents({ ...baseUser, cs: 20, createdAt: '2026-08-01T00:00:00.000Z' }, [after], true);
      expect(unlockedOf(legacy)).toBeDefined();
   });
});

describe('ladder copies stay in sync', () => {
   it('the edge functions use the same ladder and level-3 limit as the website', async () => {
      const { CREDIT_TIERS, MAX_CREDIT_LIMIT, getNextCreditTier } = await import('@/config/creditTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      expect([...server.CREDIT_TIERS]).toEqual([...CREDIT_TIERS]);
      expect(server.MAX_CREDIT_LIMIT).toBe(MAX_CREDIT_LIMIT);
      for (const limit of [15, 20, 25, 40, 60, 100, 120, 135]) {
         for (const joinedAt of [undefined, '2026-09-19T00:00:00Z', '2026-09-30T17:30:00Z', '2026-10-08T00:00:00Z']) {
            for (const fundedAt of [undefined, '2026-11-10T00:00:00Z', '2026-11-20T00:00:00Z']) {
               expect(server.getNextCreditTier(limit, joinedAt, fundedAt)).toBe(getNextCreditTier(limit, joinedAt, fundedAt));
            }
         }
      }
      expect(server.getCreditTrack('2026-09-30T16:59:00Z')).toBe('A');
      expect(server.getCreditTrack('2026-09-30T17:00:00Z')).toBe('B');
      const { readFileSync } = await import('node:fs');
      const rewards = readFileSync('supabase/functions/_shared/trustPointRewards.ts', 'utf8');
      expect(rewards).toContain(`const MAX_CREDIT_LIMIT = ${MAX_CREDIT_LIMIT};`);
      expect(rewards).toContain(`const LEVEL_THREE_LIMIT = ${CREDIT_TIERS[2]};`);
   });
});

describe('credit tracks: joined before October 2026 = Track A (old ladder), everyone else = Track B', () => {
   const full = {
      isVerified: true,
      repaidAmount: 24,
      totalRepaymentAmount: 24,
      loanAmount: 20,
      currentLimit: 20,
      dueDate: '2026-11-22T00:00:00Z',
      dueTimezone: 'Asia/Manila',
      fundedAt: '2026-10-23T10:43:58Z',
      paidAt: '2026-11-22T10:00:00Z'
   };
   it('legacy borrowers (joined before September 2026) keep the old steps: $20 → $40 → $60', () => {
      expect(evaluateCreditProgression({ ...full, joinedAt: '2026-08-19T00:00:00Z' }).nextLimit).toBe(40);
      expect(evaluateCreditProgression({ ...full, currentLimit: 40, loanAmount: 40, joinedAt: '2026-08-19T00:00:00Z' }).nextLimit).toBe(60);
   });
   it('September 2026 joiners (Track A, not legacy) step by plain +$10: $20 → $25, $40 → $45', () => {
      expect(evaluateCreditProgression({ ...full, joinedAt: '2026-09-19T00:00:00Z' }).nextLimit).toBe(25);
      expect(evaluateCreditProgression({ ...full, currentLimit: 40, loanAmount: 40, joinedAt: '2026-09-19T00:00:00Z' }).nextLimit).toBe(45);
   });
   it('Track B: plain +$10 always, also for a loan funded before the Nov 14 switch ($20 → $25, $40 → $45)', () => {
      expect(evaluateCreditProgression({ ...full, joinedAt: '2026-10-08T00:00:00Z' }).nextLimit).toBe(25);
      const nextLoan = { ...full, currentLimit: 40, loanAmount: 40, fundedAt: '2026-11-25T00:00:00Z', paidAt: '2026-12-20T00:00:00Z' };
      expect(evaluateCreditProgression({ ...nextLoan, joinedAt: '2026-10-08T00:00:00Z' }).nextLimit).toBe(45);
      expect(evaluateCreditProgression({ ...full, fundedAt: '2026-11-15T00:00:00Z', joinedAt: '2026-10-08T00:00:00Z' }).nextLimit).toBe(25);
      expect(evaluateCreditProgression({ ...full, currentLimit: 15, loanAmount: 15, joinedAt: '2026-11-20T00:00:00Z' }).nextLimit).toBe(25);
   });
});

describe('the 48-hour rule: a loan repaid within 2 days of funding never levels up', () => {
   const base = {
      currentLimit: 15,
      isVerified: true,
      repaidAmount: 16.5,
      totalRepaymentAmount: 16.5,
      loanAmount: 15,
      dueDate: '2026-12-16T00:00:00Z',
      dueTimezone: 'Asia/Manila',
      fundedAt: '2026-11-16T08:00:00Z'
   };
   it('repaid 30 hours after funding: no level-up', () => {
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-11-17T14:00:00Z' }).shouldLevelUp).toBe(false);
   });
   it('repaid 49 hours after funding: levels up as before', () => {
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-11-18T09:00:00Z' }).shouldLevelUp).toBe(true);
   });
});

describe('the second-half rule (loans funded from 2026-11-27 Bangkok): only payments in the 2nd half grow the limit', () => {
   // Funded Dec 1 09:00 Manila, due Dec 31: the loan ends Jan 1 00:00 Manila, halfway Dec 16 ~04:30, so the
   // 2nd half starts Dec 16 00:00 Manila (= Dec 15 16:00Z).
   const base = {
      currentLimit: 15,
      isVerified: true,
      repaidAmount: 16.5,
      totalRepaymentAmount: 16.5,
      loanAmount: 15,
      dueDate: '2026-12-31T00:00:00Z',
      dueTimezone: 'Asia/Manila',
      fundedAt: '2026-12-01T01:00:00Z'
   };
   it('starts counting at 00:00 Manila on the halfway day', () => {
      expect(countsFromAt(base.fundedAt, base.dueDate, base.dueTimezone)?.toISOString()).toBe('2026-12-15T16:00:00.000Z');
   });
   it('paid on day 5 (after 48 hours, first half): no level-up', () => {
      expect(isTooEarlyRepay(base.fundedAt, '2026-12-06T01:00:00Z', base.dueDate, base.dueTimezone)).toBe(true);
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-12-06T01:00:00Z' }).shouldLevelUp).toBe(false);
   });
   it('paid one minute before the 2nd half: no level-up; at its start: levels up', () => {
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-12-15T15:59:00Z' }).shouldLevelUp).toBe(false);
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-12-15T16:00:00Z' }).shouldLevelUp).toBe(true);
   });
   it('paid on day 20 or on the due day: levels up', () => {
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-12-21T01:00:00Z' }).shouldLevelUp).toBe(true);
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-12-31T10:00:00Z' }).shouldLevelUp).toBe(true);
   });
   it('a loan funded before the switch keeps the 48-hour rule', () => {
      const old = { ...base, fundedAt: '2026-11-26T01:00:00Z', dueDate: '2026-12-26T00:00:00Z' };
      expect(countsFromAt(old.fundedAt, old.dueDate, old.dueTimezone)?.toISOString()).toBe('2026-11-28T01:00:00.000Z');
      expect(evaluateCreditProgression({ ...old, paidAt: '2026-11-29T01:00:00Z' }).shouldLevelUp).toBe(true);
   });
   it('a short loan never asks for less than 48 hours', () => {
      // Funded Dec 1, due Dec 3: halfway is Dec 2, but 48 hours after funding comes later.
      expect(countsFromAt(base.fundedAt, '2026-12-03T00:00:00Z', 'Asia/Manila')?.toISOString()).toBe('2026-12-03T01:00:00.000Z');
   });
});

describe('income ladders (2026-11-27): the income ceiling picks the steps', () => {
   const newB = '2026-11-20T00:00:00Z'; // Track B
   const after = '2026-11-29T00:00:00Z'; // funded after INCOME_LADDER_FROM
   it('first spin ladder ($35): shows at least +$2 (the old spin minimum), top $35', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      // The first spin ladder's guaranteed minimum (+$2), never past $35. The rule is passed in: it is never
      // read off the ceiling number.
      expect([15, 17, 25, 33, 34, 35].map((l) => getIncomeNextLimit(l, 35, newB, after, 'old_spin'))).toEqual([17, 19, 27, 35, 35, 35]);
   });
   it('the tier rule: the sure next limit is +$1 (the least a raise gives), never past the ceiling', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      expect([10, 11, 24, 25].map((l) => getIncomeNextLimit(l, 25, newB, '2026-12-10T00:00:00Z', 'budget'))).toEqual([11, 12, 25, 25]);
      expect([15, 34, 35, 40].map((l) => getIncomeNextLimit(l, 35, newB, '2026-12-10T00:00:00Z', 'budget'))).toEqual([16, 35, 35, 40]);
   });
   it('the same ceiling ($35) with the +$10 rule steps by $10: the ceiling number never picks the rule', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      expect([15, 25, 30, 35].map((l) => getIncomeNextLimit(l, 35, newB, after))).toEqual([25, 35, 35, 35]);
      expect([15, 25, 30, 35].map((l) => getIncomeNextLimit(l, 35, newB, after, 'step'))).toEqual([25, 35, 35, 35]);
   });
   it('+$10 steps (loans funded before the switch, Indonesia) stop at whatever ceiling the database gives', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      const late = '2026-12-10T00:00:00Z';
      expect([15, 25, 35, 40, 45].map((l) => getIncomeNextLimit(l, 45, newB, late))).toEqual([25, 35, 45, 45, 45]);
      expect([45, 55, 60].map((l) => getIncomeNextLimit(l, 60, newB, late))).toEqual([55, 60, 60]);
      expect([55, 65, 75, 80].map((l) => getIncomeNextLimit(l, 80, newB, late))).toEqual([65, 75, 80, 80]);
      // An in-between limit (left by a +$1 raise) steps by +$10 from the limit they have.
      expect([16, 17, 26].map((l) => getIncomeNextLimit(l, 60, newB, late))).toEqual([26, 27, 36]);
      // A non-whole ceiling counts in whole dollars.
      expect(getIncomeNextLimit(55, 60.9, newB, late)).toBe(60);
   });
   it('default ($60): the normal +$10 steps, top $60', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      expect([15, 25, 35, 45, 55, 60].map((l) => getIncomeNextLimit(l, 60, newB, after))).toEqual([25, 35, 45, 55, 60, 60]);
   });
   it('approved proof of ₱23k+ ($140): still the normal +$10 steps, just no $60 top', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      expect([15, 25, 55, 65, 125].map((l) => getIncomeNextLimit(l, 140, newB, after))).toEqual([25, 35, 65, 75, 135]);
   });
   it('a loan funded before the switch keeps its +$10 step, capped at the ceiling', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      expect(getIncomeNextLimit(15, 35, newB, '2026-11-26T00:00:00Z')).toBe(25);
      expect(getIncomeNextLimit(25, 35, newB, '2026-11-26T00:00:00Z')).toBe(35);
      expect(getIncomeNextLimit(35, 35, newB, '2026-11-26T00:00:00Z')).toBe(35);
   });
   it('never lowers a limit above the ceiling; no ceiling = the old ladder', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      expect(getIncomeNextLimit(100, 60, newB, after)).toBe(100);
      expect(getIncomeNextLimit(15, null, newB, after)).toBe(25);
   });
   it('legacy members keep their ladder, capped at the ceiling; September joiners step by +$10', async () => {
      const { getIncomeNextLimit } = await import('@/config/creditTiers');
      expect(getIncomeNextLimit(20, 60, '2026-08-15T00:00:00Z', after)).toBe(40);
      expect(getIncomeNextLimit(40, 60, '2026-08-15T00:00:00Z', after)).toBe(60);
      expect(getIncomeNextLimit(20, 35, '2026-08-15T00:00:00Z', after)).toBe(35);
      expect(getIncomeNextLimit(20, 60, '2026-09-01T00:00:00Z', after)).toBe(30);
      expect(getIncomeNextLimit(40, 60, '2026-09-01T00:00:00Z', after)).toBe(50);
      expect(getIncomeNextLimit(20, 60, '2026-10-08T00:00:00Z', '2026-11-05T00:00:00Z')).toBe(30);
      // +$10 from the limit they have: a game win's +$1 is kept ($16 → $26), capped at the top
      expect(getIncomeNextLimit(16, 60, '2026-10-08T00:00:00Z', after)).toBe(26);
      expect(getIncomeNextLimit(41, 45, '2026-10-08T00:00:00Z', after)).toBe(45);
   });
   it('server and app agree', async () => {
      const client = await import('@/config/creditTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      for (const ceiling of [20, 25, 35, 35.9, 45, 60, 80, 140, null]) {
         for (const limit of [10, 11, 15, 16, 20, 25, 30, 35, 40, 45, 55, 60, 75, 100]) {
            for (const funded of [after, '2026-11-26T00:00:00Z', '2026-12-10T00:00:00Z', null]) {
               for (const joined of [newB, '2026-09-15T00:00:00Z', '2026-08-15T00:00:00Z']) {
                  for (const rule of [undefined, 'step', 'old_spin', 'budget'] as const) {
                     expect(server.getIncomeNextLimit(limit, ceiling, joined, funded, rule)).toBe(
                        client.getIncomeNextLimit(limit, ceiling, joined, funded, rule)
                     );
                  }
               }
            }
         }
      }
   });
});

describe('the first spin ladder (loans funded 2026-11-28 up to the switch): pay anytime, the spin unlocks on day 3', () => {
   const base = {
      currentLimit: 15,
      isVerified: true,
      repaidAmount: 16.5,
      totalRepaymentAmount: 16.5,
      loanAmount: 15,
      dueDate: '2026-12-31T00:00:00Z',
      dueTimezone: 'Asia/Manila',
      fundedAt: '2026-12-01T01:00:00Z',
      joinedAt: '2026-11-20T00:00:00Z'
   };
   it('day 1: counts on the first spin ladder, still too early for the 2nd-half rule', () => {
      expect(evaluateCreditProgression({ ...base, lowIncome: true, paidAt: '2026-12-01T06:00:00Z' }).shouldLevelUp).toBe(true);
      expect(evaluateCreditProgression({ ...base, paidAt: '2026-12-01T06:00:00Z' }).shouldLevelUp).toBe(false);
   });
   it('a loan funded before the low-income switch keeps the 2nd-half rule', () => {
      expect(
         evaluateCreditProgression({ ...base, fundedAt: '2026-11-27T12:00:00Z', lowIncome: true, paidAt: '2026-11-28T12:00:00Z' })
            .shouldLevelUp
      ).toBe(false);
   });
   it('the spin unlocks 3 days after funding, the same on server and app', async () => {
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      const app = await import('@/config/creditTiers');
      expect(app.limitSpinUnlockAt(base.fundedAt)?.toISOString()).toBe('2026-12-04T01:00:00.000Z');
      expect(server.limitSpinUnlockAt(base.fundedAt)?.toISOString()).toBe('2026-12-04T01:00:00.000Z');
      expect(app.limitSpinUnlockAt(null)).toBeNull();
      expect(server.LIMIT_SPIN_UNLOCK_DAYS).toBe(app.LIMIT_SPIN_UNLOCK_DAYS);
   });
   it('server and app agree on when it counts', async () => {
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      for (const low of [true, false]) {
         for (const funded of [
            '2026-11-26T01:00:00Z',
            '2026-11-27T12:00:00Z',
            '2026-12-01T01:00:00Z',
            '2026-12-07T16:59:59Z',
            '2026-12-07T17:00:00Z',
            '2026-12-10T02:00:00Z'
         ]) {
            for (const dueDate of [base.dueDate, '2027-01-09T00:00:00Z', '2026-12-18T00:00:00Z', null]) {
               const app = countsFromAt(funded, dueDate, 'Asia/Manila', { lowIncome: low })?.toISOString();
               expect(
                  server.countsFromAt(funded, dueDate, 'Asia/Manila', { lowIncome: low })?.toISOString(),
                  `${funded} ${dueDate} ${low}`
               ).toBe(app);
               for (const paidAt of ['2026-12-10T03:00:00Z', '2026-12-16T03:00:00Z', '2026-12-17T02:00:00Z', '2026-12-26T03:00:00Z']) {
                  expect(server.isTooEarlyRepay(funded, paidAt, dueDate, 'Asia/Manila', { lowIncome: low })).toBe(
                     isTooEarlyRepay(funded, paidAt, dueDate, 'Asia/Manila', { lowIncome: low })
                  );
               }
            }
         }
      }
   });
});

describe('the tier rule (loans funded from 2026-12-08 Bangkok): nothing is earned in the first 7 days', () => {
   const base = {
      currentLimit: 15,
      isVerified: true,
      repaidAmount: 16.5,
      totalRepaymentAmount: 16.5,
      loanAmount: 15,
      dueDate: '2027-01-09T00:00:00Z',
      dueTimezone: 'Asia/Manila',
      fundedAt: '2026-12-10T02:00:00Z',
      joinedAt: '2026-11-20T00:00:00Z'
   };
   const tier = { lowIncome: true };
   it('the first moment anything is earned is funded + 7 days (a spin); the step still needs the 2nd half', () => {
      expect(countsFromAt(base.fundedAt, base.dueDate, 'Asia/Manila', tier)?.toISOString()).toBe('2026-12-17T02:00:00.000Z');
      // Without the flag (the plain rule) the same loan counts from its 2nd half, which is later.
      const secondHalf = countsFromAt(base.fundedAt, base.dueDate, 'Asia/Manila')?.getTime() ?? 0;
      expect(secondHalf).toBeGreaterThan(Date.parse('2026-12-17T02:00:00Z'));
   });
   it('day 1, day 3 and one minute before day 7: too early, even though the old rules paid any time', () => {
      for (const paidAt of ['2026-12-10T08:00:00Z', '2026-12-13T02:00:00Z', '2026-12-17T01:59:00Z']) {
         expect(isTooEarlyRepay(base.fundedAt, paidAt, base.dueDate, 'Asia/Manila', tier), paidAt).toBe(true);
         expect(evaluateCreditProgression({ ...base, ...tier, paidAt }).shouldLevelUp, paidAt).toBe(false);
      }
   });
   it('from day 7 the repayment is handed on (the database then decides: a spin, the step, or nothing)', () => {
      for (const paidAt of ['2026-12-17T02:00:00Z', '2026-12-20T02:00:00Z', '2026-12-28T02:00:00Z']) {
         expect(isTooEarlyRepay(base.fundedAt, paidAt, base.dueDate, 'Asia/Manila', tier), paidAt).toBe(false);
         expect(evaluateCreditProgression({ ...base, ...tier, paidAt }).shouldLevelUp, paidAt).toBe(true);
      }
   });
   it('a short loan: the 7 days hold even when its 2nd half starts sooner', () => {
      // An 8-day loan: its 2nd half starts on day 4, but nothing is earned before day 7.
      const short = { fundedAt: '2026-12-10T02:00:00Z', dueDate: '2026-12-18T00:00:00Z' };
      const plain = countsFromAt(short.fundedAt, short.dueDate, 'Asia/Manila')?.getTime() ?? 0;
      const tiered = countsFromAt(short.fundedAt, short.dueDate, 'Asia/Manila', tier)?.getTime() ?? 0;
      expect(plain).toBeLessThan(tiered);
      expect(new Date(tiered).toISOString()).toBe('2026-12-17T02:00:00.000Z');
   });
   it('a loan funded just before the switch keeps the rule it had (pay any time on the first spin ladder)', () => {
      const before = '2026-12-07T16:59:59Z';
      expect(countsFromAt(before, base.dueDate, 'Asia/Manila', tier)?.toISOString()).toBe('2026-12-07T16:59:59.000Z');
      expect(countsFromAt('2026-12-07T17:00:00Z', base.dueDate, 'Asia/Manila', tier)?.toISOString()).toBe('2026-12-14T17:00:00.000Z');
   });
});

describe('Limit Spin: usually +$3, never less than +$2, up to +$5', () => {
   it('draws by the odds', async () => {
      const { drawLimitSpin } = await import('@/config/creditTiers');
      expect(drawLimitSpin(() => 0)).toBe(2);
      expect(drawLimitSpin(() => 0.24)).toBe(2);
      expect(drawLimitSpin(() => 0.25)).toBe(3);
      expect(drawLimitSpin(() => 0.84)).toBe(3);
      expect(drawLimitSpin(() => 0.86)).toBe(4);
      expect(drawLimitSpin(() => 0.99)).toBe(5);
   });
   it('only a first-spin-ladder borrower (the database says so: old_rule spin), on loans funded from 11-28 up to the switch, earns it', async () => {
      const { growthRuleForTier: growthRuleFor } = await import('@/app/admin/ladderTiers');
      expect(growthRuleFor({ group: 'g2', oldRule: 'spin' }, '2026-11-29T00:00:00Z')).toBe('old_spin');
      expect(growthRuleFor({ group: 'g4', oldRule: 'step' }, '2026-11-29T00:00:00Z')).toBe('step');
      expect(growthRuleFor({ group: 'g2', oldRule: 'step' }, '2026-11-29T00:00:00Z')).toBe('step');
      expect(growthRuleFor({ group: 'g2', oldRule: 'spin' }, '2026-11-26T00:00:00Z')).toBe('step');
      expect(growthRuleFor({ group: 'g2', oldRule: 'spin' }, '2026-12-08T00:00:00+07:00')).toBe('budget');
   });
   it('server and app agree', async () => {
      const client = await import('@/app/admin/ladderTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      for (const r of [0, 0.3, 0.61, 0.9, 0.97]) expect(server.drawLimitSpin(() => r)).toBe(client.drawLimitSpin(() => r));
   });
});

describe('the five-group ladder: the app, the edge functions and the database hold the same table', () => {
   const MIGRATION = 'supabase/migrations/20261129100000_ladder_five_groups.sql';
   const HARDENING = 'supabase/migrations/20261128190100_limit_spin_hardening.sql';
   const read = async (path: string) => (await import('node:fs')).readFileSync(path, 'utf8');
   /** The body of the LAST "create or replace function <name>(" in a migration (what the database ends up with). */
   const sqlBody = (sql: string, name: string): string => {
      // ("create function" too: ladder_groups is dropped and created, because its columns changed.)
      const starts = [...sql.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${name.replace('.', '\\.')}\\s*\\(`, 'gi'))];
      const from = starts[starts.length - 1]?.index;
      if (from === undefined) throw new Error(`${name} not found`);
      const rest = sql.slice(from);
      const tag = /\bas\s+(\$[a-z_]*\$)/i.exec(rest);
      if (!tag) throw new Error(`${name}: no body`);
      const begin = tag.index + tag[0].length;
      return rest.slice(begin, rest.indexOf(tag[1], begin));
   };

   // The +$1 rule (live since 2026-12-06) lifts tier 2's step and spin from 1 to 2 inside app_private.ladder_groups. The
   // team page says the live numbers; the first migration's row and the edge functions' copy still hold 1.
   const PLUS_ONE = 'supabase/migrations/20261206190000_repay_plus_one.sql';
   const beforePlusOne = <T extends { id: string }>(group: T): T => (group.id === 'g2' ? { ...group, step: 1, earlyMax: 1 } : group);
   it("the +$1 rule's migration is what makes tier 2's step and spin 2", async () => {
      const { LADDER_GROUPS } = await import('@/app/admin/ladderTiers');
      const body = sqlBody(await read(PLUS_ONE), 'app_private.ladder_groups');
      expect(/g\.id = 'g2' and s\.plus_one then (\d+)::numeric else g\.step_usd/.exec(body)?.[1]).toBe(String(LADDER_GROUPS.g2.step));
      expect(/g\.id = 'g2' and s\.plus_one then (\d+)::numeric else g\.early_max/.exec(body)?.[1]).toBe(String(LADDER_GROUPS.g2.earlyMax));
   });
   it('LADDER_GROUPS is identical in the app and the edge functions, but for the +$1 rule', async () => {
      const client = await import('@/app/admin/ladderTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      for (const id of client.LADDER_GROUP_IDS) expect(beforePlusOne(client.LADDER_GROUPS[id])).toEqual(beforePlusOne(server.LADDER_GROUPS[id]));
      expect(Object.keys(client.LADDER_GROUPS)).toEqual(Object.keys(server.LADDER_GROUPS));
      expect([...client.LADDER_GROUP_IDS]).toEqual([...server.LADDER_GROUP_IDS]);
      expect(client.LADDER5_FROM).toBe(server.LADDER5_FROM);
      expect(client.LEGACY_JOINED_BEFORE).toBe(server.LEGACY_JOINED_BEFORE);
      expect(client.INCOME_LADDER_FROM).toBe(server.INCOME_LADDER_FROM);
      expect(client.BUDGET_WINDOW_DAYS).toBe(server.BUDGET_WINDOW_DAYS);
      expect(client.MIN_CREDIT_LIMIT).toBe(server.MIN_CREDIT_LIMIT);
      expect(client.STARTING_CREDIT_LIMIT).toBe(server.STARTING_CREDIT_LIMIT);
      expect([...client.LIMIT_SPIN_ODDS]).toEqual([...server.LIMIT_SPIN_ODDS]);
   });
   it('the database table (app_private.ladder_groups) has the same numbers, row for row', async () => {
      const { LADDER_GROUPS, LADDER_GROUP_IDS } = await import('@/app/admin/ladderTiers');
      const body = sqlBody(await read(MIGRATION), 'app_private.ladder_groups');
      // ('g2', 2, 'STARTER', 10000, 10, 25, 'budget', 3, 1, 1)
      //  id, pos, name, min_php, start_usd, top_usd, mode, budget_usd, step_usd, early_max (tier 1: nulls)
      const num = String.raw`\s*(null|[\d.]+)(?:::numeric)?\s*`;
      const text = String.raw`\s*'([^']+)'(?:::text)?\s*`;
      const rows = [
         ...body.matchAll(new RegExp(String.raw`\(${text},\s*(\d+)\s*,${text},${num},${num},${num},${text},${num},${num},${num}\)`, 'g'))
      ];
      const value = (cell: string) => (cell === 'null' ? null : Number(cell));
      expect(rows.map((row) => row[1])).toEqual([...LADDER_GROUP_IDS]);
      expect(rows).toHaveLength(5);
      rows.forEach((row, index) => {
         const group = beforePlusOne(LADDER_GROUPS[row[1] as keyof typeof LADDER_GROUPS]);
         expect(Number(row[2])).toBe(index + 1);
         expect(Number(row[2])).toBe(group.tier);
         expect(row[3]).toBe(group.name);
         expect(value(row[4])).toBe(group.minPhp);
         expect(value(row[5])).toBe(group.start);
         expect(value(row[6])).toBe(group.top);
         expect(row[7]).toBe(group.mode);
         expect(value(row[8])).toBe(group.budget);
         expect(value(row[9])).toBe(group.step);
         expect(value(row[10])).toBe(group.earlyMax);
      });
   });
   it("the table is the owner's (2026-11-30): caps 25 / 35 / 60 / 80, a month 3 / 5 / 10 / 10, steps 2 / 5 / 10 / 10, tier 1 has nothing", async () => {
      const { LADDER_GROUPS, LADDER_GROUP_IDS } = await import('@/app/admin/ladderTiers');
      const column = <K extends keyof (typeof LADDER_GROUPS)['g1']>(key: K) => LADDER_GROUP_IDS.map((id) => LADDER_GROUPS[id][key]);
      expect(column('tier')).toEqual([1, 2, 3, 4, 5]);
      expect(column('name')).toEqual(['NO LOAN', 'STARTER', 'CORE', 'GROWTH', 'PRIME']);
      expect(column('minPhp')).toEqual([0, 10_000, 14_000, 20_000, 25_000]);
      expect(column('start')).toEqual([null, 10, 15, 15, 15]);
      expect(column('top')).toEqual([null, 25, 35, 60, 80]);
      expect(column('mode')).toEqual(['none', 'budget', 'budget', 'budget', 'budget']);
      expect(column('budget')).toEqual([null, 3, 5, 10, 10]);
      expect(column('step')).toEqual([null, 2, 5, 10, 10]);
      expect(column('earlyMax')).toEqual([null, 2, 2, 5, 5]);
      // One step never passes the month's cap, and the largest spin prize never passes the step.
      for (const id of LADDER_GROUP_IDS) {
         const group = LADDER_GROUPS[id];
         if (group.mode !== 'budget') continue;
         expect(group.step as number).toBeLessThanOrEqual(group.budget as number);
         expect(group.earlyMax as number).toBeLessThanOrEqual(group.step as number);
      }
   });
   it('a peso amount lands in the same tier in the app, the edge functions and the database (upper edges inclusive)', async () => {
      const client = await import('@/app/admin/ladderTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      const body = sqlBody(await read(MIGRATION), 'app_private.ladder_group_for_php');
      // "when p_php is null or p_php < 10000 then 'g1'  when p_php <= 14000 then 'g2' ... else 'g5'"
      const floor = /p_php\s*<\s*(\d+)\s+then\s+'(g\d)'/.exec(body);
      const edges = [...body.matchAll(/p_php\s*<=\s*(\d+)\s+then\s+'(g\d)'/g)].map((m) => [Number(m[1]), m[2]] as const);
      const last = /else\s+'(g\d)'/.exec(body)?.[1];
      expect(floor?.slice(1)).toEqual(['10000', 'g1']);
      expect(edges).toEqual([
         [14_000, 'g2'],
         [20_000, 'g3'],
         [25_000, 'g4']
      ]);
      expect(last).toBe('g5');
      const sqlTier = (php: number | null) =>
         php === null || php < Number(floor![1]) ? floor![2] : (edges.find(([edge]) => php <= edge)?.[1] ?? last);
      const cases: Array<[number | null, string]> = [
         [null, 'g1'],
         [-1, 'g1'],
         [0, 'g1'],
         [9_999, 'g1'],
         [9_999.99, 'g1'],
         [10_000, 'g2'],
         [14_000, 'g2'],
         [14_000.01, 'g3'],
         [14_001, 'g3'],
         [15_000, 'g3'],
         [20_000, 'g3'],
         [20_001, 'g4'],
         [25_000, 'g4'],
         [25_001, 'g5'],
         [1e6, 'g5']
      ];
      for (const [php, want] of cases) {
         expect(client.ladderGroupForMonthlyPhp(php).id, String(php)).toBe(want);
         expect(server.ladderGroupForMonthlyPhp(php).id, String(php)).toBe(want);
         expect(sqlTier(php), String(php)).toBe(want);
      }
      expect(client.ladderGroupForMonthlyPhp(Number.NaN).id).toBe('g1');
      expect(client.ladderGroupForMonthlyPhp(undefined).id).toBe('g1');
   });
   it('"under 7 days earns nothing" is the same number in the app, the edge functions and the database settings', async () => {
      const client = await import('@/app/admin/ladderTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      expect(client.EARLY_MIN_DAYS).toBe(7);
      expect(server.EARLY_MIN_DAYS).toBe(client.EARLY_MIN_DAYS);
      const rules = sqlBody(await read(MIGRATION), 'app_private.ladder_rules');
      expect(rules).toContain(`'early_min_days', ${client.EARLY_MIN_DAYS},`);
      // A settings row can only make it longer, never shorter (and junk or an absurd number reads as 7:
      // app_private.rule_int(text, default, floor, top)).
      expect(rules).toContain(
         `'early_min_days', app_private.rule_int(m.r->>'early_min_days', ${client.EARLY_MIN_DAYS}, ${client.EARLY_MIN_DAYS}, 60)`
      );
      // The default spin prizes in the settings never pass the tier's largest prize.
      for (const id of ['g2', 'g3', 'g4', 'g5'] as const) {
         const line = new RegExp(`'${id}', jsonb_build_array\\((.*)\\)`).exec(rules)?.[1] ?? '';
         const prizes = [...line.matchAll(/'usd', (\d+)/g)].map((m) => Number(m[1]));
         expect(prizes.length, id).toBeGreaterThan(0);
         expect(Math.max(...prizes), id).toBeLessThanOrEqual(client.LADDER_GROUPS[id].earlyMax as number);
         // Most spins lose: the chances of one tier add up to less than half.
         const chance = [...line.matchAll(/'pct', (\d+)/g)].reduce((sum, m) => sum + Number(m[1]), 0);
         expect(chance, id).toBeGreaterThan(0);
         expect(chance, id).toBeLessThan(50);
      }
   });
   it('the dates and the floor are the same in the database', async () => {
      const { LADDER5_FROM, LEGACY_JOINED_BEFORE, INCOME_LADDER_FROM, MIN_CREDIT_LIMIT, STARTING_CREDIT_LIMIT, MAX_CREDIT_LIMIT } =
         await import('@/app/admin/ladderTiers');
      const sql = await read(MIGRATION);
      const stamp = (name: string) =>
         Date.parse(/timestamptz '([^']+)'/.exec(sqlBody(sql, name))![1].replace(' ', 'T').replace(/\+07$/, '+07:00'));
      expect(stamp('app_private.ladder5_from')).toBe(LADDER5_FROM);
      expect(stamp('app_private.ladder_legacy_before')).toBe(LEGACY_JOINED_BEFORE);
      expect(sqlBody(sql, 'app_private.effective_limit')).toContain(
         `case when p_cs is null or p_cs <= 0 then ${STARTING_CREDIT_LIMIT}::numeric else least(greatest(p_cs, ${MIN_CREDIT_LIMIT}), ${MAX_CREDIT_LIMIT}) end`
      );
      // The first spin ladder's start, in the two functions that need it (the growth step and "your limit stays").
      for (const fn of ['app_private.apply_loan_progression_core_at', 'app_private.my_limit_notice_ladder']) {
         expect(sqlBody(sql, fn), fn).toContain("timestamptz '2026-11-28 00:00:00+07'");
      }
      expect(Date.parse('2026-11-28T00:00:00+07:00')).toBe(INCOME_LADDER_FROM);
      // The switch date is written once in SQL; everything else calls app_private.ladder5_from().
      expect(
         [...sql.matchAll(/2026-12-08/g)].filter((m) => !sql.slice(0, m.index).split('\n').pop()!.trimStart().startsWith('--')).length
      ).toBe(1);
   });
   it('getEffectiveCreditLimit: none saved = $15, never under $10, never over $135; the same in the app and the edge functions', async () => {
      const { getEffectiveCreditLimit } = await import('@/lib/creditLeveling');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      const cases: Array<[number | null | undefined, number]> = [
         [null, 15],
         [undefined, 15],
         [0, 15],
         [-5, 15],
         [Number.NaN, 15],
         [5, 10],
         [9.99, 10],
         [10, 10],
         [11, 11],
         [12, 12],
         [14, 14],
         [15, 15],
         [20, 20],
         [135, 135],
         [140, 135],
         [1_000_000, 135]
      ];
      for (const [cs, want] of cases) {
         expect(getEffectiveCreditLimit(cs, true), String(cs)).toBe(want);
         expect(server.getEffectiveCreditLimit(cs, true), String(cs)).toBe(want);
         expect(getEffectiveCreditLimit(cs, false)).toBe(0);
         expect(server.getEffectiveCreditLimit(cs, false)).toBe(0);
      }
   });
   it('a $10 limit is a full limit: a $10 loan levels up at $10 and not at $15, in the app and the edge functions', async () => {
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      const base = {
         isVerified: true,
         repaidAmount: 11,
         totalRepaymentAmount: 11,
         loanAmount: 10,
         dueDate: '2027-01-09T00:00:00Z',
         dueTimezone: 'Asia/Manila',
         fundedAt: '2026-12-10T02:00:00Z',
         paidAt: '2026-12-26T03:00:00Z',
         joinedAt: '2026-11-20T00:00:00Z'
      };
      for (const evaluate of [evaluateCreditProgression, server.evaluateCreditProgression]) {
         expect(evaluate({ ...base, currentLimit: 10 }).shouldLevelUp).toBe(true);
         expect(evaluate({ ...base, currentLimit: 12 }).shouldLevelUp).toBe(false);
         expect(evaluate({ ...base, currentLimit: 15 }).shouldLevelUp).toBe(false);
         expect(evaluate({ ...base, currentLimit: null }).shouldLevelUp).toBe(false);
         // Measured against the limit when it was requested (10), though the limit is 12 now.
         expect(evaluate({ ...base, currentLimit: 12, fullLimitAgainst: 10 }).shouldLevelUp).toBe(true);
      }
   });
   it('the rule helpers agree between the app and the edge functions', async () => {
      const client = await import('@/app/admin/ladderTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      const dates = [
         null,
         '2026-11-26T00:00:00Z',
         '2026-11-27T16:59:59Z',
         '2026-11-27T17:00:00Z',
         '2026-12-07T16:59:59Z',
         '2026-12-07T17:00:00Z',
         '2027-01-01T00:00:00Z'
      ];
      for (const group of [null, 'g1', 'g2', 'g3', 'g4', 'g5'] as const) {
         for (const oldRule of ['spin', 'step'] as const) {
            for (const funded of dates) {
               for (const now of [Date.parse('2026-11-30T00:00:00Z'), Date.parse('2026-12-20T00:00:00Z')]) {
                  expect(server.growthRuleFor({ group, oldRule }, funded, now)).toBe(client.growthRuleForTier({ group, oldRule }, funded, now));
               }
            }
         }
      }
      // The tier spin is drawn by the database only: neither copy can draw one, and neither keeps the chances.
      for (const gone of ['drawEarlySpin', 'budgetGroupFor']) {
         expect(Object.keys(client), gone).not.toContain(gone);
         expect(Object.keys(server), gone).not.toContain(gone);
      }
      for (const id of client.LADDER_GROUP_IDS) expect(Object.keys(client.LADDER_GROUPS[id])).not.toContain('earlyOdds');
      // Tier 1 ('none') and no tier at all both read as the plain step rule; tiers 2 to 5 as the tier rule from the switch.
      const late = '2027-01-01T00:00:00Z';
      expect(client.growthRuleForTier({ group: 'g1', oldRule: 'step' }, late)).toBe('step');
      expect(client.growthRuleForTier({ group: null, oldRule: 'step' }, late)).toBe('step');
      for (const group of ['g2', 'g3', 'g4', 'g5'] as const) expect(client.growthRuleForTier({ group, oldRule: 'step' }, late)).toBe('budget');
      for (const php of [null, -1, 0, 9_999, 10_000, 14_000, 14_001, 14_999, 15_000, 19_999, 20_000, 20_001, 24_999, 25_000, 25_001, 1e6]) {
         expect(server.ladderGroupForMonthlyPhp(php).id).toBe(client.ladderGroupForMonthlyPhp(php).id);
      }
      expect(server.ladderGroup('g9')).toBeNull();
      expect(client.ladderGroup(null)).toBeNull();
      expect(client.ladderGroup('toString')).toBeNull();
   });
   it('no copy can read "is on the spin" off a ceiling number any more', async () => {
      const client = await import('@/app/admin/ladderTiers');
      const server = await import('../../supabase/functions/_shared/creditAndPoints.ts');
      for (const gone of ['LOW_INCOME_CEILING', 'LOW_INCOME_LADDER', 'isLowIncomeLadder', 'earnsLimitSpin']) {
         expect(Object.keys(client), gone).not.toContain(gone);
         expect(Object.keys(server), gone).not.toContain(gone);
      }
      const sql = await read(MIGRATION);
      // In the final functions the only "<= 35" left is the old rule's own definition (limit_ceiling: old_rule).
      // (The two kept copies of STAGING's bodies, used only while the gate is closed — final review 2026-11-30 —
      // carry staging's own low-income rule on purpose; they are checked against staging below.)
      const staging = ['app_private.my_limit_notice_staging', 'app_private.unlock_limit_spins_staging_at'].map((fn) => sqlBody(sql, fn));
      const code = staging
         .reduce((acc, body) => acc.replace(body, ''), sql)
         .split('\n')
         .filter((line) => !line.trimStart().startsWith('--'))
         .join('\n');
      expect([...code.matchAll(/<=\s*35\b/g)]).toHaveLength(1);
      expect(staging[0]).toContain("<= 35\n        and u.created_at >= timestamptz '2026-10-01 00:00:00+07') as low_income");
      expect(sqlBody(sql, 'public.my_limit_notice')).toMatch(
         /case when app_private\.ladder_live\(\) then app_private\.my_limit_notice_ladder\(\) else app_private\.my_limit_notice_staging\(\) end/
      );
      expect(code).toContain("case when v_prior <= 35 and v_joined >= timestamptz '2026-10-01 00:00:00+07' then 'spin' else 'step' end");
      for (const fn of ['app_private.my_limit_notice_ladder', 'app_private.unlock_limit_spins_at', 'app_private.apply_loan_progression_core_at']) {
         expect(sqlBody(sql, fn), fn).not.toMatch(/<=\s*35\b/);
      }
   });
   it('the live functions that only had a number changed differ from their last migration by exactly that line', async () => {
      const sql = await read(MIGRATION);
      const changed = (before: string, after: string) => {
         const a = before.split('\n');
         const b = after.split('\n');
         expect(b.length).toBe(a.length);
         return a.flatMap((line, i) => (line === b[i] ? [] : [[line.trim(), b[i].trim()]]));
      };
      const oldLimit = 'then least(greatest(coalesce(u.cs, 0), 15), 140) end';
      const newLimit = 'then least(greatest(coalesce(nullif(greatest(u.cs, 0), 0), 15), 10), 135) end';
      expect(
         changed(
            sqlBody(await read('supabase/migrations/20261107170000_indonesia_payout_hardening.sql'), 'public.record_loan_payment'),
            sqlBody(sql, 'public.record_loan_payment')
         )
      ).toEqual([[oldLimit, newLimit]]);
      expect(
         changed(
            sqlBody(await read('supabase/migrations/20261107200000_indonesia_wallet_repay.sql'), 'app_private.apply_idr_peg_on_repayment'),
            sqlBody(sql, 'app_private.apply_idr_peg_on_repayment')
         )
      ).toEqual([[oldLimit, newLimit]]);
      expect(
         changed(
            sqlBody(await read('supabase/migrations/20261107140000_indonesia_manual_payouts.sql'), 'app_private.link_credit_facility_loan'),
            sqlBody(sql, 'app_private.link_credit_facility_loan')
         )
      ).toEqual([
         [
            "OR (coalesce(NEW.loan_amount, 0) < 15 AND NEW.market IS DISTINCT FROM 'ID') THEN",
            "OR (coalesce(NEW.loan_amount, 0) < 10 AND NEW.market IS DISTINCT FROM 'ID') THEN"
         ]
      ]);
      // notify_limit_up: the live body is the repo's without one comment line; the number in "from" is the only change
      // to what it sends.
      const notifyBefore = sqlBody(await read('supabase/migrations/20261125180000_limit_up_messages.sql'), 'private.notify_limit_up')
         .split('\n')
         .filter((line) => !line.includes("Never block the limit change itself because a message couldn't be queued."))
         .join('\n');
      // Spec 6p adds one guard at the top (a claim sends no "your limit went up": they are looking at it). It is
      // checked word for word and taken out; the rest must still differ by the number alone.
      const claimGuard = [
         '   -- A claim (public.claim_limit_increase): the borrower was told when the raise was earned and is looking',
         '   -- at it now. Nothing more is sent.',
         "   if current_setting('moodeng.limit_claiming', true) = '1' then",
         '      return new;',
         '   end if;',
         ''
      ].join('\n');
      const notifyNow = sqlBody(sql, 'private.notify_limit_up');
      expect(notifyNow.split(claimGuard)).toHaveLength(2);
      expect(notifyNow.indexOf(claimGuard)).toBe(notifyNow.indexOf('begin\n') + 'begin\n'.length);
      expect(changed(notifyBefore, notifyNow.replace(claimGuard, ''))).toEqual([
         ["'from', greatest(coalesce(old.cs, 15), 15),", "'from', greatest(coalesce(old.cs, 15), 10),"]
      ]);
      // The loan-request gate was never in a migration (its live body was read from the database); here: its one rule.
      const gate = sqlBody(sql, 'public.enforce_borrower_credit_limits');
      expect(gate).toContain('v_effective_limit := least(greatest(coalesce(nullif(greatest(v_cs, 0), 0), 15), 10), 135);');
      expect(gate).not.toContain('greatest(coalesce(v_cs, 0), 15)');
      // The same default-and-floor in every SQL place that reads a limit.
      expect(sqlBody(sql, 'app_private.set_loan_limit_when_requested')).toContain(
         'case when v_cs is null or v_cs <= 0 then 15 else greatest(v_cs, 10) end'
      );
   });
   it('DDL on loans / users waits at most 5 seconds for its lock (set local lock_timeout), in both migrations', async () => {
      for (const path of [HARDENING, MIGRATION]) {
         const sql = await read(path);
         const code = sql
            .split('\n')
            .filter((line) => !line.trimStart().startsWith('--'))
            .join('\n');
         // Every statement that needs a table lock on a busy table sits inside a DO block that first sets the timeout.
         const blocks = [...code.matchAll(/do \$ddl\$([\s\S]*?)\$ddl\$;/g)].map((m) => m[1]);
         expect(blocks.length, path).toBeGreaterThanOrEqual(2);
         for (const block of blocks) {
            expect(block, path).toMatch(/^\s*declare[\s\S]*?begin\s+set local lock_timeout = '5s';/);
            expect(block, path).toContain("perform set_config('lock_timeout', v_before, true);");
         }
         const outside = blocks.reduce((rest, block) => rest.replace(block, ''), code);
         expect(outside, path).not.toMatch(
            /alter\s+table\s+public\.(loans|users|limit_boost_spins|borrower_limit_ceilings)\b(?!\s+enable row level security)/i
         );
         expect(outside, path).not.toMatch(/(create|drop)\s+trigger\b/i);
         expect(outside, path).not.toMatch(/references\s+public\.loans/i);
      }
   });
   it("nothing a borrower's own write runs calls into app_private (they cannot; it would fail every save)", async () => {
      const sql = await read(MIGRATION);
      const guard = sqlBody(sql, 'app_private.guard_ladder_inputs');
      expect(guard).not.toMatch(/app_private\./);
      expect(sql).not.toMatch(/function app_private\.guard_ladder_inputs\(\)[\s\S]{0,120}security definer/);
      // The limit-at-request trigger is SECURITY DEFINER (it runs as its owner, who can reach app_private) and
      // self-contained for the limit. Since 2026-11-30 it also saves the tier at request: exactly ONE call
      // into app_private (save_loan_request_tier), inside its own block that swallows any error (the tier is
      // then left out and the request still goes through). supabase/tests/ladder5.test.sql proves it with a
      // borrower's own insert.
      const atRequest = sqlBody(sql, 'app_private.set_loan_limit_when_requested');
      expect(sql).toMatch(/function app_private\.set_loan_limit_when_requested\(\)[\s\S]{0,120}security definer/);
      expect(atRequest.match(/app_private\./g) ?? []).toHaveLength(1);
      expect(atRequest).toMatch(
         /begin\s+perform app_private\.save_loan_request_tier\(new\.id, new\.borrower_user_id\);\s+exception when others then\s+null;\s+end;/
      );
      // The tier is TEAM ONLY: it lives in its own table with no borrower grants, never on public.loans (a
      // borrower reads their own loans row, and record_loan_payment hands the whole row back).
      expect(sql).not.toMatch(/tier_when_requested/);
      expect(sql).not.toMatch(/alter table public\.loans add column[^;]*tier/i);
      expect(sql).toMatch(/create table if not exists public\.loan_request_tiers/);
      expect(sql).toMatch(/alter table public\.loan_request_tiers enable row level security;/);
      expect(sql).toMatch(/revoke all on public\.loan_request_tiers from public, anon, authenticated;/);
      // The helper itself never raises either.
      expect(sqlBody(sql, 'app_private.save_loan_request_tier')).toMatch(/exception when others then\s+null;\s+end;/);
      // The limit itself is still worked out with nothing from app_private.
      expect(atRequest).toMatch(/new\.limit_when_requested := case when v_cs is null or v_cs <= 0 then 15 else greatest\(v_cs, 10\) end;/);
   });
   it('the database checks on time itself, on every rule, and tells the borrower: the growth step answers none / late and my_limit_notice carries "late"', async () => {
      const sql = await read(MIGRATION);
      const core = sqlBody(sql, 'app_private.apply_loan_progression_core_at');
      // the tier rule: late is decided before "full" or "early" (no step and no spin for a late loan)
      expect(core).toMatch(
         /when not coalesce\(app_private\.is_loan_repaid_on_time\(l\), false\) then 'late'\s+when l\.repaid_at >= coalesce\(app_private\.loan_reward_from_at\(l\)/
      );
      // the +$10 step and the first spin ladder: the same test, legacy joiners and Indonesia excepted (D1)
      expect(core.match(/if not v_late_grows and not coalesce\(app_private\.is_loan_repaid_on_time\(l\), false\) then/g) ?? []).toHaveLength(2);
      expect(core).not.toMatch(/if not v_legacy and not coalesce\(app_private\.is_loan_repaid_on_time/);
      expect(core).toMatch(/u\.market = 'ID' and app_private\.is_id_exempt\(u\.id\)\s+into v_raw, v_paused, v_status, v_joined, v_verified, v_late_grows/);
      expect(core).toMatch(/v_late_grows := v_legacy or coalesce\(v_late_grows, false\);/);
      // the bigger old step is still the join date alone
      expect(core).toMatch(/if p_step_to > v_cs \+ \(case when v_legacy then 20 else 10 end\) then/);
      const notice = sqlBody(sql, 'app_private.my_limit_notice_ladder');
      expect(notice).toMatch(/'late', \(select at from late\) is not null,\s+'late_since', \(select at from late\)/);
      expect(notice).toMatch(/and not rule\.legacy and not rule\.tier1/);
      // "legacy" in the notice = late still grows: the join date, or Indonesia
      expect(notice).toMatch(/< app_private\.ladder_legacy_before\(\)\)\s+or coalesce\(u\.market = 'ID' and app_private\.is_id_exempt\(u\.id\), false\)\) as legacy/);
   });
   it('the 7-argument growth step and the 3-argument ceiling setter are dropped before their replacements exist', async () => {
      const sql = await read(MIGRATION);
      expect(sql).toContain(
         'drop function if exists public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean);'
      );
      expect(sql).toContain('drop function if exists public.admin_set_limit_ceiling(uuid, numeric, text);');
      expect(sql).toMatch(
         /grant execute on function public\.apply_loan_progression\(uuid, text, numeric, numeric, numeric\) to service_role;/
      );
      expect(sql).toMatch(
         /revoke all on function public\.apply_loan_progression\(uuid, text, numeric, numeric, numeric\) from public, anon, authenticated;/
      );
   });
});
