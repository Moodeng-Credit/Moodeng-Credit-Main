import { useCallback, useEffect, useRef, useState } from 'react';

import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useDisconnect } from 'wagmi';

import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { holdLoanRequestThroughSignOut } from '@/lib/loanRequestDraft';
import { SIGN_IN_AGAIN } from '@/lib/web3/openfort/errors';
import { useOpenfort } from '@/lib/web3/openfort/OpenfortContext';
import { isCashoutHoldCode, isRetryableGateCode, WALLET_GATE_CODE } from '@/lib/web3/openfort/walletFaceGate';
import type { WalletSetupPhase } from '@/lib/web3/openfort/walletKit';
import { logoutUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import { ConnectHero, GhostButton, PrimaryButton, StepTrail } from '@/views/dashboard/components/connectKit';
import GrowingWalletHippo from '@/views/onboarding/GrowingWalletHippo';

// Wallet last (src/hooks/useWalletLast.ts): the very last step of sending a loan request. Everything
// else is done (terms, contacts, bio, proof, ID check) and they already tapped Send, so their Instant
// Wallet (Openfort, the same setup as /onboarding/wallet) is made by itself and the request then sends
// itself. If it fails, nothing they filled in is lost: the loan form keeps its draft, and one button
// tries again.

/** A word that it is still going, and then a way out: nothing else ends a setup whose answer never comes. */
const WALLET_SLOW_MS = 10_000;
const WALLET_STUCK_MS = 45_000;

export default function WalletLastStep({ onDone, onClose }: { onDone: (address: string) => void; onClose: () => void }) {
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();
   const openfort = useOpenfort();
   const { disconnectAsync } = useDisconnect();
   const [phase, setPhase] = useState<WalletSetupPhase | null>(null);
   const [busy, setBusy] = useState(true);
   const [wait, setWait] = useState<'short' | 'slow' | 'stuck'>('short');
   // One setup at a time: three quick taps on "Try again" asked the wallet service three times.
   const running = useRef(false);

   const create = async () => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      // Same as useCreateInstantWallet: drop any live wagmi session first, or useWalletSync re-locks
      // them onto that wallet instead of the new one.
      await disconnectAsync().catch(() => undefined);
      const address = await openfort.connect(setPhase, { quiet: true });
      if (address) {
         onDone(address);
         return;
      }
      running.current = false;
      setPhase(null);
      setBusy(false);
   };
   const createRef = useRef(create);
   createRef.current = create;
   useEffect(() => void createRef.current(), []);

   useEffect(() => {
      setWait('short');
      if (!busy) return undefined;
      const slow = window.setTimeout(() => setWait('slow'), WALLET_SLOW_MS);
      const stuck = window.setTimeout(() => setWait('stuck'), WALLET_STUCK_MS);
      return () => {
         window.clearTimeout(slow);
         window.clearTimeout(stuck);
      };
   }, [busy]);

   const signInAgain = useCallback(() => {
      const putBack = holdLoanRequestThroughSignOut();
      void dispatch(logoutUser()).finally(() => {
         putBack();
         window.location.replace('/sign-in');
      });
   }, [dispatch]);

   const { gateCode, error } = openfort;
   const subtitle = !busy
      ? 'Your request is saved.'
      : wait === 'stuck'
        ? 'This is taking too long. Your request is saved.'
        : wait === 'slow'
          ? 'Still working. Keep this page open.'
          : 'Your loan arrives here. It takes a few seconds.';

   const nextButton = () => {
      // The page's own wallet setup never answered: only a fresh page can start a new one. The form opens filled in again.
      if (busy) return <PrimaryButton onClick={() => window.location.reload()}>Try again</PrimaryButton>;
      if (isRetryableGateCode(gateCode)) {
         return (
            <PrimaryButton
               onClick={() =>
                  navigate(isCashoutHoldCode(gateCode) ? '/withdraw/face-check' : '/onboarding/wallet/face-check', {
                     state: { returnTo: 'loan-request' }
                  })
               }
            >
               Quick face check
            </PrimaryButton>
         );
      }
      // Refused for good (this face has a wallet on another account): trying again never helps, a person can.
      if (gateCode && gateCode !== WALLET_GATE_CODE.FACE_PENDING) {
         return (
            <PrimaryButton onClick={() => window.location.assign(EXTERNAL_LINKS.support.messengerNewUserPause)}>Message us</PrimaryButton>
         );
      }
      if (error === SIGN_IN_AGAIN) return <PrimaryButton onClick={signInAgain}>Sign in again</PrimaryButton>;
      return <PrimaryButton onClick={() => void create()}>Try again</PrimaryButton>;
   };

   return (
      <div className="fixed inset-0 z-[1200] flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true">
         <div
            className="connect-ui flex max-h-[100dvh] w-full max-w-[440px] flex-col gap-4 overflow-y-auto rounded-t-[24px] bg-white px-5 pb-8 pt-5 dark:bg-dv2-card sm:rounded-[24px]"
            data-testid="wallet-last-step"
         >
            <ConnectHero
               subtitle={<span aria-live="polite">{subtitle}</span>}
               title={busy ? 'Making your wallet' : 'Your wallet is not ready yet'}
               trail={<StepTrail current={2} steps={['Loan', 'ID check', 'Wallet', 'Live']} />}
            />
            <div className="flex justify-center">
               <GrowingWalletHippo phase={busy ? phase : null} />
            </div>
            {error && !busy ? <p className="text-center text-[15px] font-semibold text-[#c2410c] dark:text-[#ffb27a]">{error}</p> : null}
            {/* Its height stays while the wallet is made, so the sheet doesn't jump when a button comes. */}
            <div className="flex min-h-[54px] flex-col gap-2">
               {busy && wait !== 'stuck' ? null : nextButton()}
               {busy ? null : <GhostButton onClick={onClose}>Not now</GhostButton>}
            </div>
         </div>
      </div>
   );
}
