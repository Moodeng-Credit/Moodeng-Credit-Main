import type { ReactNode } from 'react';

import clsx from 'clsx';
import { ChartNoAxesColumn, ChevronRight, ListChecks } from 'lucide-react';
import { Link } from 'react-router-dom';

import { formatCurrency } from '@/utils/decimalHelpers';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { VoucherStatusPill } from '@/views/dashboard-v2/components/DashboardV2Sections';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import {
   getStreakCardCopy,
   hasStreakToShow,
   milestoneIconIsCoupon,
   milestoneInMode,
   streakRewardText,
   type StreakRewardUnit,
   type VoucherState
} from '@/views/dashboard-v2/dashboardV2Model';
import { type HomeCopy, homeLocale } from '@/views/dashboard-v2/homeCopy';
import { nextMilestone } from '@/views/dashboard-v2/homeRules';
import type { DashboardV2Milestone, DashboardV2Model } from '@/views/dashboard-v2/types';
import { useStreakRewardUnit } from '@/views/pandesal/entry';

// Everything that is not "how much" or "what to pay" (design "credit line dial", 2026-12-22): one card, one row each.

const ROW = 'flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left';
const TITLE = 'block text-[16px] font-semibold leading-5';
const INK = 'text-[#040033] dark:text-[#f3eefc]';
const TAP = 'text-[#4f36ef] dark:text-[#b3a6ff]';
const SUB = 'block text-[13px] leading-[17px] text-[#70617f] dark:text-[#a99cb8]';
const PILL = 'relative flex h-9 shrink-0 items-center justify-center rounded-full px-[18px] text-[15px] font-bold';

function RowLink({
   to,
   icon,
   title,
   titleClass = INK,
   sub
}: {
   to: string;
   icon: ReactNode;
   title: string;
   titleClass?: string;
   sub?: ReactNode;
}) {
   return (
      <Link to={to} className={clsx(ROW, 'transition-transform duration-150 active:scale-[0.98]')}>
         <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center', TAP)} aria-hidden="true">
            {icon}
         </span>
         <span className="min-w-0 flex-1">
            <span className={clsx(TITLE, titleClass)}>{title}</span>
            {sub ? <span className={SUB}>{sub}</span> : null}
         </span>
         <ChevronRight className={clsx('h-[18px] w-[18px] shrink-0', TAP)} strokeWidth={2.4} aria-hidden="true" />
      </Link>
   );
}

/** What the next on-time payment earns, short ("On-time pay → Pandesal"); the streak's own words when it needs more than one. */
const rewardLine = (model: DashboardV2Model, copy: HomeCopy, unit: StreakRewardUnit, language: string): string | null => {
   const { streak } = model.rewards;
   if (!hasStreakToShow(streak)) return null;
   return streak.nextStep !== null && streak.toGo === 1 && streak.nextPhp
      ? copy.onTimePay(streakRewardText(streak.nextPhp, streak.nextStep, unit, language))
      : getStreakCardCopy(streak, language, unit).caption;
};

function MilestoneAction({
   milestone,
   voucherState,
   onGet,
   onClaim
}: {
   milestone: DashboardV2Milestone;
   voucherState: VoucherState;
   onGet: (milestone: DashboardV2Milestone) => void;
   onClaim: () => void;
}) {
   // The database decides voucher eligibility, so its answer wins over the milestone's own status.
   if (milestone.isVoucher && voucherState !== 'none') return <VoucherStatusPill state={voucherState} onClaim={onClaim} />;
   if (milestone.status === 'locked')
      return <span className={clsx(PILL, 'bg-[#efedf1] text-[#70617f] dark:bg-[#2a2235] dark:text-[#a99cb8]')}>Locked</span>;
   return (
      <button
         type="button"
         onClick={() => onGet(milestone)}
         className={clsx(
            PILL,
            "bg-gradient-to-br from-[#6b55f7] to-[#4f36ef] text-white transition-transform duration-150 before:absolute before:-inset-1 before:content-[''] active:scale-[0.94]"
         )}
      >
         Get
      </button>
   );
}

export default function MoreCard({
   model,
   copy,
   language,
   voucherState,
   allMilestonesHref,
   onGet,
   onClaim,
   rewardModeEnabled = true,
   sharkRow = null,
   closed = false,
   className
}: {
   model: DashboardV2Model;
   copy: HomeCopy;
   /** For the streak's own words (English or Filipino). */
   language: string;
   voucherState: VoucherState;
   allMilestonesHref: string;
   onGet: (milestone: DashboardV2Milestone) => void;
   onClaim: () => void;
   /** Read the rewards mode (the Pandesal entry); off for the sample dashboards. */
   rewardModeEnabled?: boolean;
   /** The Shark Fighter Card's row (it reads its own stamps). */
   sharkRow?: ReactNode;
   /** We can't lend to them: no milestone about a next loan. */
   closed?: boolean;
   className?: string;
}) {
   // Food voucher or Pandesal, as the Milestones page decides it (Pandesal unless the server says vouchers).
   const rewardUnit = useStreakRewardUnit(rewardModeEnabled);
   // Indonesian, Thai and Vietnamese have their own reward words; the page itself only knows English and Filipino.
   const locale = homeLocale(language === 'fil' ? 'fil' : 'en', useOptionalLocalization()?.locale);
   const next = nextMilestone(model, voucherState === 'claimable', closed);
   const milestone = next ? milestoneInMode(next, rewardUnit) : null;
   const { summary } = model;
   const usd = (value: number) => `$${formatCurrency(value)}`;
   return (
      <section className={className} aria-labelledby="dv2-more-title">
         <h2 id="dv2-more-title" className="mx-1 mb-1.5 text-[14px] font-semibold leading-[18px] text-[#4d4359] dark:text-[#c9bfd6]">
            {copy.more}
         </h2>
         <div
            className="divide-y divide-[#e7d8ff] rounded-[20px] bg-dv2-card px-4 py-1 shadow-[var(--dv2-shadow)] dark:divide-[#34294a]"
            data-tour-target="dashboard-milestones-heading"
         >
            {milestone ? (
               <div className={ROW} data-testid="more-milestone">
                  <DesignImage
                     src={milestoneIconIsCoupon(milestone, rewardUnit) ? DASHBOARD_V2_ASSETS.coupon : DASHBOARD_V2_ASSETS.pandesal}
                     className="h-9 w-9 shrink-0 object-contain"
                  />
                  <div className="min-w-0 flex-1">
                     <p className={clsx(TITLE, INK)}>{milestone.title}</p>
                     <p className={SUB}>{milestone.reward}</p>
                  </div>
                  <MilestoneAction milestone={milestone} voucherState={voucherState} onGet={onGet} onClaim={onClaim} />
               </div>
            ) : null}
            <RowLink
               to={allMilestonesHref}
               icon={<ListChecks className="h-6 w-6" />}
               title={copy.allMilestones}
               titleClass={TAP}
               sub={rewardLine(model, copy, rewardUnit, locale)}
            />
            {sharkRow}
            <RowLink
               to="/repay"
               icon={<DesignImage src={DASHBOARD_V2_ASSETS.repayments} className="h-6 w-6 object-contain" />}
               title={copy.myLoans}
               sub={
                  <>
                     {/* Only what there is: three zeros said nothing. */}
                     {[
                        summary.active > 0 ? copy.active(usd(summary.active)) : null,
                        summary.pending > 0 ? copy.pending(usd(summary.pending)) : null,
                        summary.repaymentsTotal > 0 ? copy.repaid(usd(summary.repaymentsTotal).replace(/\.00$/, '')) : null
                     ]
                        .filter(Boolean)
                        .join(' · ') || (summary.defaulted > 0 ? null : copy.noLoans)}
                     {summary.defaulted > 0 ? (
                        <>
                           {summary.active > 0 || summary.pending > 0 || summary.repaymentsTotal > 0 ? ' · ' : null}
                           <span className="whitespace-nowrap font-semibold text-[#b60413] dark:text-[#ff8e98]">
                              {copy.defaulted(usd(summary.defaulted))}
                           </span>
                        </>
                     ) : null}
                  </>
               }
            />
            <RowLink to={model.insightsHref} icon={<ChartNoAxesColumn className="h-6 w-6" />} title={copy.myInsights} />
         </div>
      </section>
   );
}
