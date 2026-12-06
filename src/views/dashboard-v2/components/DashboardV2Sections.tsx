import { Fragment, useRef, useState } from 'react';

import clsx from 'clsx';
import { Link, useNavigate } from 'react-router-dom';

import { useFloatingParticles, useReplayClass } from '@/components/motion/TapDelight';

import { formatCurrency } from '@/utils/decimalHelpers';

import { isDesktopBrowser, MESSENGER_DESKTOP_CHAT_LINK, messengerSupportLink } from '@/config/contactVerification';
import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { type LocaleCode, useLocalization } from '@/i18n';
import type { ClaimableVoucher, RepayStreak, VoucherClaimSummary } from '@/lib/friendReferrals';
import type { LimitGrowth } from '@/lib/limitGrowth';
import { metaIosHost } from '@/lib/inAppBrowser';
import { copyTextFromTap } from '@/lib/inAppHandoff';
import { openSupportChat } from '@/lib/support/liveChat';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { TabbedCard } from '@/views/dashboard-v2/components/DashboardV2Graphics';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import NextLoanCardStaging from '@/views/dashboard-v2/components/NextLoanCardStaging';
import { AddDueToCalendar, RepayStreakCard } from '@/views/dashboard-v2/components/RepayStreak';
import {
   getRepayRewardLine,
   getRewardRuleCopy,
   getRewardWindow,
   getVoucherState,
   milestoneIconIsCoupon,
   milestoneInMode,
   OWN_VOUCHER,
   type VoucherState
} from '@/views/dashboard-v2/dashboardV2Model';
import type { LadderRuleView } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due, DashboardV2Milestone, DashboardV2Model } from '@/views/dashboard-v2/types';
import { useStreakRewardUnit } from '@/views/pandesal/entry';
import { voucherMissingMessage } from '@/views/dashboard-v2/voucherMissingMessage';

const PILL_BUTTON =
   'flex h-9 w-[78px] shrink-0 items-center justify-center rounded-full text-[15px] font-semibold leading-6 transition-transform duration-150 active:scale-[0.94]';
const PRIMARY_GRADIENT = 'linear-gradient(85.47deg, #9584ff 0.5%, #6b55f7 98.16%)';
// Design numerals use SF Pro Compressed, which the app does not load; tight tracking approximates it.
const STAT_NUMBER = 'font-medium leading-[18px] tracking-[-0.06em]';

function Divider() {
   return <div className="h-px w-full bg-[#ece9f1] dark:bg-[#2c2439]" aria-hidden="true" />;
}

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
   const tone =
      state === 'sent' || state === 'none'
         ? 'bg-[#e3f5e8] text-[#2f8a4a] dark:bg-[#113522] dark:text-[#70e4a6]'
         : 'bg-[#fff4cc] text-[#a06a00] dark:bg-[#3d2d12] dark:text-[#facc6b]';
   return <span className={clsx(PILL_BUTTON, tone)}>{label}</span>;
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

const CONFETTI_COLORS = ['#6b55f7', '#ffce1b', '#2f8a4a', '#ff5c8a', '#4492f1'];

/**
 * A finished milestone's "Done" pill. 3 people tapped it with nothing happening; now it pops with
 * confetti and then opens All Milestones, where the full list lives.
 */
function DonePill({ to }: { to: string }) {
   const navigate = useNavigate();
   const { ref, play } = useReplayClass<HTMLButtonElement>();
   const { burst, layer } = useFloatingParticles();
   const navTimer = useRef<number | null>(null);

   return (
      <button
         ref={ref}
         type="button"
         onClick={() => {
            play('tap-squish');
            burst(
               (index) => (
                  <span
                     className="block h-2.5 w-1.5 rounded-[2px]"
                     style={{ background: CONFETTI_COLORS[index % CONFETTI_COLORS.length] }}
                  />
               ),
               { count: 10, fullCircle: true, spreadX: 60, rise: 44, originY: '50%' }
            );
            if (navTimer.current) window.clearTimeout(navTimer.current);
            navTimer.current = window.setTimeout(() => navigate(to), 650);
         }}
         className={clsx('relative', PILL_BUTTON, 'bg-[#e3f5e8] text-[#2f8a4a] dark:bg-[#113522] dark:text-[#70e4a6]')}
      >
         Done
         {layer}
      </button>
   );
}

function MilestoneAction({
   milestone,
   onAction,
   onClaim,
   voucherState,
   allMilestonesHref
}: {
   milestone: DashboardV2Milestone;
   onAction: (milestone: DashboardV2Milestone) => void;
   onClaim: () => void;
   voucherState: VoucherState;
   allMilestonesHref: string;
}) {
   // The database decides voucher eligibility, so its answer wins over the milestone's own status.
   if (milestone.isVoucher && (milestone.status === 'unlocked' || voucherState !== 'none')) {
      return <VoucherStatusPill state={voucherState} onClaim={onClaim} />;
   }

   if (milestone.status === 'unlocked') {
      return <DonePill to={allMilestonesHref} />;
   }

   if (milestone.status === 'locked') {
      return (
         <span className={clsx(PILL_BUTTON, 'relative overflow-hidden text-white dark:bg-[#2a2235] dark:text-[#8f819e]')}>
            <span
               className="absolute inset-0 dark:hidden"
               style={{ backgroundImage: 'linear-gradient(85.47deg, #b9aeff 0.5%, #8b7afa 57.57%, #6b55f7 98.16%)' }}
               aria-hidden="true"
            />
            <span className="absolute inset-0 bg-white/80 mix-blend-color dark:hidden" aria-hidden="true" />
            <span className="relative">Locked</span>
         </span>
      );
   }

   return (
      <button
         type="button"
         onClick={() => onAction(milestone)}
         className={clsx(PILL_BUTTON, 'text-white')}
         style={{ backgroundImage: PRIMARY_GRADIENT }}
      >
         Get
      </button>
   );
}

export function MilestonesSection({
   model,
   allMilestonesHref,
   onGet,
   onClaim,
   rewardModeEnabled = true
}: {
   model: DashboardV2Model;
   allMilestonesHref: string;
   onGet: (milestone: DashboardV2Milestone) => void;
   onClaim: () => void;
   /** Read the rewards mode (the Pandesal entry); off for the sample dashboards. */
   rewardModeEnabled?: boolean;
}) {
   const voucherState = getVoucherState(model.rewards, OWN_VOUCHER, model.referralLoading).state;
   // Food voucher or Pandesal, as the Milestones page and the due row decide it (vouchers unless the server says pandesal).
   const rewardUnit = useStreakRewardUnit(rewardModeEnabled);

   return (
      <TabbedCard title="Reputation Milestones" titleId="dv2-milestones-title" tabWidth="37%">
         <div className="relative flex flex-col px-4 pb-6 pt-4">
            {model.milestones.map((row, index) => ({ milestone: milestoneInMode(row, rewardUnit), index })).map(({ milestone, index }) => (
               <Fragment key={milestone.id}>
                  {index > 0 ? <Divider /> : null}
                  <div
                     className={clsx(
                        'flex items-center justify-between gap-1',
                        index > 0 && 'py-[14px]',
                        index === 0 && 'pb-[14px]',
                        milestone.isVoucher &&
                           '-mx-2 rounded-[16px] bg-gradient-to-r from-[rgba(255,206,27,0.36)] from-[10.88%] to-transparent to-[108.81%] px-2 dark:from-[rgba(255,206,27,0.16)]'
                     )}
                  >
                     <div className="flex min-w-0 items-center gap-3">
                        <span
                           className={clsx(
                              'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                              milestone.isVoucher ? 'bg-white/70 dark:bg-white/10' : 'bg-[#FFF3E2] dark:bg-[#3a2a1a]'
                           )}
                        >
                           <DesignImage
                              src={milestoneIconIsCoupon(milestone, rewardUnit) ? DASHBOARD_V2_ASSETS.coupon : DASHBOARD_V2_ASSETS.pandesal}
                              className="h-8 w-8 object-contain"
                           />
                        </span>
                        <div className="min-w-0">
                           <p
                              className={clsx(
                                 'text-[17px] font-semibold leading-[22px] tracking-[-0.01em]',
                                 milestone.isVoucher ? 'text-[#833000] dark:text-[#ffc46b]' : 'text-[#0f172b]'
                              )}
                           >
                              {milestone.title}
                           </p>
                           <p
                              className={clsx(
                                 'mt-0.5 text-[14px] leading-[18px]',
                                 milestone.isVoucher ? 'text-[#e08600] dark:text-[#ffb547]' : 'text-[#7a6f88] dark:text-[#a99cb8]'
                              )}
                           >
                              Reward: {milestone.reward}
                           </p>
                        </div>
                     </div>
                     <MilestoneAction
                        milestone={milestone}
                        onAction={onGet}
                        onClaim={onClaim}
                        voucherState={voucherState}
                        allMilestonesHref={allMilestonesHref}
                     />
                  </div>
               </Fragment>
            ))}
            <Link
               to={allMilestonesHref}
               className="mt-5 flex items-center justify-center gap-0.5 self-center text-[16px] font-semibold leading-[21px] tracking-[-0.32px] text-[#4492f1] dark:text-[#7cb4ff]"
            >
               View All Milestones
               <DesignImage src={DASHBOARD_V2_ASSETS.viewAllChevron} className="h-3.5 w-3.5" />
            </Link>
         </div>
      </TabbedCard>
   );
}

export function LoanSummarySection({ model }: { model: DashboardV2Model }) {
   const { summary } = model;

   return (
      <TabbedCard
         title="Loan Summary"
         titleId="dv2-loan-summary-title"
         tabWidth="min(56%, calc(100% - 150px))"
         overlapTitle
         tab={
            <p className="flex items-center gap-1 whitespace-nowrap text-[clamp(13px,4vw,16px)] leading-[18px] text-[#45556c]">
               <DesignImage src={DASHBOARD_V2_ASSETS.repayments} className="h-3.5 w-3.5 shrink-0" />
               <span>
                  <span className="text-[#6b55f7] dark:text-[#b3a6ff]">
                     ${formatCurrency(summary.repaymentsTotal).replace(/\.00$/, '')}
                  </span>{' '}
                  Repayments
               </span>
            </p>
         }
      >
         <div className="flex items-start justify-between gap-3 px-4 pb-6 pt-7">
            <Link
               to="/repay"
               className="group flex min-w-0 flex-1 flex-col gap-[7px] transition-transform duration-150 active:scale-[0.97]"
            >
               <span className="mb-1 flex items-center gap-0.5">
                  <span className={clsx(STAT_NUMBER, 'text-[clamp(28px,8.6vw,38px)] text-[#5c44f1] dark:text-[#b3a6ff]')}>
                     {formatCurrency(summary.active)}
                  </span>
                  <DesignImage
                     src={DASHBOARD_V2_ASSETS.activeLoanChevron}
                     className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-1 group-active:translate-x-1.5"
                  />
               </span>
               <span className="text-[13px] leading-[17px] text-[#7a6f88] dark:text-[#a99cb8]">Active Loans($)</span>
            </Link>
            <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
               <span className={clsx(STAT_NUMBER, 'text-[clamp(22px,6.4vw,28px)] text-[#594d65] dark:text-[#e6def2]')}>
                  {formatCurrency(summary.pending)}
               </span>
               <span className="text-[13px] leading-[17px] text-[#7a6f88] dark:text-[#a99cb8]">Pending Request($)</span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
               <span
                  className={clsx(
                     STAT_NUMBER,
                     'text-[clamp(22px,6.4vw,28px)]',
                     summary.defaulted > 0 ? 'text-[#d51728] dark:text-[#ff8a96]' : 'text-[#c0b9c8] dark:text-[#5e526f]'
                  )}
               >
                  {formatCurrency(summary.defaulted)}
               </span>
               <span className="text-[13px] leading-[17px] text-[#7a6f88] dark:text-[#a99cb8]">Defaulted($)</span>
            </div>
         </div>
      </TabbedCard>
   );
}

// Built from the day count at render time, so the page translator can't match it; each locale
// carries its own wording.
const DUE_LABELS: Record<LocaleCode, { overdue: (days: number) => string; today: string; dueIn: (days: number) => string }> = {
   en: {
      overdue: (days) => `Overdue ${days} ${days === 1 ? 'day' : 'days'}`,
      today: 'Due today',
      dueIn: (days) => `Due in ${days} ${days === 1 ? 'day' : 'days'}`
   },
   fil: {
      overdue: (days) => `Lampas na nang ${days} araw`,
      today: 'Due ngayong araw',
      dueIn: (days) => `Due sa loob ng ${days} araw`
   },
   id: {
      overdue: (days) => `Terlambat ${days} hari`,
      today: 'Jatuh tempo hari ini',
      dueIn: (days) => `Jatuh tempo dalam ${days} hari`
   },
   th: {
      overdue: (days) => `เกินกำหนด ${days} วัน`,
      today: 'ครบกำหนดวันนี้',
      dueIn: (days) => `ครบกำหนดในอีก ${days} วัน`
   },
   vi: {
      overdue: (days) => `Quá hạn ${days} ngày`,
      today: 'Đến hạn hôm nay',
      dueIn: (days) => `Đến hạn sau ${days} ngày`
   }
};

const formatDueLabel = (due: DashboardV2Due, locale: LocaleCode) => {
   const labels = DUE_LABELS[locale] ?? DUE_LABELS.en;
   if (due.daysRemaining < 0) return labels.overdue(-due.daysRemaining);
   if (due.daysRemaining === 0) return labels.today;
   return labels.dueIn(due.daysRemaining);
};

function DueRow({ due, streak }: { due: DashboardV2Due; streak: RepayStreak | null }) {
   const { locale } = useLocalization();
   // What paying this one on time is worth: the food voucher, or the streak it grows / saves.
   // Before the loan's halfway day the line names the dates that count ("Pay Dec 1 – Dec 16 → ₱50 food").
   const rewardWindow = getRewardWindow(due);
   // Pandesal hook (contract "#2"): the reward reads as Pandesal when the server says so.
   const rewardUnit = useStreakRewardUnit(Boolean(streak));
   const rewardLine = streak ? getRepayRewardLine(streak, due.daysRemaining, locale, rewardWindow, rewardUnit) : null;
   return (
      <div
         className={clsx(
            'flex items-center justify-between py-3',
            due.isOverdue &&
               '-mx-1.5 my-1 rounded-[16px] bg-gradient-to-r from-[#ff5b6b] via-[#ff8e98] via-55% to-[#ffe3e6] px-3 dark:from-[#b4232f] dark:via-[#7d1f2b] dark:to-dv2-card'
         )}
      >
         <div className="flex flex-col">
            <div className="flex items-center gap-2">
               <span className={clsx('text-[18px] font-bold leading-6 tabular-nums', due.isOverdue ? 'text-white' : 'text-[#0f172b]')}>
                  ${formatCurrency(due.amount)}
               </span>
               <span
                  className={clsx(
                     'flex h-6 items-center justify-center rounded-full px-2.5 text-[13px] font-semibold leading-[18px]',
                     due.isOverdue ? 'bg-[#d51728] text-white' : 'bg-[#e0dbff] text-[#5640e0] dark:bg-[#2f2560] dark:text-[#c4b8ff]'
                  )}
               >
                  {formatDueLabel(due, locale)}
               </span>
            </div>
            <span
               className={clsx('mt-0.5 text-[14px] leading-[18px]', due.isOverdue ? 'text-white/80' : 'text-[#8a8494] dark:text-[#8f819e]')}
            >
               Lent by {due.lenderName}
            </span>
            {rewardLine ? (
               <span className="mt-1 text-[15px] font-bold leading-[18px] text-[#2f8a4a] dark:text-[#7fd693]" data-testid="due-reward-line">
                  {rewardLine}
               </span>
            ) : null}
            {rewardLine && rewardWindow ? (
               <span className="text-[13px] leading-[16px] text-[#8a8494] dark:text-[#a99cb8]" data-testid="due-reward-early-note">
                  {getRewardRuleCopy(locale, rewardUnit).earlyNote}
               </span>
            ) : null}
         </div>
         {due.isOverdue ? (
            <Link to="/repay" className={clsx(PILL_BUTTON, 'text-white')} style={{ backgroundImage: PRIMARY_GRADIENT }}>
               Pay Now
            </Link>
         ) : (
            <AddDueToCalendar due={due} rewardLine={rewardLine} />
         )}
      </div>
   );
}

export function UpcomingDuesSection({
   model,
   limit = 0,
   nextLimit = 0,
   atCeiling = false,
   ladder = null,
   ceiling = null,
   rulesKnown = true,
   proofUntil = null,
   staging = null,
   growth = null
}: {
   model: DashboardV2Model;
   limit?: number;
   nextLimit?: number;
   /** Their limit has reached their income ceiling (useLimitCeiling). */
   atCeiling?: boolean;
   /** Their own growth rule (useLimitCeiling). Null = the +$10 steps. */
   ladder?: LadderRuleView | null;
   /** Their income ceiling (a spin only adds what fits under it). */
   ceiling?: number | null;
   /** False while the ceiling is still loading: the card shows facts only. */
   rulesKnown?: boolean;
   /** Their approved income proof stops counting after this date. */
   proofUntil?: string | null;
   /**
    * The ladder gate is CLOSED (src/lib/ladderGate.ts): show staging's own card, fed by staging's numbers
    * (`nextLimit` from creditTiersStaging) and staging's low-income test. Null = the gate is open.
    */
   staging?: { lowIncome: boolean } | null;
   /** +$1 rule (useLimitGrowth): the month bar and the server's numbers in "Your next loan". Null = as before. */
   growth?: LimitGrowth | null;
}) {
   const nextDueId = [...model.dues].filter((due) => !due.isOverdue).sort((a, b) => a.daysRemaining - b.daysRemaining)[0]?.id;
   return (
      <section className="mx-5 rounded-[20px] bg-dv2-card px-3.5 pb-4 pt-5 shadow-[var(--dv2-shadow)]" aria-labelledby="dv2-dues-title">
         <div className="flex items-center justify-between">
            <h2 id="dv2-dues-title" className="whitespace-nowrap text-[clamp(17px,5vw,20px)] font-medium leading-6 text-[#0f172b]">
               Upcoming Loan Dues
            </h2>
            <Link
               to={model.insightsHref}
               className="group flex shrink-0 items-center whitespace-nowrap text-[clamp(15px,4.5vw,18px)] leading-[18px] text-[#45556c] transition duration-150 hover:text-[#4f36ef] active:scale-[0.96] dark:hover:text-[#b3a6ff]"
            >
               My insights
               <DesignImage
                  src={DASHBOARD_V2_ASSETS.insightsChevron}
                  className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-1 group-active:translate-x-1.5"
               />
            </Link>
         </div>
         {/* "Your next loan": next limit + the pay window (their own rule). Shows the old
             "Pay on time" streak card only for someone without a limit yet. */}
         {limit > 0 && staging ? (
            <NextLoanCardStaging
               dues={model.dues}
               limit={limit}
               nextLimit={nextLimit}
               atCeiling={atCeiling}
               lowIncome={staging.lowIncome}
               proofUntil={proofUntil}
               streak={model.rewards.streak}
            />
         ) : limit > 0 ? (
            <NextLoanCard
               dues={model.dues}
               limit={limit}
               nextLimit={nextLimit}
               atCeiling={atCeiling}
               ladder={ladder}
               ceiling={ceiling}
               rulesKnown={rulesKnown}
               proofUntil={proofUntil}
               streak={model.rewards.streak}
               growth={growth}
            />
         ) : (
            <RepayStreakCard streak={model.rewards.streak} />
         )}
         <div className="mt-4">
            <Divider />
         </div>
         {model.dues.length === 0 ? (
            <p className="pt-4 text-center text-[14px] font-medium leading-[21px] tracking-[-0.28px] text-[#877897]">No Active Loans</p>
         ) : (
            model.dues.map((due, index) => (
               <Fragment key={due.id}>
                  {index > 0 ? <Divider /> : null}
                  {/* One on-time payment earns the reward, so only the next loan due carries the line — and only when
                      the "Your next loan" card isn't already showing the dates (two date ranges confused people). */}
                  <DueRow due={due} streak={limit <= 0 && due.id === nextDueId ? model.rewards.streak : null} />
               </Fragment>
            ))
         )}
      </section>
   );
}

/**
 * The voucher itself, in the app: Open my voucher (each Xoxo link) for food, or the GrabMart code with
 * Copy. Lets the borrower redeem without finding the email.
 */
function VoucherLinks({ claim }: { claim: VoucherClaimSummary }) {
   const [isShown, setIsShown] = useState(false);
   const [copied, setCopied] = useState(false);
   if (!claim.links.length) return null;

   // A Bitrefill GrabMart code to copy; a Giftaway eGift is a link like the food ones.
   if (claim.brand === 'grabmart' && !isGiftawayClaim(claim)) {
      const code = claim.links[0];
      return isShown ? (
         <div className="flex items-center gap-2 rounded-[10px] bg-white/80 px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-[16px] font-bold tracking-[1px] text-[#3c8248]">{code}</span>
            <button
               type="button"
               onClick={() => {
                  void navigator.clipboard?.writeText(code).then(
                     () => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 2000);
                     },
                     () => undefined
                  );
               }}
               className="shrink-0 rounded-full bg-[#4aa256] px-3 py-1 text-[13px] font-bold text-white"
            >
               {copied ? 'Copied' : 'Copy'}
            </button>
         </div>
      ) : (
         <button
            type="button"
            onClick={() => setIsShown(true)}
            className="flex h-[38px] w-full items-center justify-center rounded-full bg-[#6b55f7] text-[15px] font-bold text-white"
         >
            Show my GrabMart code
         </button>
      );
   }

   return (
      <div className="flex gap-2">
         {claim.links.map((link, index) => (
            <a
               key={link}
               href={link}
               target="_blank"
               rel="noreferrer"
               className="flex h-[38px] flex-1 items-center justify-center rounded-full bg-[#6b55f7] text-[15px] font-bold text-white"
            >
               {claim.links.length > 1 ? `Open voucher ${index + 1}` : 'Open my voucher'}
            </a>
         ))}
      </div>
   );
}

/**
 * After a Moo-Menu claim: "cooking" while it's pending, then "Your Moo-meal is here!" with how-to steps,
 * the voucher and I got it / Didn't get it, then "Enjoy your Moo-meal!" (or a help line if it didn't arrive).
 */
export function VoucherFollowUpCard({
   claim,
   onAnswer,
   isAnswering = false
}: {
   claim: VoucherClaimSummary;
   onAnswer: (gotIt: boolean) => void;
   isAnswering?: boolean;
}) {
   const brandName = claim.brand === 'grabmart' ? 'GrabMart' : 'food';
   const surface = 'mx-5 flex items-center gap-3 rounded-[20px] px-3.5 py-3.5 shadow-[var(--dv2-shadow)]';
   const yellow = { backgroundImage: 'linear-gradient(90deg, #fff3a3 0%, #ffe27a 100%)' };

   if (claim.status === 'pending') {
      return (
         <section className={clsx(surface, 'flex-wrap')} style={yellow} aria-label="Your voucher">
            <DesignImage src={DASHBOARD_V2_ASSETS.mooMenuChef} className="h-14 w-14 shrink-0 object-contain" />
            <div className="min-w-0 flex-1">
               <p className="text-[18px] font-black italic leading-6 text-[#3c8248]">Your Moo-meal is cooking!</p>
               <p className="text-[14px] font-medium leading-[18px] text-[#6f7d1d]">
                  ₱{claim.amountPhp} {brandName} voucher · we&apos;ll email it to you soon
               </p>
            </div>
            <VoucherMissingHelp claim={claim} folded />
         </section>
      );
   }

   if (claim.receivedAt) {
      return (
         <section className={surface} style={yellow} aria-label="Your voucher">
            <DesignImage src={DASHBOARD_V2_ASSETS.mooEnjoy} className="h-16 w-16 shrink-0 object-contain" />
            <div className="min-w-0 flex-1">
               <p className="text-[18px] font-black italic leading-6 text-[#3c8248]">Enjoy your Moo-meal!</p>
               <p className="text-[14px] font-medium leading-[18px] text-[#6f7d1d]">Repay on time to earn your next treat.</p>
            </div>
         </section>
      );
   }

   if (claim.receiptIssueAt) {
      return (
         <section className={clsx(surface, 'flex-wrap')} style={yellow} aria-label="Your voucher">
            <DesignImage src={DASHBOARD_V2_ASSETS.mooMenuChef} className="h-14 w-14 shrink-0 object-contain" />
            <div className="min-w-0 flex-1">
               <p className="text-[18px] font-black italic leading-6 text-[#3c8248]">Sorry! We&apos;re on it.</p>
               <p className="text-[14px] font-medium leading-[18px] text-[#6f7d1d]">
                  We&apos;ll resend your {brandName} voucher. Check spam too.
               </p>
            </div>
            {claim.links.length ? (
               <div className="w-full">
                  <VoucherLinks claim={claim} />
               </div>
            ) : null}
            <VoucherMissingHelp claim={claim} />
         </section>
      );
   }

   return (
      <section className={clsx(surface, 'flex-col items-stretch')} style={yellow} aria-label="Your voucher">
         <div className="flex items-center gap-3">
            <DesignImage src={DASHBOARD_V2_ASSETS.mooEnjoy} className="h-14 w-14 shrink-0 object-contain" />
            <div className="min-w-0 flex-1">
               <p className="text-[18px] font-black italic leading-6 text-[#3c8248]">Your Moo-meal is here!</p>
               <p className="text-[14px] font-medium leading-[18px] text-[#6f7d1d]">
                  ₱{claim.amountPhp} {brandName} voucher · we emailed it too
               </p>
            </div>
         </div>
         <VoucherHowTo brand={claim.brand} giftaway={isGiftawayClaim(claim)} />
         <VoucherLinks claim={claim} />
         <p className="pt-1 text-center text-[14px] font-bold leading-[18px] text-[#6f7d1d]">Did it work?</p>
         <div className="flex gap-2">
            <button
               type="button"
               disabled={isAnswering}
               onClick={() => onAnswer(true)}
               className="flex h-[38px] flex-1 items-center justify-center rounded-full bg-[#4aa256] text-[15px] font-bold text-white disabled:opacity-60"
            >
               I got it ✅
            </button>
            <button
               type="button"
               disabled={isAnswering}
               onClick={() => onAnswer(false)}
               className="flex h-[38px] flex-1 items-center justify-center rounded-full bg-white/70 text-[15px] font-bold text-[#6f7d1d] disabled:opacity-60"
            >
               Didn&apos;t get it
            </button>
         </div>
      </section>
   );
}

/**
 * "Didn't get it? Message us": steps, the ready message, and one button that copies it and opens our
 * Messenger chat (web chat inside Facebook on iPhone, where Messenger can't open). `folded` = a small
 * link first, for a claim that is still being prepared.
 */
export function VoucherMissingHelp({ claim, folded = false }: { claim: VoucherClaimSummary; folded?: boolean }) {
   const [isOpen, setIsOpen] = useState(!folded);
   const [copied, setCopied] = useState(false);
   const message = voucherMissingMessage(claim);
   const webChat = typeof window !== 'undefined' && metaIosHost() === 'facebook';
   const desktop = typeof window !== 'undefined' && isDesktopBrowser();
   const href = desktop ? MESSENGER_DESKTOP_CHAT_LINK : messengerSupportLink(EXTERNAL_LINKS.support.messengerVoucherHelp);

   if (!isOpen) {
      return (
         <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="w-full pt-1 text-center text-[14px] font-bold leading-[18px] text-[#3c8248] underline underline-offset-2"
         >
            Not here after a day? Message us
         </button>
      );
   }

   return (
      <div className="flex w-full flex-col gap-2 rounded-[10px] bg-white/70 px-3 py-2.5">
         <p className="text-[15px] font-black leading-5 text-[#3c8248]">Didn&apos;t get it? Message us</p>
         <ol className="flex flex-col gap-1.5">
            {[
               'Tap the button below. It copies your message.',
               'Paste it in our Messenger chat and send.',
               "We'll reply and send your voucher again."
            ].map((step, index) => (
               <li key={step} className="flex items-start gap-2 text-[14px] font-medium leading-[18px] text-[#594d65]">
                  <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#4aa256] text-[11px] font-bold text-white">
                     {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">{step}</span>
               </li>
            ))}
         </ol>
         <p
            className="rounded-[8px] border border-dashed border-[#c9b98a] bg-white px-2.5 py-2 text-[13px] font-medium leading-[17px] text-[#3b2f4a]"
            translate="no"
         >
            {message}
         </p>
         <a
            href={href}
            target={desktop ? '_blank' : undefined}
            rel={desktop ? 'noopener noreferrer' : undefined}
            onClick={(event) => {
               void copyTextFromTap(message).then((result) => setCopied(result.ok));
               if (webChat) {
                  event.preventDefault();
                  openSupportChat();
               }
            }}
            className="flex h-[40px] w-full items-center justify-center rounded-full bg-gradient-to-br from-[#00b2ff] to-[#006aff] text-[15px] font-bold text-white"
         >
            {copied ? 'Copied! Opening Messenger…' : 'Copy & message us on Messenger'}
         </a>
      </div>
   );
}

/** Sent as a Giftaway eGift (gft.ph link): one code that works at the counter, no brand to pick. */
const isGiftawayClaim = (claim: VoucherClaimSummary) => claim.links.some((link) => /^https?:\/\/(www\.)?gft\.ph\//i.test(link));

const GIFTAWAY_STEPS: Record<VoucherClaimSummary['brand'], string[]> = {
   food: [
      'Tap "Open my voucher" below. It was also sent to your phone or email.',
      'Show the code to the cashier at any Jollibee, Chowking, Mang Inasal, Greenwich, Red Ribbon, Burger King, Yoshinoya or Panda Express.',
      'Enjoy! Use it all in one order.'
   ],
   grabmart: [
      'Tap "Open my voucher" below. It was also sent to your phone or email.',
      'Save the voucher in your Grab app on your phone.',
      'Use it on GrabMart, GrabFood or GrabCar, all in one order.'
   ]
};

// One plain sentence per step so each translates as its own phrase.
const VOUCHER_STEPS: Record<VoucherClaimSummary['brand'], string[]> = {
   food: [
      'Tap "Open my voucher" below.',
      'Pick Jollibee, Chowking, Greenwich, Mang Inasal or Red Ribbon, then tap "Collect the voucher".',
      'If it asks, enter your phone or email and the one-time code they send you.',
      'Your code shows up. Tap "Send me a copy" to keep it.',
      'Show the code at the counter. Enjoy!'
   ],
   grabmart: [
      'Tap "Show my GrabMart code" below, then Copy.',
      'Open the Grab app and go to Mart.',
      'Use the code at checkout. Your email has the exact steps.'
   ]
};

/** "How to use it": numbered steps for first-timers who've never redeemed a voucher link. */
export function VoucherHowTo({ brand, giftaway = false }: { brand: VoucherClaimSummary['brand']; giftaway?: boolean }) {
   return <StepsBox title="How to use it" steps={(giftaway ? GIFTAWAY_STEPS : VOUCHER_STEPS)[brand]} />;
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
               <p className="text-[18px] font-black italic leading-6 text-[#3c8248]">You have ₱{total} in rewards!</p>
               <p className="text-[14px] font-medium leading-[18px] text-[#6f7d1d]">
                  {claimable.length} {claimable.length === 1 ? 'food voucher is waiting for you' : 'food vouchers are waiting for you'}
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
