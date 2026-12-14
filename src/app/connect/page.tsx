import { useState } from 'react';

import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useMissingContactLines } from '@/components/ContactLinesCard';
import { useDefaultedBorrowerSupport } from '@/hooks/useDefaultedBorrowerSupport';
import { useMustConnect } from '@/hooks/useMustConnect';
import { connectAsksWhatsApp } from '@/lib/mustConnectGate';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';
import ContactsStep from '@/views/dashboard/components/ContactsStep';

// moodeng.app/connect — one link to connect Messenger (with its ID) outside the loan form. For borrowers
// who are missing it: sent here by the home pages (lib/mustConnectGate), by the team ("tap this to
// connect"), and from the "1 thing before your next loan" card. Uses the same step as the loan form, so
// what they see and how it's checked are identical. ?next=loan → back to their request.
// WhatsApp (George, 2026-12-14) is asked when they apply, not before: here only with ?next=loan, or for
// someone who arrives with Messenger already connected (see connectAsksWhatsApp).
export default function ConnectLinesPage() {
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();
   const [params] = useSearchParams();
   const user = useSelector((state: RootState) => state.auth.user);
   const missing = useMissingContactLines();
   const [done, setDone] = useState(false);
   // Decided once, on arrival: connecting Messenger here must end on "all set", not on a WhatsApp ask.
   const [arrivedMissingMessenger, setArrivedMissingMessenger] = useState<boolean | null>(null);
   if (user && arrivedMissingMessenger === null) setArrivedMissingMessenger(missing.messenger);
   const backToLoan = params.get('next') === 'loan';
   const leave = () => navigate(backToLoan ? '/request-board?applyLoan=1' : '/dashboard');
   // Must connect (lib/mustConnectGate): the dashboard would send them straight back here, so the quiet
   // way out goes somewhere that stays open: paying their loan if they have one, else their account page.
   const loans = useDefaultedBorrowerSupport(user?.id ?? null);
   const restricted = loans.checked ? user?.accountStatus === 'blocked' || user?.accountStatus === 'banned' || loans.support.overdueAmount > 0 : null;
   const must = useMustConnect(restricted);
   const owes = (loans.support.openAmount ?? 0) > 0;

   if (!user) return null;

   const askWhatsApp = connectAsksWhatsApp({ applying: backToLoan, messengerMissing: arrivedMissingMessenger ?? missing.messenger });

   if (done || (!missing.messenger && (user.whatsappVerified || !askWhatsApp))) {
      return (
         <main className="mx-auto flex min-h-screen w-full max-w-modal flex-col justify-center gap-6 bg-gradient-to-b from-[#fbfafd] to-white px-5 py-8 dark:from-[#08040f] dark:via-[#12091f] dark:to-[#08040f]">
            <ConnectHero image={CONNECT_HIPPOS.hello} title="You're all set ✅" subtitle={user.whatsappVerified ? "Messenger and WhatsApp are connected. That's everything we need." : 'Messenger is connected. We ask for WhatsApp when you request a loan.'} />
            <PrimaryButton onClick={leave}>{backToLoan ? 'Back to my loan request' : 'Go to dashboard'}</PrimaryButton>
         </main>
      );
   }

   return (
      <main className="mx-auto flex min-h-screen w-full max-w-modal flex-col bg-gradient-to-b from-[#fbfafd] to-white dark:from-[#08040f] dark:via-[#12091f] dark:to-[#08040f]">
         <ContactsStep
            requireAllLines
            whatsappLater={!askWhatsApp}
            userId={user.id}
            source="connect_link"
            backLabel={must ? (owes ? 'Pay my loan' : 'My account') : 'Later'}
            onBack={must ? () => navigate(owes ? '/repay' : '/account') : leave}
            onContinue={() => {
               setDone(true);
               void dispatch(fetchUser());
            }}
            intro={<ConnectHero image={CONNECT_HIPPOS.hello} title={askWhatsApp ? 'Connect Messenger + WhatsApp' : 'Connect Messenger'} subtitle={must ? 'Do this first. Takes 1 minute.' : 'So we can reach you about your loan. Takes 1 minute.'} />}
         />
      </main>
   );
}
