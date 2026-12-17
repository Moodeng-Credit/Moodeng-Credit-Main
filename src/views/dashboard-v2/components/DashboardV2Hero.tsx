import { useRef, useState } from 'react';

import clsx from 'clsx';
import { Heart, Star } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useFloatingParticles, useReplayClass } from '@/components/motion/TapDelight';
import UserAvatar from '@/components/UserAvatar';

import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { DASHBOARD_V2_ASSETS, getMoodengAsset, getTierTrackAsset } from '@/views/dashboard-v2/assets';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import { MOODENG_TIERS } from '@/views/dashboard-v2/dashboardV2Model';
import type { DashboardV2Model, MoodengMood } from '@/views/dashboard-v2/types';

interface DashboardV2HeroProps {
   model: DashboardV2Model;
   /** Sample states have no signed-in user, so they fall back to the design's placeholder avatar. */
   showRealAvatar: boolean;
   /** Unverified: tapping the avatar + "Unverified" badge or "Verify to unlock" goes to their next
    *  verification step (PostHog, Nov 2026: people tapped them and nothing happened). */
   onVerify?: () => void;
   /** Their next loan after a full-limit repay (income ladder, capped at their ceiling). */
   nextLimit?: number;
   /** Pandesal hook (contract CHANGES 32): "142 earned" under their tier while spending is on; unset = unchanged. */
   pandesalEarnedLabel?: string | null;
   /** The ladder gate is open (src/lib/ladderGate.ts). False (closed) = today's copy: "your first $15 loan". */
   ladderLive?: boolean;
   /** Moodeng's wardrobe: the outfit she wears (whole dressed art, same box and spot); unset = unchanged. Shown on
    *  their own Moodeng only: browsing the other stages with the arrows shows the stage art as before. */
   outfit?: { src: string; alt: string } | null;
}

// The hero is one illustrated scene, so it keeps the Figma frame's vertical positions (minus the
// 54px iOS status bar) and converts horizontal ones to percentages of the 440px frame.
const CHARACTER_TOP: Record<MoodengMood, number> = { waiting: 117, loan: 98, repaid: 109 };

// Widths are the Figma px over the 440px frame, so the labels scale down on narrow phones.
const TIER_LABEL_LAYOUT = [
   { left: '7.5%', width: '16.4%', top: 284 },
   { left: '28.64%', width: '19.8%', top: 294 },
   { left: '50.9%', width: '20.7%', top: 294 },
   { left: '73.86%', width: '20.7%', top: 284 }
];

// Where the four tier dots sit inside the 440×28 tier-track artwork (measured from the PNGs).
const TRACK_TOP = 260;
const TRACK_WIDTH = 440;
const TIER_DOT_X = [68.5, 169.2, 270.2, 371];
// The track is a shallow arc: highest at the ends (y≈13.8), lowest mid-way (y≈21.6).
const trackYAt = (x: number) => 21.6 - 0.00034 * (x - TRACK_WIDTH / 2) ** 2;

/** The pandesal marker's spot on the track: between the dot of the tier you're in and the next one. */
const getPandesalMarkerX = (pandesal: number) => {
   const nextIndex = MOODENG_TIERS.findIndex((tier) => tier.minPandesal > pandesal);
   if (nextIndex === -1) return TIER_DOT_X[TIER_DOT_X.length - 1];
   const index = Math.max(nextIndex - 1, 0);
   const from = MOODENG_TIERS[index].minPandesal;
   const to = MOODENG_TIERS[nextIndex].minPandesal;
   const progress = Math.min(Math.max((pandesal - from) / (to - from), 0), 1);
   return TIER_DOT_X[index] + progress * (TIER_DOT_X[nextIndex] - TIER_DOT_X[index]);
};

// Keep a sliver of fill visible whenever any credit is available, like the design's empty state.
const CREDIT_BAR_MIN_PERCENT = 3;

/**
 * The Moodeng reacts when tapped: a squish-and-bounce with pandesal floating up (hearts once a loan
 * is repaid). Five quick taps make it dizzy, with stars. PostHog had 5 people tapping the Moodeng
 * and 6 rapid-tapping the tier arrows beside it with nothing happening. No text is added.
 */
function PettableMoodeng({
   src,
   alt,
   mood,
   isLocked,
   top = CHARACTER_TOP[mood]
}: {
   src: string;
   alt: string;
   mood: MoodengMood;
   isLocked: boolean;
   top?: number;
}) {
   const { ref, play } = useReplayClass<HTMLSpanElement>();
   const { burst, layer } = useFloatingParticles();
   const recentTaps = useRef<number[]>([]);

   const handleTap = () => {
      const now = Date.now();
      recentTaps.current = [...recentTaps.current.filter((t) => now - t < 1500), now];
      if (recentTaps.current.length >= 5) {
         recentTaps.current = [];
         play('tap-dizzy');
         burst(() => <Star className="size-5 fill-[#ffce1b] text-[#e0a800]" strokeWidth={1.5} />, {
            count: 6,
            fullCircle: true,
            spreadX: 74,
            rise: 56,
            originY: '28%'
         });
         return;
      }
      play('tap-squish');
      burst(
         () =>
            mood === 'repaid' ? (
               <Heart className="size-6 fill-[#ff5c8a] text-[#e23d6d]" strokeWidth={1.5} />
            ) : (
               <DesignImage src={DASHBOARD_V2_ASSETS.pandesalSmall} className="size-6 object-contain" />
            ),
         { count: 2, spreadX: 70, rise: 90 }
      );
   };

   return (
      <button
         type="button"
         onClick={handleTap}
         aria-label="Pet your Moodeng"
         className="absolute left-1/2 h-[164px] w-[164px] -translate-x-1/2 touch-manipulation select-none"
         style={{ top }}
      >
         <span ref={ref} className="block h-full w-full">
            <DesignImage
               src={src}
               alt={alt}
               // Designer: a tier the borrower hasn't reached yet shows in gray (fully opaque) while browsing with the arrows.
               className={clsx('h-full w-full transition-[filter] duration-300', isLocked && 'grayscale')}
            />
         </span>
         {layer}
      </button>
   );
}

const formatUsd = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

export default function DashboardV2Hero({
   model,
   showRealAvatar,
   onVerify,
   nextLimit = 0,
   pandesalEarnedLabel = null,
   ladderLive = false,
   outfit = null
}: DashboardV2HeroProps) {
   // No level numbers (2026-11-27): one number they can act on — the next loan, else their limit. With the raise
   // amounts hidden (src/lib/raiseAmountHidden.ts) always the limit they have.
   const hideAmount = useRaiseAmountHidden();
   const showNext = !hideAmount && model.isVerified && nextLimit > model.creditLimit;
   const heroAmount = model.isVerified ? (showNext ? nextLimit : model.creditLimit) : 15;
   const heroLabel = !model.isVerified ? 'First loan' : showNext ? 'Next loan' : 'Limit';
   const verifyTap = !model.isVerified ? onVerify : undefined;
   const avatarColumn = (
      <>
         {showRealAvatar ? (
            <UserAvatar size={63} alt={model.firstName} clickable={false} className="-mb-3.5" />
         ) : (
            <DesignImage src={DASHBOARD_V2_ASSETS.sampleAvatar} className="-mb-3.5 h-[63px] w-[63px] rounded-full object-cover" />
         )}
         <span className="relative flex h-5 w-full items-center justify-center gap-0.5 rounded-full border-[0.675px] border-[#c0b9c8] bg-[#efedf1] text-[14px] font-medium leading-none tracking-[-0.84px] text-[#7b6b8c]">
            {model.isVerified ? <DesignImage src={DASHBOARD_V2_ASSETS.verified} className="h-3.5 w-3.5" /> : null}
            {model.isVerified ? 'Verified' : 'Unverified'}
         </span>
      </>
   );
   const currentTierIndex = Math.max(
      MOODENG_TIERS.findIndex((tier) => tier.id === model.tier),
      0
   );
   const [browsedTierIndex, setBrowsedTierIndex] = useState(currentTierIndex);
   const [isTrustTipOpen, setIsTrustTipOpen] = useState(!model.isVerified);
   const [isCreditTipOpen, setIsCreditTipOpen] = useState(model.creditLevel === 0);
   const browsedTier = MOODENG_TIERS[browsedTierIndex] ?? MOODENG_TIERS[0];
   const markerX = getPandesalMarkerX(model.pandesal);
   const dressed = outfit && browsedTierIndex === currentTierIndex ? outfit : null;
   const creditAvailable = Math.max(model.creditLimit - model.creditInUse, 0);
   const availablePercent = model.creditLimit > 0 ? (creditAvailable / model.creditLimit) * 100 : 0;
   const fillPercent = availablePercent > 0 ? Math.max(availablePercent, CREDIT_BAR_MIN_PERCENT) : 0;

   return (
      <section className="relative h-[408px] w-full" aria-label="Your Moodeng">
         <div className="absolute inset-x-0 top-0 h-[360px] overflow-hidden">
            <DesignImage
               src={DASHBOARD_V2_ASSETS.heroBackground}
               className="absolute left-0 top-[-54px] h-[414px] w-full object-cover dark:brightness-[0.85]"
            />
         </div>
         <div
            className="absolute inset-x-0 top-[338px] h-[70px] rounded-t-[28px] bg-gradient-to-b from-dv2-tab to-dv2-page"
            aria-hidden="true"
         />

         {/* Greeting */}
         {/* right-[125px] keeps the greeting clear of Help + Home on narrow phones. */}
         <div className="absolute left-5 right-[125px] top-5 flex min-w-0 items-center gap-2.5">
            {verifyTap ? (
               <button
                  type="button"
                  onClick={verifyTap}
                  aria-label="Get verified"
                  className="flex w-[73px] shrink-0 flex-col items-center transition-transform duration-150 active:scale-95"
               >
                  {avatarColumn}
               </button>
            ) : (
               <div className="flex w-[73px] shrink-0 flex-col items-center">{avatarColumn}</div>
            )}
            <div className="flex min-w-0 flex-col">
               <p className="truncate text-[clamp(18px,5.4vw,22px)] font-semibold leading-[1.2] text-dv2-scene">Hi {model.firstName}!</p>
               <p className="whitespace-nowrap text-[clamp(13px,4vw,16px)] leading-[18px] text-[#594d65]">
                  Live for {model.daysLive} {model.daysLive === 1 ? 'day' : 'days'}
               </p>
            </div>
         </div>

         {/* Help + Home */}
         <div className="absolute right-0 top-7 flex items-center gap-[11px]">
            <Link to="/help" className="flex w-[38px] flex-col items-center transition duration-150 hover:opacity-80 active:scale-90">
               <DesignImage src={DASHBOARD_V2_ASSETS.help} className="-mb-1 h-7 w-7" />
               <span className="text-[14px] leading-[18px] tracking-[-0.56px] text-[#594d65]">Help</span>
            </Link>
            <Link
               to="/"
               className="flex h-12 w-[72px] items-start rounded-l-[27px] bg-[rgba(137,153,163,0.62)] py-[3px] pl-3.5 pr-5 transition duration-150 hover:bg-[rgba(137,153,163,0.8)] active:scale-95"
            >
               <span className="flex w-[38px] flex-col items-center">
                  <DesignImage src={DASHBOARD_V2_ASSETS.home} className="-mb-1 h-7 w-7" />
                  <span className="text-[14px] leading-[18px] tracking-[-0.56px] text-white">Home</span>
               </span>
            </Link>
         </div>

         {/* Trust tip bubble */}
         {isTrustTipOpen ? (
            <div className="absolute left-[calc(50%-75px)] top-[77px] w-[168px]">
               <div className="relative mt-2.5 rounded-[10px] bg-[#fffef7]/80 px-[7px] py-[6px]">
                  <p className="text-[14px] font-medium leading-[14px] text-[#7b6b8c]">Grow your Trust with on-time micro-loans.</p>
                  <span className="absolute -bottom-2 left-[18px] h-0 w-0 border-x-[7px] border-t-[8px] border-x-transparent border-t-[#fffef7]/80" />
               </div>
               <button
                  type="button"
                  onClick={() => setIsTrustTipOpen(false)}
                  className="absolute right-0 top-0 h-5 w-5"
                  aria-label="Dismiss tip"
               >
                  <DesignImage src={DASHBOARD_V2_ASSETS.close} className="h-5 w-5" />
               </button>
            </div>
         ) : null}

         {/* Moodeng + tier browsing */}
         <PettableMoodeng
            src={dressed ? dressed.src : getMoodengAsset(browsedTier.id, model.mood)}
            alt={dressed ? dressed.alt : `${browsedTier.label} Moodeng${browsedTierIndex > currentTierIndex ? ' (not reached yet)' : ''}`}
            mood={model.mood}
            isLocked={browsedTierIndex > currentTierIndex}
            // The dressed art stands with its feet on the box's bottom edge; the waiting (lying) stage art does not,
            // so a dressed Moodeng takes the standing spot there.
            top={dressed && model.mood === 'waiting' ? CHARACTER_TOP.repaid : CHARACTER_TOP[model.mood]}
         />
         <button
            type="button"
            onClick={() => setBrowsedTierIndex((index) => Math.max(index - 1, 0))}
            disabled={browsedTierIndex === 0}
            className="absolute left-0 top-[163px] h-20 w-20 transition-transform duration-150 enabled:hover:-translate-x-0.5 enabled:hover:scale-105 enabled:active:scale-90 disabled:opacity-40"
            aria-label="Previous Moodeng tier"
         >
            <DesignImage src={DASHBOARD_V2_ASSETS.arrowLeft} className="h-20 w-20" />
         </button>
         <button
            type="button"
            onClick={() => setBrowsedTierIndex((index) => Math.min(index + 1, MOODENG_TIERS.length - 1))}
            disabled={browsedTierIndex === MOODENG_TIERS.length - 1}
            className="absolute right-0 top-[163px] h-20 w-20 transition-transform duration-150 enabled:hover:translate-x-0.5 enabled:hover:scale-105 enabled:active:scale-90 disabled:opacity-40"
            aria-label="Next Moodeng tier"
         >
            <DesignImage src={DASHBOARD_V2_ASSETS.arrowRight} className="h-20 w-20" />
         </button>

         {/* Tier track (also the guided tour's "Trust" stop) */}
         <div
            className="pointer-events-none absolute inset-x-0 top-[255px] h-[70px]"
            data-tour-target="dashboard-trust-score-heading"
            aria-hidden="true"
         />
         <DesignImage src={getTierTrackAsset(model.tier)} className="absolute left-0 top-[260px] h-7 w-full" />
         {/* Designer: the dot of the tier being browsed with the arrows lights up red and slides along the track. */}
         <span
            className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#ff3b4f] shadow-[0_0_0_4px_rgba(255,59,79,0.3),0_1px_3px_rgba(0,0,0,0.3)] transition-[left,top] duration-300"
            style={{
               left: `${(TIER_DOT_X[browsedTierIndex] / TRACK_WIDTH) * 100}%`,
               top: TRACK_TOP + trackYAt(TIER_DOT_X[browsedTierIndex])
            }}
            aria-hidden="true"
         />
         {/* "You are here": a pandesal sitting on the track at the user's progress toward the next tier.
             The track stretches horizontally with the screen but keeps its 28px height, so x is a
             percentage and y is pixels. */}
         <DesignImage
            src={DASHBOARD_V2_ASSETS.pandesalSmall}
            alt={`You have ${model.pandesal} pandesal`}
            className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-[85%] object-contain drop-shadow-[0_2px_2px_rgba(60,40,0,0.35)] transition-[left,top] duration-500"
            style={{ left: `${(markerX / TRACK_WIDTH) * 100}%`, top: TRACK_TOP + trackYAt(markerX) }}
         />
         {MOODENG_TIERS.map((tier, index) => {
            const layout = TIER_LABEL_LAYOUT[index];
            const isCurrent = index === currentTierIndex;
            return (
               <div
                  key={tier.id}
                  className={clsx(
                     'absolute flex flex-col items-center text-center italic',
                     isCurrent ? 'text-[#303520]' : 'text-[#516024]'
                  )}
                  style={{ left: layout.left, top: layout.top, width: layout.width }}
               >
                  <span className="text-[16px] font-black leading-[10px]">{tier.label}</span>
                  <span className="whitespace-nowrap text-[clamp(12px,3.2vw,14px)] font-semibold leading-[18px]">
                     {isCurrent && pandesalEarnedLabel ? pandesalEarnedLabel : <>{isCurrent ? model.pandesal : tier.minPandesal}pandesal</>}
                  </span>
               </div>
            );
         })}

         {/* Credit level */}
         <div className="absolute inset-x-5 top-[347px] flex items-end justify-between gap-2" data-tour-target="dashboard-credit-level">
            <div className="flex shrink-0 items-baseline gap-0.5">
               <span className="text-[clamp(28px,7.7vw,34px)] font-black italic leading-[1.2] tracking-[-0.68px] text-[#735dfa] dark:text-[#9d8cff]">
                  ${heroAmount}
               </span>
               <span className="ml-1 bg-gradient-to-r from-[#c3bbce] to-[#a78acf] bg-clip-text text-[clamp(16px,4.6vw,20px)] font-semibold leading-9 text-transparent">
                  {heroLabel}
               </span>
               {/* The icon is 14px; the ::before gives it a ~38px tap area (PostHog: rage-taps on it). */}
               <button
                  type="button"
                  onClick={() => setIsCreditTipOpen((isOpen) => !isOpen)}
                  className="relative ml-0.5 h-3.5 w-3.5 self-center touch-manipulation before:absolute before:-inset-3 before:content-['']"
                  aria-label="About credit level"
                  aria-expanded={isCreditTipOpen}
               >
                  <DesignImage src={DASHBOARD_V2_ASSETS.info} className="h-3.5 w-3.5" />
               </button>
            </div>
            <p className="min-w-0 whitespace-nowrap pb-2 text-right text-[clamp(14px,4.5vw,20px)] font-medium leading-4 tracking-[0.2px]">
               {/* Borrowing room, which is what a borrower actually needs here. Before a limit exists
                   (unverified) it falls back to the "Verify to unlock your first loan" hint. */}
               {model.creditLimit > 0 ? (
                  <>
                     <span className="text-[#4f36ef] dark:text-[#b3a6ff]">{formatUsd(creditAvailable)}</span>
                     <span className="text-[#c0b9c8] dark:text-[#8f819e]"> of {formatUsd(model.creditLimit)} left</span>
                  </>
               ) : verifyTap ? (
                  <button type="button" onClick={verifyTap} className="active:opacity-70">
                     <span className="text-[#4f36ef] underline decoration-[#4f36ef]/40 underline-offset-4 dark:text-[#b3a6ff]">
                        {model.creditHint.highlight}
                     </span>
                     <span className="text-[#c0b9c8] dark:text-[#8f819e]">{model.creditHint.rest}</span>
                  </button>
               ) : (
                  <>
                     <span className="text-[#4f36ef] dark:text-[#b3a6ff]">{model.creditHint.highlight}</span>
                     <span className="text-[#c0b9c8] dark:text-[#8f819e]">{model.creditHint.rest}</span>
                  </>
               )}
            </p>
         </div>
         {/* Credit limit gauge: how much of the limit is free to borrow right now. */}
         <div
            className="absolute inset-x-5 top-[391px] h-[17px] rounded-full border-[3px] border-dv2-card bg-[#eee] dark:bg-[#2a2235]"
            role="meter"
            aria-label="Credit available to borrow"
            aria-valuemin={0}
            aria-valuemax={model.creditLimit}
            aria-valuenow={creditAvailable}
            aria-valuetext={`${formatUsd(creditAvailable)} of ${formatUsd(model.creditLimit)} available`}
         >
            <div
               className="h-[11px] max-w-full rounded-full bg-gradient-to-r from-[#ebddff] to-[#4f36f0] transition-[width] dark:from-[#3d2f86] dark:to-[#9b8bff] duration-500"
               style={{ width: `${fillPercent}%` }}
            />
         </div>
         {isCreditTipOpen ? (
            <div className="absolute left-[calc(50%-43px)] top-[384px] z-10 w-[167px]" role="tooltip">
               <span className="absolute left-[17px] top-0 h-0 w-0 border-x-[7px] border-b-[8px] border-x-transparent border-b-[#34268e]/80" />
               <p className="mt-1.5 rounded-[10px] bg-[#34268e]/80 px-[7px] py-[6px] text-[14px] font-medium leading-[14px] text-white">
                  {/* Unverified people can't borrow yet, so "repay a loan" was the wrong next step for them. */}
                  {model.isVerified
                     ? 'Pay back a full-limit loan in its best days to grow your limit.'
                     : ladderLive
                       ? 'Get verified to unlock your first loan.'
                       : 'Get verified to unlock your first $15 loan.'}
               </p>
            </div>
         ) : null}
      </section>
   );
}
