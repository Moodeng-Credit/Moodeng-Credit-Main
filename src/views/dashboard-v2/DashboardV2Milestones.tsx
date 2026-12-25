import { Fragment, useState } from 'react';

import clsx from 'clsx';
import { ChevronLeft } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import VerifyYourselfModal from '@/components/verification/VerifyYourselfModal';

import type { ClaimableVoucher } from '@/lib/friendReferrals';
import { isPreviewHost } from '@/lib/previewHost';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { VerifyIdentityBanner } from '@/views/dashboard-v2/components/DashboardV2Banners';
import { MilestonePopup } from '@/views/dashboard-v2/components/DashboardV2Popups';
import { VoucherStatusPill } from '@/views/dashboard-v2/components/DashboardV2Sections';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import {
   getVoucherState,
   milestoneIconIsCoupon,
   milestoneInMode,
   OWN_VOUCHER,
   STREAK_VOUCHERS,
   streakRewardText,
   type StreakRewardUnit,
   TIER_VOUCHERS,
   type VoucherState
} from '@/views/dashboard-v2/dashboardV2Model';
import DashboardV2PreviewBar from '@/views/dashboard-v2/DashboardV2Preview';
import { VoucherClaimPopup } from '@/views/dashboard-v2/DashboardV2Rewards';
import type { DashboardV2Milestone } from '@/views/dashboard-v2/types';
import { useDashboardV2Preview } from '@/views/dashboard-v2/useDashboardV2Preview';
// Pandesal hook: the reward words follow voucher_rewards (renders today's words unless the server says pandesal).
import { useStreakRewardUnit } from '@/views/pandesal/entry';

const PRIMARY_GRADIENT = 'linear-gradient(77.58deg, #9584ff 0.5%, #6b55f7 98.16%)';

/**
 * A streak / growth row's reward in Pandesal mode: the server's number (streak steps by step, growth rows by the
 * Pandesal they need: my_pandesal().reward_amounts), "Pandesal" alone while it is not known. Pure.
 */
export const pandesalRowReward = (row: { amountPhp: number; step: number | null; minPandesal: number | null }, unit: StreakRewardUnit) => {
   if (unit.kind !== 'pandesal' || row.step !== null || row.minPandesal === null) return streakRewardText(row.amountPhp, row.step, unit);
   const n = unit.byPandesal?.[row.minPandesal];
   return n ? `${n} Pandesal` : 'Pandesal';
};
const HIGHLIGHT_ROW =
   'bg-gradient-to-r from-[rgba(255,206,27,0.36)] from-[10.88%] to-transparent to-[108.81%] dark:from-[rgba(255,206,27,0.16)]';

function MilestoneRowAction({
   milestone,
   onGet,
   onClaim,
   voucherState
}: {
   milestone: DashboardV2Milestone;
   onGet: () => void;
   onClaim: () => void;
   voucherState: VoucherState;
}) {
   // The database decides voucher eligibility, so its answer wins over the milestone's own status.
   if (milestone.isVoucher && voucherState !== 'none') {
      return <VoucherStatusPill state={voucherState} onClaim={onClaim} />;
   }

   if (milestone.status === 'next') {
      return (
         <button
            type="button"
            onClick={onGet}
            className="flex h-[34px] w-[82px] shrink-0 items-center justify-center rounded-full text-[16px] font-semibold text-white"
            style={{ backgroundImage: PRIMARY_GRADIENT }}
         >
            Get
         </button>
      );
   }

   if (milestone.status === 'unlocked' && milestone.isVoucher) {
      return <VoucherStatusPill state={voucherState} onClaim={onClaim} />;
   }

   // Done is a status, not a button: quiet grey text (purple "Done" got tapped as if it did something, Dec 2026).
   if (milestone.status === 'unlocked') {
      return (
         <span className="flex w-[82px] shrink-0 items-center justify-center gap-1 text-[13px] font-normal text-[#8a8494] dark:text-[#9a92a8]">
            <DesignImage src={DASHBOARD_V2_ASSETS.verified} className="h-4 w-4" />
            Done
         </span>
      );
   }

   return (
      <span className="flex w-[82px] shrink-0 justify-center" aria-label="Locked">
         <DesignImage src={DASHBOARD_V2_ASSETS.lock} className="h-5 w-5" />
      </span>
   );
}

// The pure helper lives in the model now (the dashboard's own milestones row uses it too); kept importable here.
// eslint-disable-next-line react-refresh/only-export-components -- a re-export of a pure helper
export { milestoneInMode };

function MilestoneRow({
   milestone,
   onGet,
   onClaim,
   voucherState,
   rewardUnit
}: {
   milestone: DashboardV2Milestone;
   onGet: () => void;
   onClaim: () => void;
   voucherState: VoucherState;
   rewardUnit: StreakRewardUnit;
}) {
   const isHighlighted = milestone.isVoucher || milestone.isTopReward;

   return (
      <div
         className={clsx(
            'flex min-h-[70px] items-center justify-between gap-2 py-3.5',
            isHighlighted && clsx('-mx-1.5 px-1.5', HIGHLIGHT_ROW)
         )}
      >
         <div className="flex min-w-0 items-center gap-1">
            <DesignImage
               src={milestoneIconIsCoupon(milestone, rewardUnit) ? DASHBOARD_V2_ASSETS.coupon : DASHBOARD_V2_ASSETS.pandesal}
               className="h-10 w-10 shrink-0 object-contain"
            />
            <div className="min-w-0">
               <p
                  className={clsx(
                     'text-[18px] font-medium leading-6',
                     isHighlighted ? 'text-[#833000] dark:text-[#ffc46b]' : 'text-[#0f172b]'
                  )}
               >
                  {milestone.title}
               </p>
               <p className="flex flex-wrap items-center gap-1.5 text-[16px] leading-[18px]">
                  <span className={isHighlighted ? 'text-[#f90]' : 'text-[#45556c]'}>Reward: {milestone.reward}</span>
                  {milestone.isTopReward ? (
                     <span className="rounded-[5px] bg-gradient-to-b from-[#ffe27a] to-[#ffc93b] px-1.5 py-px text-[10px] font-bold tracking-[-0.3px] text-[#a04c0f]">
                        Top Reward
                     </span>
                  ) : null}
               </p>
            </div>
         </div>
         <MilestoneRowAction milestone={milestone} onGet={onGet} onClaim={onClaim} voucherState={voucherState} />
      </div>
   );
}

/** Figma "milestone_unverified" / "milestone_verified" — the full reputation milestone list. */
export default function DashboardV2Milestones() {
   const navigate = useNavigate();
   const { model, previewState, isReal, isSignedIn, isReady, language, previewSearch } = useDashboardV2Preview();
   const [openMilestone, setOpenMilestone] = useState<DashboardV2Milestone | null>(null);
   const [isVerifyOpen, setIsVerifyOpen] = useState(false);
   const [claimingVoucher, setClaimingVoucher] = useState<ClaimableVoucher | null>(null);
   const ownVoucher = getVoucherState(model.rewards, OWN_VOUCHER, model.referralLoading);
   const streak = model.rewards.streak;
   // Food voucher or Pandesal, as every other screen decides it (the Pandesal entry read; vouchers unless the server says pandesal).
   const rewardUnit = useStreakRewardUnit(isReal);
   // The 1st on-time repayment is a milestone row above. Rising's voucher is retired: it only shows
   // for someone who can still claim it (or already did).
   const voucherRows = [
      ...STREAK_VOUCHERS.filter((voucher) => voucher.step > 1).map((voucher) => ({
         reward: voucher.reward,
         step: voucher.step as number | null,
         label: '',
         amountPhp: voucher.amountPhp,
         isReached: streak.best >= voucher.step,
         lockLabel: `${Math.min(streak.current, voucher.step)}/${voucher.step}`,
         minPandesal: null as number | null
      })),
      ...TIER_VOUCHERS.map((tier) => ({
         reward: tier.reward,
         step: null as number | null,
         label: tier.label,
         amountPhp: tier.amountPhp,
         isReached: model.pandesal >= tier.minPandesal,
         lockLabel: String(tier.minPandesal),
         minPandesal: tier.minPandesal as number | null
      }))
   ].filter((row) => row.reward !== 'tier_rising' || getVoucherState(model.rewards, [row.reward]).state !== 'none');
   const goal = model.pandesalGoal;
   const goalProgress = goal ? Math.min(model.pandesal / goal, 1) : 1;

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto max-w-[440px] pb-28">
            {isPreviewHost() ? <DashboardV2PreviewBar previewState={previewState} isSignedIn={isSignedIn} language={language} /> : null}

            <header className="relative flex h-16 items-end justify-center px-5 pb-1">
               <Link
                  to={`/dashboard${previewSearch}`}
                  className="absolute bottom-1 left-5 text-[#594d65] before:absolute before:-inset-3 before:content-[''] dark:text-[#d9cfe6]"
                  aria-label="Back to dashboard"
               >
                  <ChevronLeft className="h-6 w-6" strokeWidth={2} />
               </Link>
               <h1 className="text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">
                  All Milestones
               </h1>
            </header>

            {isReal && !isReady ? (
               <div className="mx-5 mt-[58px] flex flex-col gap-3" aria-busy="true" aria-label="Loading milestones">
                  {['m1', 'm2', 'm3', 'm4'].map((id) => (
                     <div key={id} className="h-[70px] animate-pulse rounded-[8px] bg-[#ece9f1] dark:bg-dv2-card" />
                  ))}
               </div>
            ) : !model.isVerified ? (
               <>
                  <div className="mt-[58px]">
                     <VerifyIdentityBanner onVerify={() => setIsVerifyOpen(true)} />
                  </div>
                  <div className="mx-auto mt-[146px] flex w-[380px] max-w-full flex-col items-center gap-8 text-center">
                     <div className="flex flex-col items-center gap-[5px]">
                        <DesignImage src={DASHBOARD_V2_ASSETS.emptyMoodeng} className="h-[190px] w-[190px] object-contain" />
                        <p className="text-[24px] font-medium leading-6 text-[#0f172b]">No milestones yet</p>
                        <p className="mt-1.5 text-[16px] leading-[18px] text-[#45556c]">Your first one unlocks when you post a request</p>
                     </div>
                     <button
                        type="button"
                        onClick={() => navigate('/request-board')}
                        className="flex h-[46px] w-[308px] max-w-full items-center justify-center rounded-[23px] text-[20px] font-semibold text-white"
                        style={{ backgroundImage: PRIMARY_GRADIENT }}
                     >
                        Request a loan
                     </button>
                  </div>
               </>
            ) : (
               <section className="relative mx-5 mt-[58px]" aria-label="Reputation milestones">
                  <div
                     className="absolute right-0 top-0 h-10 w-[37%] rounded-t-[12px] bg-gradient-to-b from-dv2-tab to-dv2-card"
                     aria-hidden="true"
                  />
                  <div className="relative flex w-[257px] max-w-[60%] flex-col gap-[3px]">
                     <div className="flex items-center justify-between">
                        <p className="flex min-w-0 items-center gap-1 text-[clamp(13px,3.7vw,16px)] font-medium leading-[1.1] text-[#7b6b8c] dark:text-[#cfc4dd]">
                           <DesignImage src={DASHBOARD_V2_ASSETS.pandesalSmall} className="h-5 w-5 shrink-0 object-contain" />
                           Grow Trust with feeding
                        </p>
                        <p className="text-[16px] font-semibold leading-[1.2] text-[#877897]">
                           <span className="text-[#7e6afa] dark:text-[#b3a6ff]">{model.pandesal}</span>
                           {goal ? `/${goal}` : ''}
                        </p>
                     </div>
                     <div
                        className="h-[7px] w-full rounded-full bg-[#e0dbff] dark:bg-[#2a2235]"
                        role="progressbar"
                        aria-valuenow={Math.round(goalProgress * 100)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                     >
                        <div
                           className="h-full rounded-full bg-[#7e6afa] dark:bg-[#9b8bff]"
                           style={{ width: `${Math.max(goalProgress * 100, 4)}%` }}
                        />
                     </div>
                  </div>
                  <div className="relative mt-3 rounded-[8px] rounded-tr-none bg-dv2-card px-1.5 pb-6 pt-2">
                     {model.allMilestones.map((milestone, index) => (
                        <Fragment key={milestone.id}>
                           {index > 0 ? <div className="h-px bg-[#ece9f1] dark:bg-[#2c2439]" aria-hidden="true" /> : null}
                           <MilestoneRow
                              milestone={milestoneInMode(milestone, rewardUnit)}
                              rewardUnit={rewardUnit}
                              onGet={() => setOpenMilestone(milestone)}
                              onClaim={() => setClaimingVoucher(ownVoucher.voucher)}
                              voucherState={ownVoucher.state}
                           />
                        </Fragment>
                     ))}
                  </div>

                  {/* Food vouchers still ahead: the repay streak (3 and 5 in a row), then Prime / Apex. */}
                  <h2 className="mt-8 text-[20px] font-bold italic leading-6 text-[#594d65] dark:text-[#d9cfe6]">
                     {rewardUnit.kind === 'pandesal' ? 'Grow Moodeng, earn Pandesal' : 'Grow Moodeng, eat on us'}
                  </h2>
                  <div className="mt-3 rounded-[8px] bg-dv2-card px-1.5 py-2">
                     {voucherRows.map((tier, index) => {
                        const tierVoucher = getVoucherState(model.rewards, [tier.reward], model.referralLoading);
                        const isReached = tier.isReached;
                        return (
                           <Fragment key={tier.reward}>
                              {index > 0 ? <div className="h-px bg-[#ece9f1] dark:bg-[#2c2439]" aria-hidden="true" /> : null}
                              <div
                                 className={clsx(
                                    '-mx-1.5 flex items-center gap-3 px-3 py-3',
                                    isReached && 'bg-gradient-to-r from-[#fff3c4] to-[#fffdf5] dark:from-[#3a3216] dark:to-dv2-card'
                                 )}
                              >
                                 <DesignImage
                                    src={rewardUnit.kind === 'pandesal' ? DASHBOARD_V2_ASSETS.pandesal : DASHBOARD_V2_ASSETS.coupon}
                                    className="h-10 w-10 shrink-0 object-contain"
                                 />
                                 <div className="min-w-0 flex-1">
                                    <p className="text-[18px] font-medium leading-6 text-[#833000] dark:text-[#ffc46b]">
                                       {/* One piece of text, so the page translation can move the number inside the sentence. */}
                                       {tier.step ? `Repay ${tier.step} loans on time in a row` : <>Grow Moodeng to {tier.label}</>}
                                    </p>
                                    <p className="text-[16px] leading-[18px] text-[#f90]">
                                       {/* Pandesal wording only when the server says so (voucher_rewards, my_pandesal().rewards_mode). */}
                                       {rewardUnit.kind === 'pandesal' ? (
                                          <>Reward: {pandesalRowReward(tier, rewardUnit)}</>
                                       ) : (
                                          // The label and the value as two pieces, like the milestone rows above ("Reward:" + "₱50 food voucher").
                                          <>Reward: {`₱${tier.amountPhp} food voucher`}</>
                                       )}
                                    </p>
                                 </div>
                                 {tierVoucher.state !== 'none' ? (
                                    <VoucherStatusPill state={tierVoucher.state} onClaim={() => setClaimingVoucher(tierVoucher.voucher)} />
                                 ) : rewardUnit.kind === 'pandesal' && isReached ? (
                                    // Pandesal mode: a reached row is done (its Pandesal is claimed in the bakery), never locked.
                                    <span
                                       className="flex w-[82px] shrink-0 items-center justify-center gap-1 text-[13px] font-normal text-[#8a8494] dark:text-[#9a92a8]"
                                       data-testid="milestone-row-done"
                                    >
                                       <DesignImage src={DASHBOARD_V2_ASSETS.verified} className="h-4 w-4" />
                                       Done
                                    </span>
                                 ) : (
                                    <span className="flex shrink-0 flex-col items-center text-[12px] font-semibold text-[#c0b9c8] dark:text-[#75688a]">
                                       <DesignImage src={DASHBOARD_V2_ASSETS.lock} className="h-5 w-5 object-contain" />
                                       {tier.lockLabel}
                                    </span>
                                 )}
                              </div>
                           </Fragment>
                        );
                     })}
                  </div>
               </section>
            )}
         </div>

         {openMilestone ? (
            <MilestonePopup
               milestone={openMilestone}
               isVerified={model.isVerified}
               onClose={() => setOpenMilestone(null)}
               onVerify={() => setIsVerifyOpen(true)}
               rewardModeEnabled={isReal}
               language={language}
            />
         ) : null}
         {claimingVoucher ? (
            <VoucherClaimPopup voucher={claimingVoucher} isPreview={!isReal} onClose={() => setClaimingVoucher(null)} />
         ) : null}
         {/* Same "Verify Yourself" chooser as onboarding, Milestones, the loan form and Repay. */}
         <VerifyYourselfModal
            isOpen={isVerifyOpen}
            onClose={() => setIsVerifyOpen(false)}
            returnTo={`/dashboard/milestones${previewSearch}`}
         />
      </div>
   );
}
