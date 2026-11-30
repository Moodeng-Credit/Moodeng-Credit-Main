import { useState } from 'react';

import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';

import OtherAccountCard from '@/components/OtherAccountCard';

import { clearOtherAccountCache, useOtherAccount, useSwitchToOtherAccount } from '@/hooks/useOtherAccount';

import { useLocalization } from '@/i18n';
import { sayNotMe } from '@/lib/otherAccount';
import type { RootState } from '@/store/store';

// Sign-up / registration: this person already has a Moodeng account (proven by the phone number, Messenger,
// WhatsApp or ID they just verified — see lib/otherAccount). One kind card over the page: sign in to that
// account, or "This isn't me" (the team hears, they carry on). The server only answers for accounts still in
// registration (never approved, never funded) and only on the switch (duplicate_account_help); otherwise
// this renders nothing at all.

// "This isn't me" sticks for this browser session (the gate remounts on every page), even before the server
// has recorded it.
const NOT_ME_KEY = 'md_dup_not_me';
const saidNotMe = (userId: string | undefined) => {
   try {
      return Boolean(userId) && window.sessionStorage.getItem(NOT_ME_KEY) === userId;
   } catch {
      return false;
   }
};
const rememberNotMe = (userId: string) => {
   try {
      window.sessionStorage.setItem(NOT_ME_KEY, userId);
   } catch {
      // Storage blocked: the server's record keeps it hidden from the next check on.
   }
};

// Pages where the card never shows: signing in / out, the team's pages, the sign-in hand-offs.
const QUIET_PATHS = /^\/(sign-in|sign-up|sign-out|login|signup|auth|auth-success|admin|reset-password|forgot-password|mfa-challenge)(\/|$)/;

export function DuplicateAccountGate() {
   const user = useSelector((state: RootState) => state.auth.user);
   const { locale } = useLocalization();
   const { pathname } = useLocation();
   const [hidden, setHidden] = useState(() => saidNotMe(user?.id));
   const { busy, go } = useSwitchToOtherAccount();
   const eligible =
      Boolean(user?.id) &&
      user?.userRole !== 'lender' &&
      user?.loanAccessStatus !== 'approved' &&
      user?.loanAccessStatus !== 'rejected' &&
      !QUIET_PATHS.test(pathname);
   // Asks again when they prove something new (a Messenger code reached the bot, WhatsApp verified, the ID check).
   const recheckKey = `${user?.hasMessengerLink ? 1 : 0}${user?.whatsappVerified ? 1 : 0}${user?.hasVerifiedContact ? 1 : 0}${user?.isDidit === 'ACTIVE' ? 1 : 0}`;
   const info = useOtherAccount(user?.id, 'signup', eligible && !hidden, recheckKey);
   if (!eligible || hidden || !info.hasOther || saidNotMe(user?.id)) return null;

   const lang = locale === 'fil' ? 'fil' : 'en';
   return (
      <div
         role="dialog"
         aria-modal="true"
         aria-label={lang === 'fil' ? 'May Moodeng account ka na' : 'You already have a Moodeng account'}
         className="fixed inset-0 z-[70] flex items-end justify-center overflow-y-auto bg-[#F6F3FA] px-4 pb-6 pt-6 dark:bg-[#08040f] sm:items-center"
      >
         <OtherAccountCard
            variant="signup"
            info={info}
            lang={lang}
            busy={busy}
            className="w-full max-w-[400px]"
            onSignIn={() => void go(info.method, 'signup')}
            onNotMe={() => {
               setHidden(true);
               if (user?.id) rememberNotMe(user.id);
               void sayNotMe().finally(clearOtherAccountCache);
            }}
         />
      </div>
   );
}
