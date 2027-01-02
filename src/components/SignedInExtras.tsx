import { AccountMergeGate } from '@/components/AccountMergeGate';
import { DuplicateAccountGate } from '@/components/DuplicateAccountGate';
import { ExpiredLoanRequestNotifier } from '@/components/ExpiredLoanRequestNotifier';
import { LenderFundingPrompt } from '@/components/funding/LenderFundingPrompt';
import { GuestAccountGate } from '@/components/GuestAccountGate';
import { NewUserPauseGate } from '@/components/NewUserPauseGate';
import { SocialContactRequiredNotifier } from '@/components/SocialContactRequiredNotifier';
import { KycDeclinedNotifier } from '@/components/verification/KycDeclinedNotifier';
import { VerifiedCelebrationNotifier } from '@/components/verification/VerifiedCelebrationNotifier';

import { lateComponent } from '@/lib/lateComponent';

const LenderHomeScreenPushPrompt = lateComponent(() => import('@/components/funding/LenderHomeScreenPushPrompt').then((m) => m.default));

// What lies over the pages of somebody who is signed in, each with its own rule for who sees it. App.tsx loads it as one file, only for them
// (lateComponent): somebody who opens the first screen or signs up never downloads it. Nothing in here may be needed before there is a user.

export default function SignedInExtras({ lenderId }: { /** A signed-in lender, once the sign-in is checked. */ lenderId: string | null }) {
   return (
      <>
         {/* Guests (email-first sign-up) confirm their email + set a password after connecting Facebook. */}
         <GuestAccountGate />
         {/* Two accounts, one person: "You already have a Moodeng account" (switch duplicate_account_help). */}
         <DuplicateAccountGate />
         {/* New sign-ups paused until NEW_USER_PAUSE_UNTIL: Moodeng's maintenance screen for anyone not approved yet. */}
         <NewUserPauseGate />
         {/* Approved on another account? Move this Facebook there (switch account_merge). */}
         <AccountMergeGate />
         <ExpiredLoanRequestNotifier />
         <SocialContactRequiredNotifier />
         <VerifiedCelebrationNotifier />
         <KycDeclinedNotifier />
         <LenderFundingPrompt />
         {/* iPhone lenders who followed the Add to Home Screen guide: one tap to turn push on. */}
         {lenderId ? <LenderHomeScreenPushPrompt userId={lenderId} /> : null}
      </>
   );
}
