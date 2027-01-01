import clsx from 'clsx';
import { Link } from 'react-router-dom';

import type { ClaimableVoucher } from '@/lib/friendReferrals';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import type { VoucherState } from '@/views/dashboard-v2/dashboardV2Model';

const PILL_BUTTON =
   'flex h-9 w-[78px] shrink-0 items-center justify-center rounded-full text-[15px] font-semibold leading-6 transition-transform duration-150 active:scale-[0.94]';

/** Claim / Pending / Sent pill for an earned voucher. */
export function VoucherStatusPill({ state, onClaim }: { state: VoucherState; onClaim: () => void }) {
   if (state === 'claimable') return <ClaimVoucherButton onClaim={onClaim} />;
   if (state === 'loading')
      return <span className={clsx(PILL_BUTTON, 'animate-pulse bg-[#ece9f1] dark:bg-[#2a2235]')} aria-label="Loading voucher" />;
   if (state === 'rejected') {
      return (
         <Link to="/help" className={clsx(PILL_BUTTON, 'bg-[#fde8ea] text-[#d51728] dark:bg-[#3c171e] dark:text-[#ff8a96]')}>
            Help
         </Link>
      );
   }
   const label = state === 'sent' ? 'Sent' : state === 'pending' ? 'Pending' : 'Done';
   const tone = state === 'sent' || state === 'none' ? 'text-[#2f7a45] dark:text-[#70e4a6]' : 'text-[#8a5a00] dark:text-[#facc6b]';
   // A status, not a button: as a filled pill it was tapped and did nothing.
   return <span className={clsx('w-[78px] shrink-0 text-center text-[15px] font-semibold leading-6', tone)}>{label}</span>;
}

/** Gold "Claim" pill — same treatment as the "+10Pandesal" pill on the Verify banner. */
export function ClaimVoucherButton({ onClaim }: { onClaim: () => void }) {
   return (
      <button
         type="button"
         onClick={onClaim}
         className="flex h-9 w-[78px] shrink-0 items-center justify-center rounded-full bg-[#ffce1b] text-[15px] font-bold transition-transform duration-150 active:scale-[0.94] tracking-[-0.3px] text-[#704518] shadow-[0_-2px_1px_rgba(255,255,255,0.3),0_2px_1px_rgba(63,89,79,0.4)]"
      >
         Claim
      </button>
   );
}

function StepsBox({ title, steps }: { title: string; steps: string[] }) {
   return (
      <div className="rounded-[10px] bg-white/70 px-3 py-2.5">
         <p className="text-[14px] font-bold leading-[18px] text-[#3c8248]">{title}</p>
         <ol className="mt-1.5 flex flex-col gap-1.5">
            {steps.map((step, index) => (
               <li key={step} className="flex items-start gap-2 text-[14px] font-medium leading-[18px] text-[#594d65]">
                  <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#4aa256] text-[11px] font-bold text-white">
                     {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">{step}</span>
               </li>
            ))}
         </ol>
      </div>
   );
}

// One plain sentence per step so each translates as its own phrase.
const CLAIM_STEPS = [
   'Tap "Claim my reward" below.',
   'Pick your treat: Jollibee & more, or GrabMart.',
   'We send the voucher to your email and Messenger. Show the code at the store.'
];

/**
 * "You have ₱200 in rewards!": every reward waiting to be claimed, with how to claim. Claim opens the
 * Moo-Menu for the first one; the card stays until all are claimed.
 */
export function RewardsWaitingCard({ claimable, onClaim }: { claimable: ClaimableVoucher[]; onClaim: () => void }) {
   const total = claimable.reduce((sum, voucher) => sum + voucher.amountPhp, 0);
   return (
      <section
         className="mx-5 flex flex-col gap-3 rounded-[20px] px-3.5 py-3.5 shadow-[var(--dv2-shadow)]"
         style={{ backgroundImage: 'linear-gradient(90deg, #fff3a3 0%, #ffe27a 100%)' }}
         aria-label="Rewards waiting"
      >
         <div className="flex items-center gap-3">
            <DesignImage src={DASHBOARD_V2_ASSETS.coupon} className="h-12 w-12 shrink-0 object-contain" />
            <div className="min-w-0 flex-1">
               <p className="text-[18px] font-black italic leading-6 text-[#3c8248]">{`You have ₱${total} in rewards!`}</p>
               <p className="text-[14px] font-medium leading-[18px] text-[#6f7d1d]">
                  {/* One whole sentence, so every language can put the number where it belongs. */}
                  {claimable.length === 1 ? '1 food voucher is waiting for you' : `${claimable.length} food vouchers are waiting for you`}
               </p>
            </div>
         </div>
         <StepsBox title="How to claim" steps={CLAIM_STEPS} />
         <button
            type="button"
            onClick={onClaim}
            className="flex h-[38px] w-full items-center justify-center rounded-full bg-[#ffce1b] text-[15px] font-bold text-[#704518] shadow-[0_-2px_1px_rgba(255,255,255,0.3),0_2px_1px_rgba(63,89,79,0.4)]"
         >
            Claim my reward
         </button>
         {claimable.length > 1 ? (
            <p className="-mt-1 text-center text-[13px] font-medium leading-[16px] text-[#6f7d1d]">Claim them one at a time.</p>
         ) : null}
      </section>
   );
}
