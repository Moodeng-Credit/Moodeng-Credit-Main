import { useEffect, useState } from 'react';

import { MessageCircle } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, useNavigate } from 'react-router-dom';

import RecordLinkOffRow from '@/components/creditRecord/RecordLinkOffRow';
import { SecondaryAction, StatusCard, type StatusCardProps, StatusFact, StatusProgress } from '@/components/statusCard/StatusCard';

import { useDefaultedBorrowerSupport } from '@/hooks/useDefaultedBorrowerSupport';
import { useOldLoanPlan } from '@/hooks/useOldLoanPlan';
import { useRepayWalletUsdc } from '@/hooks/useRepayWalletUsdc';

import { formatCurrency } from '@/utils/decimalHelpers';

import { externalLinkTarget, messengerSupportLink } from '@/config/contactVerification';
import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { MY_RECORD_SAMPLES } from '@/lib/creditRecordSample';
import { oldLoanSample } from '@/lib/oldLoanPlan';
import { decideOverdueWalletState, parseOverdueMock } from '@/lib/overdueWalletState';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { fetchUser, logoutUser } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';
import type { AccountStatus } from '@/types/authTypes';
import OldLoanCard from '@/views/dashboard-v2/components/OldLoanCard';
import WrongNetworkCard from '@/views/dashboard-v2/components/WrongNetworkCard';
import { CONNECT_HIPPOS } from '@/views/dashboard/components/connectKit';

type MockStatus = Extract<AccountStatus, 'blocked' | 'banned'>;
const isPreviewHost = () =>
   window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.hostname.endsWith('.vercel.app');

const getMockStatus = (): MockStatus | null => {
   const mockStatus = new URLSearchParams(window.location.search).get('mockStatus');
   if (!isPreviewHost()) return null;
   return mockStatus === 'blocked' || mockStatus === 'banned' ? mockStatus : null;
};

const usd = (amount: number) => `$${formatCurrency(amount)}`;

const PAGE_CLASS = 'relative min-h-screen bg-[#fffaf0] px-4 pb-10 pt-3 text-[#2b2116] dark:bg-[#100d17] dark:text-[#f5efe3]';

export default function AccountRestrictedPage() {
   const dispatch = useDispatch<AppDispatch>();
   const navigate = useNavigate();
   const { user, username, isAuthChecked } = useSelector((state: RootState) => state.auth);
   const userLoansFetchedAt = useSelector((state: RootState) => state.loans.userLoansFetchedAt);
   const [isRecoveringSession, setIsRecoveringSession] = useState(false);
   const [isSigningOut, setIsSigningOut] = useState(false);
   const [isOldLoanClosed, setIsOldLoanClosed] = useState(false);
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const mockStatus = getMockStatus();
   // Preview hosts only: ?mockOverdue=17&mockBalance=0|8|20 shows each overdue state without an account.
   const overdueMock = mockStatus ? null : parseOverdueMock(window.location.search, isPreviewHost());
   const isMocked = Boolean(mockStatus || overdueMock);
   const status = mockStatus ?? (overdueMock ? undefined : user?.accountStatus);
   const isRestricted = status === 'blocked' || status === 'banned';
   const defaultedBorrower = useDefaultedBorrowerSupport(!isMocked && isAuthChecked ? user?.id : null, userLoansFetchedAt);
   const overdueAmount = overdueMock ? overdueMock.overdueAmount : defaultedBorrower.support.overdueAmount;
   const isDefaultedBorrower = overdueAmount > 0;
   // A blocked (watchlisted) borrower can still repay any open loan.
   const canRepay = isDefaultedBorrower || (status === 'blocked' && (defaultedBorrower.support.openAmount ?? 0) > 0);
   const hasProfileSession = Boolean(user?.id && username);
   const isCheckingAuth = !isMocked && (!isAuthChecked || isRecoveringSession);
   const isMissingSession = !isMocked && isAuthChecked && !isRecoveringSession && !hasProfileSession;
   const isCheckingDefaultedLoans = !isMocked && Boolean(user?.id) && defaultedBorrower.isLoading;
   const hasDefaultedCheckError = !isMocked && Boolean(user?.id) && Boolean(defaultedBorrower.error);
   // The USDC in the wallet /repay pays from, so the card can say if their money is in. Null = not known.
   const liveUsdcBalance = useRepayWalletUsdc(!isMocked && isDefaultedBorrower && hasProfileSession);
   const usdcBalance = overdueMock ? overdueMock.usdcBalance : liveUsdcBalance;
   // We offered to close their old loan (src/lib/oldLoanPlan.ts). A late borrower never gets to Home, where that card
   // is, so it stands here. Preview hosts: ?mockOverdue=16.5&mockBalance=0&oldloan=offered|high.
   const liveOldLoan = useOldLoanPlan(!isMocked && hasProfileSession && !isRestricted);
   const mockOldLoan = overdueMock ? new URLSearchParams(window.location.search).get('oldloan') : null;
   const oldLoan = mockOldLoan ? oldLoanSample(mockOldLoan) : liveOldLoan;
   const offeredPlan = isDefaultedBorrower && !isRestricted && oldLoan?.status === 'offered' ? oldLoan : null;
   // m.me never opens Messenger from Android Chrome, so Android gets the app link to our chat.
   const supportLink = messengerSupportLink(
      isDefaultedBorrower ? EXTERNAL_LINKS.support.messengerDefaulted : EXTERNAL_LINKS.support.messenger
   );

   const handleSignOut = async () => {
      if (isSigningOut) return;
      setIsSigningOut(true);
      await dispatch(logoutUser());
      navigate('/sign-in', { replace: true });
   };

   useEffect(() => {
      if (isMocked || !isAuthChecked || user?.id || !isSupabaseBrowserConfigured()) {
         return;
      }

      let isMounted = true;
      setIsRecoveringSession(true);

      const recoverSession = async () => {
         const supabase = getSupabaseBrowserClient();
         const {
            data: { session }
         } = await supabase.auth.getSession();

         if (session?.user) {
            await dispatch(fetchUser()).unwrap();
         }
      };

      recoverSession()
         .catch((error) => {
            console.error('Failed to recover account support session:', error);
         })
         .finally(() => {
            if (isMounted) {
               setIsRecoveringSession(false);
            }
         });

      return () => {
         isMounted = false;
      };
   }, [dispatch, isAuthChecked, isMocked, user?.id]);

   if (
      !isMocked &&
      isAuthChecked &&
      hasProfileSession &&
      !isRestricted &&
      !isDefaultedBorrower &&
      !isCheckingDefaultedLoans &&
      !hasDefaultedCheckError
   ) {
      return <Navigate to="/dashboard" replace />;
   }

   // Blank only until the first answer. A refresh (after a payment, say) keeps the card it already explains; with nothing
   // to explain yet it waits as before, because the answer may send them to the dashboard.
   const isFirstLoanCheck = !isMocked && Boolean(user?.id) && !defaultedBorrower.checked;
   if (isOldLoanClosed || isCheckingAuth || isFirstLoanCheck || (isCheckingDefaultedLoans && !isDefaultedBorrower && !isRestricted)) {
      return <main className={PAGE_CLASS} aria-label="Loading account support" />;
   }

   const goRepay = () => navigate('/repay');
   const support: StatusCardProps['secondary'] = {
      label: 'Message Support',
      href: supportLink,
      target: externalLinkTarget(supportLink),
      icon: <MessageCircle className="size-[18px]" aria-hidden="true" />
   };

   // Every sentence is one string (not pieces around a number) so the on-screen translator can match it.
   const card: StatusCardProps = (() => {
      if (isMissingSession) {
         return {
            eyebrow: 'Account support',
            title: 'Sign in to view account support',
            line: 'Your session is not active in this browser. Sign in again, or message Moodeng Credit support if you need help.',
            primary: { label: 'Sign In', tone: 'plain', onClick: () => navigate('/sign-in') },
            secondary: support
         };
      }
      if (hasDefaultedCheckError) {
         return {
            eyebrow: 'Account support',
            title: 'We could not confirm your account status.',
            line: 'We could not load the repayment details for this account. Message Moodeng Credit support so we can review it.',
            primary: canRepay ? { label: 'Repay Now', onClick: goRepay } : undefined,
            secondary: support
         };
      }
      if (!isDefaultedBorrower) {
         return {
            eyebrow: 'Account support',
            title: `Your account is currently ${status === 'banned' ? 'banned' : 'blocked'}.`,
            line: 'If you think this is a mistake, message Moodeng Credit support on Messenger. We can review your account from there.',
            primary: canRepay ? { label: 'Repay Now', onClick: goRepay } : undefined,
            secondary: support
         };
      }

      // Overdue: say where their money stands and the one next step. /repay has the how-to.
      const wallet = decideOverdueWalletState(overdueAmount, usdcBalance);
      const lateLoan = <StatusFact label="Late loan" value={usd(overdueAmount)} />;
      if (wallet.kind === 'empty') {
         return {
            image: CONNECT_HIPPOS.missed,
            title: 'No USDC yet',
            line: 'Your Moodeng wallet is empty.',
            children: (
               <>
                  {lateLoan}
                  <StatusFact label="You have" value={usd(0)} tone="muted" />
               </>
            ),
            primary: { label: 'Show me how', onClick: goRepay },
            secondary: support
         };
      }
      if (wallet.kind === 'partial') {
         return {
            image: CONNECT_HIPPOS.waiting,
            title: `${usd(wallet.have)} in, ${usd(wallet.toGo)} to go`,
            line: 'Add the rest to pay your late loan.',
            children: (
               <>
                  {lateLoan}
                  <StatusFact label="You have" value={usd(wallet.have)} tone="good" />
                  <StatusProgress value={wallet.progress} label={`${usd(wallet.have)} of ${usd(overdueAmount)}`} />
               </>
            ),
            primary: { label: `Add ${usd(wallet.toGo)} more`, onClick: goRepay },
            secondary: support
         };
      }
      if (wallet.kind === 'enough') {
         return {
            image: CONNECT_HIPPOS.approved,
            title: `Your ${usd(wallet.have)} is here`,
            line: 'Pay your late loan to borrow again.',
            children: lateLoan,
            primary: { label: `Pay ${usd(overdueAmount)} now`, onClick: goRepay },
            secondary: support
         };
      }
      return {
         image: CONNECT_HIPPOS.missed,
         title: 'Your loan is late',
         line: 'Pay it to borrow again.',
         children: lateLoan,
         primary: { label: 'Pay Now', onClick: goRepay },
         secondary: support
      };
   })();

   return (
      <main className={PAGE_CLASS}>
         <div className="mx-auto flex w-full max-w-[440px] flex-col gap-4">
            <div className="flex min-h-11 items-center justify-between gap-3">
               <div data-i18n-skip className="flex min-w-0 items-center gap-2">
                  <img alt="" aria-hidden="true" className="size-7 rounded-full" src="/moodenglogo.webp" />
                  <span className="truncate text-[15px] font-extrabold tracking-[-0.01em]">Moodeng Credit</span>
               </div>
               {hasProfileSession ? (
                  <button
                     type="button"
                     onClick={handleSignOut}
                     disabled={isSigningOut}
                     className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-[#ecdfb8] bg-white px-4 text-[14px] font-bold text-[#6b4a00] transition-opacity hover:opacity-90 disabled:opacity-60 dark:border-[#4a3d1c] dark:bg-[#1c1710] dark:text-[#ffd36b]"
                  >
                     {isSigningOut ? 'Signing out...' : 'Log out'}
                  </button>
               ) : null}
            </div>
            {/* Overdue borrowers land here, not on the dashboard: USDC they sent on the wrong network (e.g. Ethereum)
                comes home with one tap. Renders nothing otherwise. */}
            <div className="empty:hidden [&>section]:mx-0">
               <WrongNetworkCard language="en" />
            </div>
            {offeredPlan ? (
               <div>
                  <OldLoanCard
                     locale={locale}
                     // A full load: Home, the limit and the late check all start again with the old loan closed.
                     onStarted={() => {
                        setIsOldLoanClosed(true);
                        window.location.assign('/dashboard');
                     }}
                     plan={offeredPlan}
                     preview={isMocked}
                  />
                  <div className="mt-3 flex flex-col">
                     <SecondaryAction alone={false} label="Repay Now" onClick={goRepay} />
                     <SecondaryAction alone={false} {...support} />
                  </div>
               </div>
            ) : (
               <StatusCard {...card} />
            )}
            {/* Held here, the home screen's "My record" card is out of reach: a shared record link can still be turned
                off (credit record, switch off by default). Renders nothing without a live link. Preview: ?recordLink */}
            {hasProfileSession ? (
               <RecordLinkOffRow />
            ) : isPreviewHost() && new URLSearchParams(window.location.search).has('recordLink') ? (
               <RecordLinkOffRow preview={MY_RECORD_SAMPLES.shared} />
            ) : null}
         </div>
      </main>
   );
}
