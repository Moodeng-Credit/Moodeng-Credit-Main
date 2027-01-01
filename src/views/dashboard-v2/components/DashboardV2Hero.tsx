import { lazy, type ReactNode, Suspense, useEffect, useId, useRef, useState } from 'react';

import clsx from 'clsx';
import { ChevronRight, Heart, Star } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useFloatingParticles, useReplayClass } from '@/components/motion/TapDelight';
import UserAvatar from '@/components/UserAvatar';

import { DASHBOARD_V2_ASSETS, getMoodengAsset, getTierTrackAsset } from '@/views/dashboard-v2/assets';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import { MOODENG_TIERS } from '@/views/dashboard-v2/dashboardV2Model';
import type { HomeCopy } from '@/views/dashboard-v2/homeCopy';
import type { DashboardV2Model, MoodengMood } from '@/views/dashboard-v2/types';
import type { DressWorn } from '@/views/pandesal/types';

// The dressed doll and its list of pictures: only for who has dressed her.
const Doll = lazy(() => import('@/views/pandesal/dress/Doll'));

interface DashboardV2HeroProps {
   model: DashboardV2Model;
   copy: HomeCopy;
   /** Sample states have no signed-in user, so they fall back to the design's placeholder avatar. */
   showRealAvatar: boolean;
   /** Unverified: tapping the avatar + "Unverified" badge goes to their next verification step (PostHog, Nov 2026:
    *  people tapped it and nothing happened). */
   onVerify?: () => void;
   /** Pandesal hook (contract CHANGES 32): "142 earned" under their tier while spending is on; unset = unchanged. */
   pandesalEarnedLabel?: string | null;
   /** Moodeng's wardrobe: the outfit she wears (whole dressed art, same box and spot); unset = unchanged. Shown on
    *  their own Moodeng only: browsing the other stages with the arrows shows the stage art as before. */
   outfit?: { src: string; alt: string } | null;
   /** The dressing room: what she has dressed her own Moodeng in (at least one piece); shown instead of the stage art and the
    *  outfit, in the same spot. Unset = unchanged. */
   doll?: { worn: DressWorn; alt: string } | null;
   /** Moodeng's place: with it, their own Moodeng (stages folded) is a link there; unset = she is only petted, as before. */
   door?: { to: string; label: string; onVisit: () => void } | null;
   /** The four Moodeng stages, folded behind the chip under the name. The page holds it (the guided tour opens it). */
   tiersOpen: boolean;
   onTiersOpenChange: (open: boolean) => void;
}

// One illustrated scene (design "credit line dial", 2026-12-22): 244px tall, or 338 with the stages open. The page's
// sheet starts 22px above its bottom.
const SCENE = { closed: 244, open: 338 } as const;
const MOODENG_BOX = { closed: { top: 86, size: 132 }, open: { top: 96, size: 148 } } as const;

// Widths are the Figma px over the 440px frame, so the labels scale down on narrow phones.
const TIER_LABEL_LAYOUT = [
   { left: '7.5%', width: '16.4%', top: 262 },
   { left: '28.64%', width: '19.8%', top: 270 },
   { left: '50.9%', width: '20.7%', top: 270 },
   { left: '73.86%', width: '20.7%', top: 262 }
];

// Where the four tier dots sit inside the 440×28 tier-track artwork (measured from the PNGs).
const TRACK_TOP = 236;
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
   top,
   size,
   picture
}: {
   /** Drawn instead of `src`, given the plain picture to show until it is there. */
   picture?: (plain: ReactNode) => ReactNode;
   src: string;
   alt: string;
   mood: MoodengMood;
   isLocked: boolean;
   top: number;
   size: number;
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

   const plain = (
      <DesignImage
         src={src}
         alt={alt}
         // Designer: a tier the borrower hasn't reached yet shows in gray (fully opaque) while browsing with the arrows.
         className={clsx('h-full w-full transition-[filter] duration-300', isLocked && 'grayscale')}
      />
   );
   return (
      <button
         type="button"
         onClick={handleTap}
         aria-label="Pet your Moodeng"
         className="absolute left-1/2 -translate-x-1/2 touch-manipulation select-none transition-[top,width,height] duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
         style={{ top, width: size, height: size }}
      >
         <span ref={ref} className="block h-full w-full">
            {picture ? picture(plain) : plain}
         </span>
         {layer}
      </button>
   );
}

/** The scene on top of the home: who they are, their Moodeng, and (folded) the four stages she grows through. */
export default function DashboardV2Hero({
   model,
   copy,
   showRealAvatar,
   onVerify,
   pandesalEarnedLabel = null,
   outfit = null,
   doll = null,
   door = null,
   tiersOpen,
   onTiersOpenChange
}: DashboardV2HeroProps) {
   const verifyTap = !model.isVerified ? onVerify : undefined;
   const avatarColumn = (
      <>
         {showRealAvatar ? (
            <UserAvatar size={63} alt={model.firstName} clickable={false} className="-mb-3.5" />
         ) : (
            <DesignImage src={DASHBOARD_V2_ASSETS.sampleAvatar} className="-mb-3.5 h-[63px] w-[63px] rounded-full object-cover" />
         )}
         {/* As wide as its words ("Hindi pa verified" is longer than the avatar), always one line. */}
         <span
            className={clsx(
               'relative flex h-5 w-max min-w-full items-center justify-center gap-0.5 whitespace-nowrap rounded-full border-[0.675px] border-[#c0b9c8] bg-[#efedf1] px-1 font-medium leading-none text-[#7b6b8c]',
               model.isVerified ? 'text-[14px] tracking-[-0.84px]' : 'text-[12px] tracking-[-0.5px]'
            )}
         >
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
   // Folded again (or another account's numbers): back to their own Moodeng.
   useEffect(() => {
      if (!tiersOpen) setBrowsedTierIndex(currentTierIndex);
   }, [tiersOpen, currentTierIndex]);
   const panelId = useId();
   const chipRef = useRef<HTMLButtonElement>(null);
   const browsedTier = MOODENG_TIERS[browsedTierIndex] ?? MOODENG_TIERS[0];
   // An arrow with nothing behind it was dimmed and dead, and got tapped again and again. It shakes and says why instead.
   const [end, setEnd] = useState<{ n: number; side: 'first' | 'last' } | null>(null);
   useEffect(() => {
      if (!end) return undefined;
      const timer = window.setTimeout(() => setEnd(null), 3000);
      return () => window.clearTimeout(timer);
   }, [end]);
   const browse = (step: -1 | 1) => {
      const next = browsedTierIndex + step;
      if (next < 0 || next >= MOODENG_TIERS.length) {
         setEnd((had) => ({ n: (had?.n ?? 0) + 1, side: step < 0 ? 'first' : 'last' }));
         return;
      }
      setEnd(null);
      setBrowsedTierIndex(next);
   };
   const markerX = getPandesalMarkerX(model.pandesal);
   const dressed = outfit && browsedTierIndex === currentTierIndex ? outfit : null;
   const own = doll && browsedTierIndex === currentTierIndex ? doll : null;
   /** Her, piece by piece, standing where the plain picture stands; `label` '' = the link says it. */
   const dollArt = (height: number, label: string, plain: ReactNode) =>
      own ? (
         <Suspense fallback={plain}>
            <Doll
               worn={own.worn}
               label={label}
               className="transition-transform duration-150 active:scale-[0.96] motion-reduce:transition-none"
               style={{ height, margin: '0 auto' }}
            />
         </Suspense>
      ) : (
         plain
      );
   const moodengBox = tiersOpen ? MOODENG_BOX.open : MOODENG_BOX.closed;

   return (
      <section
         className="relative w-full overflow-hidden transition-[height] duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
         style={{ height: tiersOpen ? SCENE.open : SCENE.closed }}
         aria-label="Your Moodeng"
      >
         <DesignImage
            src={DASHBOARD_V2_ASSETS.heroBackground}
            width={880}
            height={828}
            fetchPriority="high"
            className="absolute left-0 top-[-40px] h-[414px] w-full object-cover dark:brightness-[0.85]"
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
            <div className="flex min-w-0 flex-col items-start gap-1">
               <p className="max-w-full truncate text-[clamp(18px,5.4vw,22px)] font-semibold leading-[1.2] text-dv2-scene">
                  Hi {model.firstName}!
               </p>
               {/* Their stage; a tap opens the four stages below (also the guided tour's "Trust" stop). 26px high, 44 to tap. */}
               <button
                  ref={chipRef}
                  type="button"
                  onClick={() => onTiersOpenChange(!tiersOpen)}
                  aria-expanded={tiersOpen}
                  aria-controls={panelId}
                  data-tour-target="dashboard-trust-score-heading"
                  className="relative inline-flex h-[26px] touch-manipulation items-center gap-[3px] whitespace-nowrap rounded-full bg-white/[0.78] pl-2.5 pr-1.5 text-[13px] font-semibold text-[#4f36ef] before:absolute before:-inset-x-1 before:-inset-y-[9px] before:content-['']"
               >
                  {MOODENG_TIERS[currentTierIndex].label}
                  <span className="font-medium text-[#594d65] max-[411px]:hidden">
                     · {pandesalEarnedLabel ?? `${model.pandesal} pandesal`}
                  </span>
                  {/* Under 412px the words ran under Help: the number and a small pandesal instead (under 360px only the stage). */}
                  <span className="hidden items-center gap-[3px] font-medium text-[#594d65] min-[360px]:max-[411px]:inline-flex">
                     · {pandesalEarnedLabel?.match(/\d[\d,.]*/)?.[0] ?? model.pandesal}
                     <DesignImage src={DASHBOARD_V2_ASSETS.pandesalSmall} alt="pandesal" className="h-4 w-4 object-contain" />
                  </span>
                  <ChevronRight
                     className={clsx(
                        'h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none',
                        tiersOpen && 'rotate-90'
                     )}
                     strokeWidth={2.4}
                     aria-hidden="true"
                  />
               </button>
               {tiersOpen ? (
                  <p className="whitespace-nowrap text-[13px] leading-[17px] text-[#594d65]">{copy.liveFor(model.daysLive)}</p>
               ) : null}
            </div>
         </div>

         {/* Help + Home */}
         <div className="absolute right-0 top-7 flex items-center gap-[11px]">
            <Link to="/help" className="flex w-[38px] flex-col items-center transition duration-150 hover:opacity-80 active:scale-90">
               <DesignImage src={DASHBOARD_V2_ASSETS.help} className="-mb-1 h-7 w-7" />
               <span className="whitespace-nowrap text-[14px] leading-[18px] tracking-[-0.56px] [-webkit-text-size-adjust:100%] [text-size-adjust:100%] text-[#594d65]">Help</span>
            </Link>
            <Link
               to="/"
               className="flex h-12 w-[72px] items-start rounded-l-[27px] bg-[rgba(137,153,163,0.62)] py-[3px] pl-3.5 pr-5 transition duration-150 hover:bg-[rgba(137,153,163,0.8)] active:scale-95"
            >
               <span className="flex w-[38px] flex-col items-center">
                  <DesignImage src={DASHBOARD_V2_ASSETS.home} className="-mb-1 h-7 w-7" />
                  <span className="whitespace-nowrap text-[14px] leading-[18px] tracking-[-0.56px] [-webkit-text-size-adjust:100%] [text-size-adjust:100%] text-white">Home</span>
               </span>
            </Link>
         </div>

         {door && !tiersOpen ? (
            <Link
               to={door.to}
               onClick={door.onVisit}
               data-testid="place-door"
               className="absolute left-1/2 flex -translate-x-1/2 touch-manipulation select-none flex-col items-center rounded-2xl"
               // Her outfits stand on the bottom edge of their picture: smaller, so the label never covers her feet.
               style={{ top: moodengBox.top - (dressed && !own ? 6 : 12) }}
            >
               {dollArt(
                  moodengBox.size - 8,
                  '',
                  <DesignImage
                     src={dressed ? dressed.src : getMoodengAsset(model.tier, model.mood)}
                     alt=""
                     className="transition-transform duration-150 active:scale-[0.96] motion-reduce:transition-none"
                     style={{ width: moodengBox.size - (dressed ? 20 : 8), height: moodengBox.size - (dressed ? 20 : 8) }}
                  />
               )}
               <span
                  className={clsx(
                     own ? '-mt-1' : dressed ? '-mt-2' : '-mt-3.5',
                     'inline-flex h-[26px] items-center gap-0.5 whitespace-nowrap rounded-full bg-white pl-3 pr-1.5 text-[14px] font-semibold text-[#4f36ef] shadow-[0_2px_5px_rgba(40,30,80,0.16)]'
                  )}
               >
                  {door.label}
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" />
               </span>
            </Link>
         ) : (
            <PettableMoodeng
               src={dressed ? dressed.src : getMoodengAsset(browsedTier.id, model.mood)}
               alt={
                  dressed ? dressed.alt : `${browsedTier.label} Moodeng${browsedTierIndex > currentTierIndex ? ' (not reached yet)' : ''}`
               }
               mood={model.mood}
               isLocked={browsedTierIndex > currentTierIndex}
               top={moodengBox.top}
               size={moodengBox.size}
               picture={own ? (plain) => dollArt(moodengBox.size, own.alt, plain) : undefined}
            />
         )}

         {/* The four stages, folded behind the chip */}
         <div id={panelId}>
            {tiersOpen ? (
               <>
                  <button
                     type="button"
                     onClick={() => {
                        onTiersOpenChange(false);
                        chipRef.current?.focus({ preventScroll: true });
                     }}
                     className="absolute right-3 top-[92px] h-7 rounded-full bg-white/[0.78] px-3 text-[13px] font-semibold text-[#4f36ef] before:absolute before:-inset-2 before:content-['']"
                  >
                     {copy.close}
                  </button>
                  <button
                     type="button"
                     onClick={() => browse(-1)}
                     aria-disabled={browsedTierIndex === 0}
                     className="absolute left-0 top-[130px] h-16 w-16 touch-manipulation transition-transform duration-150 active:scale-90 aria-disabled:opacity-40"
                     aria-label="Previous Moodeng tier"
                  >
                     <span className={end?.side === 'first' ? 'blocked-tap-shake block' : 'block'} key={end?.side === 'first' ? end.n : 0}>
                        <DesignImage src={DASHBOARD_V2_ASSETS.arrowLeft} className="h-16 w-16" />
                     </span>
                  </button>
                  <button
                     type="button"
                     onClick={() => browse(1)}
                     aria-disabled={browsedTierIndex === MOODENG_TIERS.length - 1}
                     className="absolute right-0 top-[130px] h-16 w-16 touch-manipulation transition-transform duration-150 active:scale-90 aria-disabled:opacity-40"
                     aria-label="Next Moodeng tier"
                  >
                     <span className={end?.side === 'last' ? 'blocked-tap-shake block' : 'block'} key={end?.side === 'last' ? end.n : 0}>
                        <DesignImage src={DASHBOARD_V2_ASSETS.arrowRight} className="h-16 w-16" />
                     </span>
                  </button>

                  <div aria-live="polite">
                     {end ? (
                        <p
                           className={clsx(
                              'absolute top-[186px] z-10 max-w-[112px] rounded-[12px] bg-white px-2.5 py-1.5 text-[14px] font-semibold leading-[18px] text-[#3b2f4a] shadow-[0_2px_8px_rgba(40,30,80,0.18)]',
                              end.side === 'first' ? 'left-3' : 'right-3'
                           )}
                           data-testid="tier-end"
                        >
                           {end.side === 'first' ? copy.firstStage(MOODENG_TIERS[0].label) : copy.lastStage(MOODENG_TIERS[MOODENG_TIERS.length - 1].label)}
                        </p>
                     ) : null}
                  </div>

                  <DesignImage src={getTierTrackAsset(model.tier)} className="absolute left-0 top-[236px] h-7 w-full" />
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
                           <span className="text-[15px] font-black leading-[14px]">{tier.label}</span>
                           <span className="whitespace-nowrap text-[12px] font-semibold leading-[14px] max-[359px]:text-[10.5px] max-[359px]:tracking-[-0.3px]">
                              {isCurrent && pandesalEarnedLabel
                                 ? pandesalEarnedLabel
                                 : `${isCurrent ? model.pandesal : tier.minPandesal} pandesal`}
                           </span>
                        </div>
                     );
                  })}
               </>
            ) : null}
         </div>
      </section>
   );
}
