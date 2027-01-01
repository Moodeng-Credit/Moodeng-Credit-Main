import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { useDispatch, useSelector } from 'react-redux';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAccount, useDisconnect } from 'wagmi';

import { PRE_KYC_CONNECT_PATH, usePreKycGate } from '@/hooks/usePreKycGate';
import { useWalletMadeAtSend } from '@/hooks/useWalletMadeAtSend';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { ID_PATHS } from '@/lib/idTrack';
import { isUserVerified, isVerificationPending } from '@/lib/isUserVerified';
import { clearPendingSharedRequestId, getPendingSharedRequestId } from '@/lib/pendingSharedRequest';
import {
   areWalletAddressesEqual,
   formatWalletAddressShort,
   getBaseWalletLockStatus,
   getWalletProviderFromConnector,
   isBaseWalletProvider
} from '@/lib/walletProvider';
import { getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import { LoanStatus } from '@/types/loanTypes';
import { ID_WALLET_RETURN_TO } from '@/views/indonesia/idFlow';
import ConnectLoading from '@/views/onboarding/ConnectLoading';
import { OnboardingHeader } from '@/views/onboarding/OnboardingHeader';

export default function WalletConnected() {
   const navigate = useNavigate();
   const location = useLocation();
   const isPreview = import.meta.env.DEV && location.pathname.includes('wallet-connected-preview');
   const dispatch = useDispatch<AppDispatch>();
   const user = useSelector((state: RootState) => state.auth.user);
   const gloans = useSelector((state: RootState) => state.loans.loans.gloans);
   const { address, connector, isConnected, status } = useAccount();
   const { disconnect } = useDisconnect();
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const [loansLoading, setLoansLoading] = useState(true);
   const returnTo = (location.state as { returnTo?: string } | null)?.returnTo;
   const baseWalletLock = getBaseWalletLockStatus(user);
   const walletAtSend = useWalletMadeAtSend();
   const connectedProvider = getWalletProviderFromConnector({
      connectorId: connector?.id,
      connectorName: connector?.name
   });
   const isConnectedBaseAccount = isConnected && isBaseWalletProvider(connectedProvider);
   const isConnectedWrongProvider = isConnected && !isConnectedBaseAccount;
   const isConnectedWrongWallet =
      isConnectedBaseAccount && Boolean(baseWalletLock.address) && !areWalletAddressesEqual(address, baseWalletLock.address);

   // The Base Account lock is borrower-only: borrowers must connect (and stay on) a single
   // Base Account so loans/repayments are tied to one wallet. Lenders are deliberately NOT
   // locked to one wallet — they can use any connector, and fraud is handled by the detection
   // layer rather than by restricting the wallet here.
   const isBorrower = user?.userRole === 'borrower';
   // Wallet comes before KYC: an unverified borrower goes on to identity verification next, which
   // then returns them to wherever they were headed (e.g. their loan application). Anyone whose
   // ID is already in review skips this; the loan form shows them a "verification in progress" card.
   const needsVerification = !isPreview && isBorrower && !isUserVerified(user) && !isVerificationPending(user);
   // A new borrower meets the team first (Messenger + intro call, approved after it) — only then KYC.
   const preKycGate = usePreKycGate();
   const isWaiting = loansLoading || (needsVerification && preKycGate.isLoading);
   const hasActiveRequest = gloans.some(
      (loan) => loan.borrowerUser === user?.id && (loan.loanStatus === LoanStatus.REQUESTED || loan.loanStatus === LoanStatus.LENT)
   );

   // Mirror the early-return conditions below so the auto-return timer only fires when the
   // success view is actually the one being rendered (never behind a FailureView / redirect).
   const borrowerWalletCheckActive = !isPreview && isBorrower && status !== 'reconnecting';
   const showWalletFailure =
      borrowerWalletCheckActive &&
      (isConnectedWrongProvider ||
         isConnectedWrongWallet ||
         (!baseWalletLock.isConfirmedBorrowerWallet && !isConnectedBaseAccount));
   const isOnSuccessView = (isPreview || Boolean(user?.userRole)) && !showWalletFailure;

   const hasNavigatedRef = useRef(false);

   useEffect(() => {
      if (!user?.id) {
         setLoansLoading(false);
         return;
      }
      setLoansLoading(true);
      dispatch(getUserLoans({ userId: user.id })).finally(() => setLoansLoading(false));
   }, [user?.id, dispatch]);

   const goNext = useCallback(() => {
      // Guard against the auto-return timer and a manual tap both firing.
      if (hasNavigatedRef.current) return;
      hasNavigatedRef.current = true;
      if (isPreview) {
         navigate('/verify-world-id-preview', { replace: true });
         return;
      }
      // Affiliates get a wallet only so payouts have somewhere to go: back to their dashboard.
      if (user?.userRole === 'affiliate') {
         navigate('/affiliate', { replace: true });
         return;
      }
      if (returnTo === 'account-settings') {
         navigate('/account/settings', { replace: true });
         return;
      }
      // Indonesia track: the wallet is set up mid-onboarding, right before the Walt step.
      if (returnTo === ID_WALLET_RETURN_TO) {
         navigate(`${ID_PATHS.onboarding}?step=walt`, { replace: true });
         return;
      }
      // Next: meet the team (Messenger, bio, call). Anyone already through it carries on to wherever
      // they were headed — the ID check is part of sending their first loan request, not onboarding.
      if (needsVerification && preKycGate.isGated) {
         navigate(PRE_KYC_CONNECT_PATH, { replace: true, state: { returnTo } });
         return;
      }
      if (returnTo === 'loan-request') {
         navigate('/request-board', { replace: true, state: { openLoanRequest: true } });
         return;
      }
      if (returnTo === 'repay') {
         navigate('/repay', { replace: true });
         return;
      }
      if (returnTo === 'milestones') {
         navigate('/milestones', { replace: true });
         return;
      }
      if (returnTo === 'dashboard-credit-level') {
         navigate('/dashboard', { replace: true });
         return;
      }
      // A new user who arrived via a shared request link finishes onboarding straight onto that
      // request (not the generic board), completing the same return that sign-in already does.
      const pendingSharedRequestId = getPendingSharedRequestId();
      if (pendingSharedRequestId) {
         clearPendingSharedRequestId();
         navigate(`/request-board?highlight=${encodeURIComponent(pendingSharedRequestId)}`, { replace: true });
         return;
      }
      const destination = user?.userRole === 'borrower' && hasActiveRequest ? '/dashboard' : '/request-board';
      navigate(destination, { replace: true });
   }, [isPreview, returnTo, needsVerification, preKycGate.isGated, user, hasActiveRequest, navigate]);

   // Auto-return once the success view has settled (loans finished loading), so the borrower
   // doesn't have to tap "Next". The manual button still works; goNext's ref guards double-nav.
   useEffect(() => {
      if (isWaiting || !isOnSuccessView) return undefined;
      const timer = window.setTimeout(() => goNext(), 1800);
      return () => window.clearTimeout(timer);
   }, [isWaiting, isOnSuccessView, goNext]);

   if (!user?.userRole && !isPreview) {
      return <Navigate to="/onboarding/role" replace />;
   }

   if (!isPreview && isBorrower && status !== 'reconnecting') {
      if (isConnectedWrongProvider) {
         return (
            <FailureView
               title="Use Your Instant Wallet or a Base Account"
               body="Use your Moodeng Instant Wallet or a Base Account. Other wallets can’t be used to borrow."
               onRetry={() => navigate('/onboarding/wallet')}
            />
         );
      }

      if (isConnectedWrongWallet) {
         return (
            <FailureView
               title="Confirm Saved Base Account"
               body={
                  <>
                     This account uses <span data-i18n-skip>{`${formatWalletAddressShort(baseWalletLock.address)}.`}</span> Connect that one, or
                     change it in Account Settings.
                  </>
               }
               onRetry={() => {
                  disconnect();
                  navigate('/onboarding/wallet');
               }}
            />
         );
      }

      // An Openfort-locked borrower has a confirmed self-custodial wallet with no wagmi
      // connection — accept it here instead of demanding a Base Account.
      if (!baseWalletLock.isConfirmedBorrowerWallet && !isConnectedBaseAccount) {
         // Wallet last: none is missing, hers is made when she sends her request.
         if (walletAtSend.isLoading) return <ConnectLoading />;
         if (walletAtSend.later) return <Navigate to={PRE_KYC_CONNECT_PATH} replace state={{ returnTo }} />;
         return (
            <FailureView
               title={baseWalletLock.hasStoredWallet ? 'Confirm Your Base Account' : 'Wallet Not Added'}
               body={
                  !baseWalletLock.hasStoredWallet ? (
                     "We couldn't detect a wallet. Set up your Instant Wallet (or connect a Base Account if you prefer) to continue."
                  ) : locale === 'en' ? (
                     `Connect ${formatWalletAddressShort(baseWalletLock.address)} with Base Account so Moodeng can confirm the saved wallet before borrowing or repayment.`
                  ) : (
                     // The other languages: in pieces around the address, so the page can translate each.
                     <>
                        Use Base Account to connect <span data-i18n-skip>{`${formatWalletAddressShort(baseWalletLock.address)}.`}</span> Moodeng
                        needs to confirm the saved wallet before you borrow or repay.
                     </>
                  )
               }
               onRetry={() => navigate('/onboarding/wallet')}
            />
         );
      }
   }

   return (
      <div className="min-h-screen bg-gradient-to-b from-[#fbfafd] to-white dark:from-[#08040f] dark:via-[#12091f] dark:to-[#08040f] flex flex-col max-w-[440px] mx-auto w-full">
         <OnboardingHeader hideBack />

         <div className="flex flex-1 flex-col items-center justify-center px-md-4 text-center">
            {/* Instant Wallet: the grown-up hippo it just "grew" on the create screen, now holding the wallet. */}
            {baseWalletLock.isConfirmedOpenfort ? (
               <img
                  src="/hippos/wallet-grow/wallet-4-grown.webp"
                  alt="Hippo holding its new wallet"
                  className="mb-md-3 h-36 w-auto object-contain drop-shadow-[0_18px_40px_rgba(96,16,210,0.22)]"
               />
            ) : (
               <img src="/icons/clay/check-lg.webp" alt="Success" className="mb-md-3 size-[104px]" />
            )}
            <div className="mb-md-4 flex max-w-[360px] flex-col items-center gap-md-2">
               {/* Instant-wallet borrowers get instant-wallet words — "connected" is Base language. */}
               <h2 className="text-[32px] font-semibold leading-[1.12] text-md-heading">
                  {baseWalletLock.isConfirmedOpenfort ? 'Your Instant Wallet Is Ready' : 'Wallet Connected'}
               </h2>
               <p className="max-w-[360px] text-md-b1 font-medium leading-7 text-md-neutral-700">
                  {baseWalletLock.isConfirmedOpenfort
                     ? 'Loans you receive land right in the app — no other app needed. It also earns you Pandesal points.'
                     : 'Your wallet is used to earn Pandesal points and receive USDC loans.'}
               </p>
            </div>
            <button
               type="button"
               onClick={goNext}
               disabled={isWaiting}
               className="flex min-h-[56px] w-full items-center justify-center gap-md-1 rounded-[16px] bg-md-primary-1200 px-md-4 py-md-3 text-md-b1 font-semibold text-md-neutral-100 disabled:opacity-60"
            >
               {isWaiting ? 'Loading…' : needsVerification ? 'Continue' : returnTo === 'loan-request' ? 'Continue Application' : 'Next'}
               {isWaiting ? null : (
                  <span
                     className="block size-6 bg-md-neutral-100"
                     style={{
                        WebkitMaskImage: "url('/icons/chevron-right.svg')",
                        maskImage: "url('/icons/chevron-right.svg')",
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain'
                     }}
                  />
               )}
            </button>
         </div>
      </div>
   );
}

function FailureView({ title, body, onRetry }: { title: string; body: ReactNode; onRetry: () => void }) {
   return (
      <div className="min-h-screen bg-gradient-to-b from-[#fbfafd] to-white dark:from-[#08040f] dark:via-[#12091f] dark:to-[#08040f] flex flex-col max-w-[440px] mx-auto w-full">
         <OnboardingHeader title="Connection Failed" />

         <div className="flex flex-col flex-1 items-center justify-center px-md-4 gap-md-4">
            <div className="size-16 rounded-md-xl bg-md-red-100 inline-flex items-center justify-center">
               <span
                  className="block size-10 bg-md-red-500"
                  style={{
                     WebkitMaskImage: "url('/icons/close.svg')",
                     maskImage: "url('/icons/close.svg')",
                     WebkitMaskRepeat: 'no-repeat',
                     maskRepeat: 'no-repeat',
                     WebkitMaskPosition: 'center',
                     maskPosition: 'center',
                     WebkitMaskSize: 'contain',
                     maskSize: 'contain'
                  }}
               />
            </div>
            <h2 className="text-md-display text-md-heading text-center">{title}</h2>
            <p className="text-md-b1 font-medium text-md-neutral-700 text-center">{body}</p>
            <button
               type="button"
               onClick={onRetry}
               className="flex items-center justify-center gap-md-1 w-full px-md-4 py-md-3 rounded-md-lg bg-md-primary-1200 text-md-b1 font-semibold text-md-neutral-100"
            >
               Retry
            </button>
         </div>
      </div>
   );
}
