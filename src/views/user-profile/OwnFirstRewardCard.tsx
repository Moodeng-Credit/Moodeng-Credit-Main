// The own profile's "first on-time repayment" reward card (moved out of UserProfile.tsx, voucher-mode follow-up).
// Vouchers mode, or a real voucher of theirs (claimable / being sent / sent, e.g. one grandfathered at the switch):
// exactly the old "₱50 food voucher" card. Pandesal mode with no voucher: the Pandesal that replaced it, from the
// server — "Claim" while my_pandesal().claims holds it, "earned" once their streak shows a counted on-time repayment
// (get_my_rewards().streak.best, the same rule the reward uses), the lock only before that.
import { useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { ClaimVoucherButton } from '@/views/dashboard-v2/components/DashboardV2Sections';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import type { VoucherState } from '@/views/dashboard-v2/dashboardV2Model';
import { PANDESAL_KEYS, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { useFirstOnTimeClaim, useStreakRewardUnit } from '@/views/pandesal/entry';
import type { PandesalClaim } from '@/views/pandesal/types';

const CARD_STYLE = { backgroundImage: 'linear-gradient(90deg, #fff3a3 0%, #ffe27a 100%)' };
const CLAIM =
   'flex h-9 w-[78px] shrink-0 items-center justify-center rounded-full bg-[#ffce1b] text-[15px] font-bold transition-transform duration-150 active:scale-[0.94] tracking-[-0.3px] text-[#704518] shadow-[0_-2px_1px_rgba(255,255,255,0.3),0_2px_1px_rgba(63,89,79,0.4)]';

/** "Claim" for the Pandesal (claim_pandesal); only drawn while a claim waits, inside the app's query client. */
function ClaimPandesalButton({ claim, onDone }: { claim: PandesalClaim; onDone: (r: { claimed: number } | { note: string }) => void }) {
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const once = useOnce();
   return (
      <button
         type="button"
         disabled={once.busy}
         className={CLAIM}
         data-testid="own-reward-claim"
         onClick={() =>
            void once.run(async () => {
               const r = await api.claimPandesal(claim.id);
               if (!r.ok) {
                  // not_now / overdue / off / error: the reward waits.
                  onDone({ note: r.reason === 'overdue' ? 'Repay your loan first to claim it' : 'You can claim it a little later' });
                  return;
               }
               onDone({ claimed: r.claimed || claim.amount });
               void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
            })
         }
      >
         Claim
      </button>
   );
}

export function OwnFirstRewardCard({
   voucherState,
   streakBest,
   onClaimVoucher,
   enabled = true
}: {
   voucherState: VoucherState;
   /** get_my_rewards().streak.best: 1 or more = a repayment that counts for the reward (halfway rule, not late). */
   streakBest: number;
   onClaimVoucher: () => void;
   /** Read the rewards mode (the Pandesal entry); off = the voucher card exactly as before. */
   enabled?: boolean;
}) {
   const unit = useStreakRewardUnit(enabled);
   const claim = useFirstOnTimeClaim(enabled);
   const [claimed, setClaimed] = useState<number | null>(null);
   const [note, setNote] = useState<string | null>(null);

   if (voucherState === 'loading') return <div className="h-14 animate-pulse rounded-[12px] bg-[#fff8dc]" />;

   if (unit.kind === 'pandesal' && voucherState === 'none') {
      const amount = claimed ?? claim?.amount ?? unit.byStep[1] ?? null;
      const earned = claimed !== null || Boolean(claim) || streakBest >= 1;
      return (
         <div className="flex items-center gap-3 rounded-[12px] px-3 py-2.5" style={CARD_STYLE} data-testid="own-reward-card-pandesal">
            <DesignImage src={DASHBOARD_V2_ASSETS.pandesal} className="h-11 w-11 shrink-0 object-contain" />
            <div className="min-w-0 flex-1">
               <p className="text-[16px] font-black italic leading-5 text-[#3c8248]">{amount ? `${amount} Pandesal` : 'Pandesal'}</p>
               <p className="text-[13px] font-medium leading-[18px] text-[#6f7d1d]">
                  {note ??
                     (claimed !== null
                        ? 'Claimed: it’s in your Pandesal'
                        : earned
                          ? 'Earned from your first on-time repayment'
                          : 'Repay your first loan on time to earn it')}
               </p>
            </div>
            {claim && claimed === null ? (
               <ClaimPandesalButton
                  claim={claim}
                  onDone={(r) => {
                     if ('claimed' in r) {
                        setNote(null);
                        setClaimed(r.claimed);
                     } else setNote(r.note);
                  }}
               />
            ) : earned ? null : (
               <DesignImage src={DASHBOARD_V2_ASSETS.lock} className="h-5 w-5 shrink-0 object-contain" />
            )}
         </div>
      );
   }

   // food voucher, in the dashboard's yellow voucher style (vouchers mode, or a real voucher of theirs)
   return (
      <div className="flex items-center gap-3 rounded-[12px] px-3 py-2.5" style={CARD_STYLE}>
         <DesignImage src={DASHBOARD_V2_ASSETS.coupon} className="h-11 w-11 shrink-0 object-contain" />
         <div className="min-w-0 flex-1">
            <p className="text-[16px] font-black italic leading-5 text-[#3c8248]">₱50 food voucher</p>
            <p className="text-[13px] font-medium leading-[18px] text-[#6f7d1d]">
               {voucherState === 'claimable'
                  ? 'Earned from your first on-time repayment'
                  : voucherState === 'pending'
                    ? 'Claimed: we’re sending your code'
                    : voucherState === 'sent'
                      ? 'Sent to your mobile'
                      : 'Repay your first loan on time to unlock it'}
            </p>
         </div>
         {voucherState === 'claimable' ? (
            <ClaimVoucherButton onClaim={onClaimVoucher} />
         ) : voucherState === 'none' ? (
            <DesignImage src={DASHBOARD_V2_ASSETS.lock} className="h-5 w-5 shrink-0 object-contain" />
         ) : null}
      </div>
   );
}
