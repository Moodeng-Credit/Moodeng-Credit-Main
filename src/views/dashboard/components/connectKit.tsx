import { type ButtonHTMLAttributes, type CSSProperties, type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';

import { Check, Lock } from 'lucide-react';

import { pointAtNext } from '@/lib/pointAtNext';
import { useReplayClass } from '@/components/motion/TapDelight';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { playSuccess } from '@/lib/uiSounds';
import { CONNECT_HIPPOS } from '@/views/dashboard/components/connectHippos';
import { StepDoneFilm } from '@/views/dashboard/components/StepDoneFilm';

// Visual kit for the Connect → Approve → Apply screens, taken from the Milestone_9.23 Figma
// (verify_popup / milestones): a lavender-to-white hero with a 3D hippo, a short bold title, a
// step trail, big tappable option cards (#f8f1ff fill, #7661f9 border, speech-bubble badge) and a
// purple gradient pill CTA. Kept deliberately text-light — one line of copy per idea.

export { CONNECT_HIPPOS };

const FIGMA = {
   heading: '#594d65',
   muted: '#7b6b8c',
   purple: '#6b55f7',
   cardFill: '#f8f1ff',
   cardBorder: '#7661f9'
};

export function ConnectHero({
   image,
   title,
   subtitle,
   trail,
   small = false,
   below,
   film,
   scene
}: {
   /** Left out (and no `film`): only the words, for a card that has its own film right under them. */
   image?: string;
   /** A film in the place of `image`, in the same box: the hippo about 100 px high, 75 when `small`. */
   film?: ReactNode;
   title: ReactNode;
   subtitle?: ReactNode;
   trail?: ReactNode;
   /** A long screen: a smaller hippo, so the first thing to tap is on the screen at once. */
   small?: boolean;
   /** One short thing under the hippo that belongs to the hello, like the first loan line. */
   below?: ReactNode;
   /** A whole picture of its own, above the words, instead of `image` beside them. */
   scene?: ReactNode;
}) {
   // Duolingo-style: the step trail on top as the progress bar, then the hippo "saying" the step in
   // a speech bubble — one compact header, so the step's content and its button get the screen.
   // No hippo beside the words: they take the whole width, and the bubble has no tip.
   const alone = Boolean(scene) || !(film || image);
   return (
      // Her words, her picture, the step marks and the loan line get tapped: that points at the button. Anything of its own
      // inside keeps its tap.
      <div
         className="-mx-5 -mt-5 flex flex-col gap-3 bg-gradient-to-b from-[#f3ecff] via-[#faf7ff] to-white px-5 pb-1 pt-4 dark:from-[#211735] dark:via-[#171024] dark:to-[#100d17]"
         onClick={(event) => {
            if (!(event.target as Element).closest('button, a, input, label')) pointAtNext(event.currentTarget);
         }}
      >
         {trail ? <div className="w-full">{trail}</div> : null}
         <div className={alone ? 'flex flex-col gap-3' : 'flex flex-wrap items-end gap-1'}>
            {scene ??
               film ??
               (image ? (
                  <img
                     alt=""
                     aria-hidden="true"
                     className={`${small ? 'h-[84px] w-[72px]' : 'h-[112px] w-[96px]'} shrink-0 select-none object-contain drop-shadow-[0_8px_12px_rgba(89,77,101,0.18)]`}
                     draggable={false}
                     src={image}
                  />
               ) : null)}
            {/* No thick bottom edge: that is what our buttons have, and people tapped her words (30 days to 2027-01-01).
                With large text a long word does not fit beside her: then the words go under her (min-w-min + wrap). */}
            <div
               className={`connect-bubble-in relative ${alone ? '' : small ? 'mb-1.5' : 'mb-5'} min-w-min flex-1 rounded-[18px] border-2 border-[#e5ddf0] bg-white px-4 ${small ? 'py-2' : 'py-3'} text-left dark:border-[#3a2d4f]`}
            >
               {alone ? null : (
                  <span
                     aria-hidden="true"
                     className="absolute -left-[9px] bottom-4 size-4 rotate-45 border-b-2 border-l-2 border-[#e5ddf0] bg-white dark:border-[#3a2d4f]"
                  />
               )}
               <h3 className="relative text-[20px] font-extrabold leading-[24px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff] max-[339px]:text-[18px] max-[339px]:leading-[22px]">
                  {title}
               </h3>
               {subtitle ? (
                  <p className="relative mt-1 text-[14px] font-normal leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{subtitle}</p>
               ) : null}
            </div>
         </div>
         {below}
      </div>
   );
}

// "1 Messenger — 2 About you — 3 Your goal — 4 Book call", joined by a line. Each time a step opens it
// plays forward: the first circle fills with a check, the line draws to the next, that one fills…
// until it reaches the current step, which lights up. Done = purple check, current = glowing ring,
// upcoming = grey. All CSS (connect-trail-* in globals.css), off for reduced motion.
const TRAIL_START_S = 0.15;
const TRAIL_STEP_S = 0.42;
// Step names that stay in short English, like the names around them. The page translation is written for sentences:
// in Taglish "Answer" is "Sagutin", too wide for a step and out of place next to "Done" and "Videos".
const KEEP_ENGLISH: Partial<Record<LocaleCode, string[]>> = {
   fil: ['Answer', 'Done', 'You', 'Watch', 'Job', 'Income', 'Health', 'Videos', 'Check']
};
// One-word names wider than one of seven steps ("Penghasilan", "Kesehatan" print over each other): shorter here only.
const SHORT_NAMES: Partial<Record<LocaleCode, Record<string, string>>> = {
   id: { Income: 'Gaji', Health: 'Sehat' }
};

export function StepTrail({ steps, current }: { steps: string[]; current: number }) {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   // Seven steps on the smallest phones (under 360 px): smaller names and a slightly wider bar, so they never touch.
   const many = steps.length > 5;
   const at = (index: number) => `${(TRAIL_START_S + index * TRAIL_STEP_S).toFixed(2)}s`;
   return (
      <ol
         aria-label={
            current >= steps.length ? `All ${steps.length} steps done` : `Step ${current + 1} of ${steps.length}: ${steps[current]}`
         }
         // The names under the circles keep their size: with large text they printed over each other. Read out in full above.
         className={`flex w-full items-start justify-between [-webkit-text-size-adjust:100%] [text-size-adjust:100%] ${many ? 'max-[359px]:-mx-2 max-[359px]:w-[calc(100%+16px)]' : ''}`}
      >
         {steps.map((label, index) => {
            const done = index < current;
            const now = index === current;
            const isLast = index === steps.length - 1;
            const short = many ? SHORT_NAMES[locale]?.[label] : undefined;
            return (
               <li className="relative flex min-w-0 flex-1 flex-col items-center gap-1" key={label}>
                  {isLast ? null : (
                     <span
                        aria-hidden="true"
                        className="absolute left-[calc(50%+18px)] right-[calc(-50%+18px)] top-[12.5px] h-[3px] overflow-hidden rounded-full bg-[#e7e2ee] dark:bg-[#2f2640]"
                     >
                        {done ? (
                           <span
                              className="connect-trail-line block h-full w-full origin-left rounded-full bg-[#6b55f7]"
                              style={{ animationDelay: `calc(${at(index)} + 0.2s)` }}
                           />
                        ) : null}
                     </span>
                  )}
                  <span
                     className={`relative grid size-7 place-items-center rounded-full text-[12px] font-bold ${
                        done
                           ? 'connect-trail-fill bg-[#6b55f7] text-white'
                           : now
                             ? 'connect-trail-current bg-white text-[#6b55f7] dark:text-[#b4a6ff] shadow-[0_0_0_4px_rgba(107,85,247,0.15)] ring-2 ring-[#6b55f7]'
                             : 'bg-[#efedf1] text-[#b3a9bf] dark:bg-[#2a2235] dark:text-[#6f6280]'
                     }`}
                     style={done || now ? { animationDelay: at(index) } : undefined}
                  >
                     {done ? (
                        <Check
                           aria-hidden="true"
                           className="connect-trail-check size-4"
                           strokeWidth={3}
                           style={{ animationDelay: `calc(${at(index)} + 0.08s)` }}
                        />
                     ) : (
                        index + 1
                     )}
                  </span>
                  {/* As wide as its own step: a long name (other languages) goes on two lines, never over the next one. */}
                  <span
                     key={locale} // a new language starts from the English name again
                     className={`w-full text-balance px-px text-center font-semibold leading-[14px] ${many ? 'text-[11px] max-[359px]:text-[10px] max-[359px]:tracking-tight' : 'text-[11px]'} ${now ? 'text-[#6b55f7] dark:text-[#b4a6ff]' : done ? 'text-[#594d65] dark:text-[#d9cfe8]' : 'text-[#70617F] dark:!text-[#6f6280]'}`}
                     data-i18n-skip={short || KEEP_ENGLISH[locale]?.includes(label) ? '' : undefined}
                  >
                     {short ?? label}
                  </span>
               </li>
            );
         })}
      </ol>
   );
}

// Big tappable card (Figma "btn_verify"): icon, bold purple title + speech-bubble badge, one line.
export function OptionCard({
   icon,
   title,
   badge,
   subtitle,
   onClick,
   href,
   disabled,
   done,
   doneLabel = 'Confirmed',
   onDoneTap,
   main = false
}: {
   icon: ReactNode;
   title: string;
   badge?: string;
   subtitle?: ReactNode;
   onClick?: (event: MouseEvent<HTMLElement>) => void;
   // Render as a real link the person taps (iPhone: a tapped m.me link opens Messenger and leaves
   // this page where it is; opened from script it lands in a new Safari tab instead).
   href?: string;
   disabled?: boolean;
   done?: boolean;
   doneLabel?: string;
   // A tap on the green "done" card: the screen points at what to do next (see ContactsStep).
   onDoneTap?: () => void;
   /** The one thing to do on this screen: drawn as the filled button, not as one of a few choices. */
   main?: boolean;
}) {
   if (done) {
      return <DoneOptionCard doneLabel={doneLabel} onTap={onDoneTap} title={title} />;
   }
   return (
      <OpenOptionCard
         badge={badge}
         disabled={disabled}
         href={href}
         icon={icon}
         onClick={onClick}
         subtitle={subtitle}
         title={title}
         main={main}
      />
   );
}

// Green "done" card. PostHog (Nov 2026): 13 people a week tapped it and nothing happened, so the
// tick pops and the screen points at the next step.
function DoneOptionCard({ title, doneLabel, onTap }: { title: string; doneLabel: string; onTap?: () => void }) {
   const tick = useReplayClass<HTMLSpanElement>();
   return (
      <div
         className="flex min-h-[88px] w-full touch-manipulation select-none items-center gap-3 rounded-[18px] border-2 border-b-[5px] border-[#4aa256] border-b-[#3a8a45] bg-[#eefbf2] px-4 py-3 dark:bg-[#123222]"
         onClick={() => {
            tick.play('tap-squish');
            onTap?.();
         }}
      >
         <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#4aa256] text-white" ref={tick.ref}>
            <Check aria-hidden="true" className="size-6" strokeWidth={3} />
         </span>
         <div className="flex min-w-0 flex-col text-left">
            <span className="text-[18px] font-bold leading-[22px] text-[#2f7a3a] dark:text-[#7ee2a0]">{title}</span>
            <span className="text-[14px] leading-[18px] text-[#3c8248] dark:text-[#9fd8b2]">{doneLabel}</span>
         </div>
      </div>
   );
}

function OpenOptionCard({
   icon,
   title,
   badge,
   subtitle,
   onClick,
   href,
   disabled,
   main = false
}: {
   main?: boolean;
   icon: ReactNode;
   title: string;
   badge?: string;
   subtitle?: ReactNode;
   onClick?: (event: MouseEvent<HTMLElement>) => void;
   href?: string;
   disabled?: boolean;
}) {
   const cardClass =
      'flex min-h-[88px] w-full items-center gap-3 rounded-[18px] border-2 border-b-[5px] px-4 py-3 text-left transition duration-100 ease-out hover:brightness-[0.98] active:translate-y-[3px] active:border-b-2 disabled:cursor-not-allowed disabled:opacity-60 border-[#7661f9] border-b-[#4a35c9] ' +
      (main ? 'bg-[#6b55f7]' : 'bg-[#f8f1ff] dark:bg-[#221a31]');
   const cardStyle = undefined;
   const body = (
      <>
         <span className={`grid size-11 shrink-0 place-items-center ${main ? 'rounded-full bg-white dark:!bg-white' : ''}`}>{icon}</span>
         <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
               <span className={`text-[20px] font-bold leading-[24px] ${main ? 'text-white' : 'text-[#6b55f7] dark:text-[#b4a6ff]'}`}>
                  {title}
               </span>
               {badge ? (
                  <span
                     className={`rounded-br-[12px] rounded-tl-[12px] rounded-tr-[12px] px-2 py-0.5 text-[12px] font-semibold leading-[16px] ${main ? 'text-[#4b36d6] dark:!text-[#4b36d6]' : 'text-white'}`}
                     style={{ background: main ? '#fff' : FIGMA.purple }}
                  >
                     {badge}
                  </span>
               ) : null}
            </span>
            {subtitle ? (
               <span className={`text-[14px] leading-[18px] ${main ? 'text-white' : 'text-[#6b55f7]/85 dark:text-[#c9bdff]'}`}>
                  {subtitle}
               </span>
            ) : null}
         </span>
      </>
   );
   if (href && !disabled) {
      return (
         <a className={cardClass} href={href} onClick={onClick} style={cardStyle}>
            {body}
         </a>
      );
   }
   return (
      <button className={cardClass} disabled={disabled} onClick={onClick} style={cardStyle} type="button">
         {body}
      </button>
   );
}

// "Step 1 · Connect Facebook" above a card, so a two-part screen reads in order. Green with a tick once done.
export function StepLabel({ n, text, done = false }: { n: number; text: string; done?: boolean }) {
   return (
      <p
         className={`-mb-2 text-[13px] font-bold uppercase tracking-[0.08em] ${done ? 'text-[#2f7a3a] dark:text-[#7ee2a0]' : 'text-[#6b55f7] dark:text-[#b4a6ff]'}`}
      >
         Step {n}
         {done ? ' ✓' : ''} · {text}
      </p>
   );
}

// A step that can't be started yet: greyed out with a lock and what unlocks it. People still tap it
// (PostHog, Nov 2026: 7 people a week, nothing happened), so a tap shakes it "no" and the unlock
// line lights up in purple for a moment.
export function LockedStepCard({ icon, title, hint, onTap }: { icon: ReactNode; title: string; hint: string; onTap?: () => void }) {
   const shake = useReplayClass<HTMLDivElement>();
   const [isHintLit, setIsHintLit] = useState(false);
   const litTimer = useRef<number | null>(null);
   useEffect(
      () => () => {
         if (litTimer.current) window.clearTimeout(litTimer.current);
      },
      []
   );
   return (
      <div
         aria-disabled="true"
         className="flex min-h-[88px] w-full touch-manipulation select-none items-center gap-3 rounded-[18px] border-2 border-dashed border-[#d6d0e3] bg-[#f6f5f9] px-4 py-3 text-left dark:border-[#40354f] dark:bg-[#1b1526]"
         onClick={() => {
            shake.play('connect-shake');
            setIsHintLit(true);
            if (litTimer.current) window.clearTimeout(litTimer.current);
            litTimer.current = window.setTimeout(() => setIsHintLit(false), 1600);
            onTap?.();
         }}
         ref={shake.ref}
      >
         <span className="grid size-11 shrink-0 place-items-center opacity-40">{icon}</span>
         <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[20px] font-bold leading-[24px] text-[#70617F] dark:!text-[#a49cb5]">{title}</span>
            <span
               className={`flex items-center gap-1 text-[14px] leading-[18px] transition-colors duration-200 ${
                  isHintLit ? 'font-bold text-[#6b55f7] dark:text-[#b4a6ff]' : 'text-[#70617F] dark:!text-[#a49cb5]'
               }`}
            >
               <Lock aria-hidden="true" className="size-3.5" strokeWidth={2.5} />
               {hint}
            </span>
         </span>
      </div>
   );
}

// Full-width CTA, Duolingo-style "pressable": a darker bottom edge that squashes down on tap.
// `busy`: the tap was taken and is being handled. The key stays down and purple until the work ends, never the
// grey of `disabled`, which looked dead and got tapped again. `pb-busy` has no style: tests find it by that name.
export function PrimaryButton({
   busy = false,
   children,
   className = '',
   disabled,
   ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
   if (busy) {
      return (
         <button
            type="button"
            {...rest}
            aria-busy="true"
            className={`pb-busy min-h-[54px] w-full translate-y-[4px] cursor-progress rounded-[16px] bg-[#6b55f7] px-5 text-[17px] font-bold tracking-[0.01em] text-white transition duration-100 ease-out ${className}`}
            disabled
         >
            {children}
         </button>
      );
   }
   return (
      <button
         className={`min-h-[54px] w-full rounded-[16px] px-5 text-[17px] font-bold tracking-[0.01em] transition duration-100 ease-out disabled:cursor-not-allowed ${
            disabled
               ? 'bg-[#e8e3ef] text-[#a99fb6] shadow-[0_4px_0_#d6cfe0] dark:bg-[#2a2235] dark:text-[#6f6280] dark:shadow-[0_4px_0_#1c1626]'
               : 'bg-[#6b55f7] text-white shadow-[0_4px_0_#4a35c9] hover:brightness-110 active:translate-y-[4px] active:shadow-none'
         } ${className}`}
         disabled={disabled}
         type="button"
         {...rest}
      >
         {children}
      </button>
   );
}

export function GhostButton({ children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
   return (
      <button
         className={`min-h-[44px] w-full rounded-[16px] text-[15px] font-bold text-[#70617F] transition duration-150 ease-out hover:text-[#594d65] dark:!text-[#a99cbb] dark:hover:!text-[#e8e0f5] ${className}`}
         type="button"
         {...rest}
      >
         {children}
      </button>
   );
}

// One icon + one short line — replaces paragraphs of explanation.
export function PerkRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
   return (
      <li className="flex items-center gap-3 text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">
         <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a1740] dark:text-[#b4a6ff]">
            {icon}
         </span>
         <span className="min-w-0">{children}</span>
      </li>
   );
}

// Which way the screen moved: a new step slides in from the right, going back slides in from the
// left. Pass the current step's position; null on the first render (no animation on arrival).
export function useStepDirection(index: number): 'forward' | 'back' | null {
   const [state, setState] = useState<{ index: number; direction: 'forward' | 'back' | null }>({ index, direction: null });
   if (state.index !== index) {
      const direction = index > state.index ? 'forward' : 'back';
      setState({ index, direction });
      return direction;
   }
   return state.direction;
}

// Classes live in globals.css (connect-step-in-*), reduced-motion aware.
export const stepAnimationClass = (direction: 'forward' | 'back' | null) =>
   direction === 'forward' ? 'connect-step-in-forward' : direction === 'back' ? 'connect-step-in-back' : '';

// "Nice job" moments are shown once per step per borrower (not again after a back-and-forth).
const celebratedKey = (userId: string, step: string) => `md_celebrated:${userId}:${step}`;
export const wasCelebrated = (userId: string, step: string) => {
   try {
      return window.localStorage.getItem(celebratedKey(userId, step)) === '1';
   } catch {
      return false;
   }
};
export const markCelebrated = (userId: string, step: string) => {
   try {
      window.localStorage.setItem(celebratedKey(userId, step), '1');
   } catch {
      // Storage blocked — they may just see it again.
   }
};

// A Duolingo-style stat tile: coloured label band on top, the value underneath.
export type CelebrationStat = { label: string; value: ReactNode; tone: 'green' | 'purple' | 'amber' };

// text = light-mode value color; dark = its dark-mode counterpart (light enough to read on the dark tile).
const STAT_TONES: Record<CelebrationStat['tone'], { band: string; border: string; text: string }> = {
   green: { band: '#22a35a', border: '#22a35a', text: 'text-[#1f7a3d] dark:text-[#7ee2a0]' },
   purple: { band: '#6b55f7', border: '#6b55f7', text: 'text-[#4b36d6] dark:text-[#b4a6ff]' },
   amber: { band: '#f2a516', border: '#f2a516', text: 'text-[#9a5b00] dark:text-[#f4c26b]' }
};

const NO_STATS: CelebrationStat[] = [];

// Confetti pieces bursting out from behind the hippo: [x, y, colour, delay(s)].
const CONFETTI: [number, number, string, number][] = [
   [-120, -70, '#6b55f7', 0],
   [-90, -130, '#f2a516', 0.05],
   [-30, -150, '#22a35a', 0.1],
   [40, -145, '#ff6b9a', 0.02],
   [100, -120, '#6b55f7', 0.08],
   [130, -60, '#f2a516', 0.12],
   [-140, 0, '#ff6b9a', 0.06],
   [140, 10, '#22a35a', 0.04],
   [-100, 60, '#f2a516', 0.1],
   [110, 70, '#6b55f7', 0.14],
   [-50, -110, '#ff6b9a', 0.16],
   [70, -90, '#22a35a', 0.18]
];

// Sprinkles falling from the top of the screen over everything — the "you did it!" moment (call
// booked, step done). Positions are fixed per piece (no randomness in render); plays once.
const SPRINKLE_COLORS = ['#6b55f7', '#f2a516', '#ff6b9a', '#22a35a', '#3fb6ff', '#b18cff'];
const SPRINKLES = Array.from({ length: 46 }, (_, index) => ({
   left: (index * 37) % 100,
   delay: ((index * 13) % 9) / 10,
   duration: 1.9 + ((index * 7) % 10) / 10,
   drift: ((index * 29) % 60) - 30,
   spin: (index % 2 ? 1 : -1) * (300 + ((index * 41) % 360)),
   color: SPRINKLE_COLORS[index % SPRINKLE_COLORS.length],
   long: index % 3 !== 0
}));

export function ConfettiRain() {
   return (
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
         {SPRINKLES.map((piece, index) => (
            <span
               className={`connect-sprinkle absolute top-0 rounded-full ${piece.long ? 'h-3.5 w-1.5' : 'size-2'}`}
               key={index}
               style={
                  {
                     left: `${piece.left}%`,
                     backgroundColor: piece.color,
                     animationDelay: `${piece.delay}s`,
                     animationDuration: `${piece.duration}s`,
                     '--sprinkle-drift': `${piece.drift}px`,
                     '--sprinkle-spin': `${piece.spin}deg`
                  } as CSSProperties
               }
            />
         ))}
      </div>
   );
}

// Between steps, full screen: confetti burst, the cheering hippo with a popping check, a big
// headline, stat tiles (done / next up / steps left), the step trail ticked, and a big Continue
// pinned at the bottom — the borrower moves on when they're ready.
export function StepCelebration({
   image,
   art,
   title,
   subtitle,
   stats = NO_STATS,
   trail,
   continueLabel = 'Continue',
   onDone,
   children,
   footer,
   tone = 'purple'
}: {
   image: string;
   // A moving picture in place of the still image (same spot, same height).
   art?: ReactNode;
   title: ReactNode;
   subtitle?: ReactNode;
   stats?: CelebrationStat[];
   trail?: ReactNode;
   continueLabel?: ReactNode;
   onDone: () => void;
   // Extra content under the headline (e.g. the "what happens next" steps after approval).
   children?: ReactNode;
   // Small print under the button (e.g. a "not there yet?" help link), out of the celebration's way.
   footer?: ReactNode;
   // 'gold': cream background + gold button, for money screens that sit in the cream cash-out flow.
   tone?: 'purple' | 'gold';
}) {
   const gold = tone === 'gold';
   // The cheering hippo moves; any other picture stays the still it is.
   const cheers = !art && image === CONNECT_HIPPOS.approved;
   // A little fanfare if they turned sounds on in the bio.
   useEffect(() => {
      playSuccess();
   }, []);
   // Guards a double tap from running onDone twice (it routes to the next step).
   const finishedRef = useRef(false);
   const finish = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      onDone();
   };

   return (
      <div
         aria-live="polite"
         className={`connect-celebrate-in flex min-h-[600px] flex-1 flex-col bg-gradient-to-b px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6 ${
            gold
               ? 'from-[#fff1c2] via-[#fffaf0] to-[#fffaf0] dark:from-[#2a2110] dark:via-[#16120c] dark:to-[#100d17]'
               : 'from-[#efe6ff] via-[#faf7ff] to-white dark:from-[#241838] dark:via-[#171024] dark:to-[#100d17]'
         }`}
         data-celebration=""
      >
         <ConfettiRain />
         <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
            <span className="relative mt-2 grid place-items-center">
               <span aria-hidden="true" className="absolute size-[220px] rounded-full bg-white/70 blur-2xl dark:bg-[#6b55f7]/20" />
               {CONFETTI.map(([x, y, color, delay], index) => (
                  <span
                     aria-hidden="true"
                     className="connect-confetti absolute left-1/2 top-1/2 h-3 w-2 rounded-[2px]"
                     key={index}
                     style={
                        {
                           backgroundColor: color,
                           animationDelay: `${delay}s`,
                           '--confetti-x': `${x}px`,
                           '--confetti-y': `${y}px`,
                           '--confetti-r': `${(index % 2 ? 1 : -1) * (180 + index * 25)}deg`
                        } as CSSProperties
                     }
                  />
               ))}
               {art ? (
                  <span className="relative flex min-h-[204px] min-w-[200px] items-end justify-center">{art}</span>
               ) : cheers ? (
                  // As high as the still was, so nothing under it moves; the jump uses the empty room above.
                  <span className="relative block h-[180px] w-[200px]">
                     <StepDoneFilm />
                  </span>
               ) : (
                  <img
                     alt=""
                     aria-hidden="true"
                     className="relative h-[180px] w-auto select-none object-contain drop-shadow-[0_12px_18px_rgba(89,77,101,0.22)]"
                     draggable={false}
                     src={image}
                  />
               )}
               <span
                  className={`connect-celebrate-pop absolute grid size-14 place-items-center rounded-full bg-[#22a35a] text-white shadow-[0_8px_18px_rgba(34,163,90,0.4)] ring-[5px] ring-white dark:ring-[#171024] ${
                     // Beside her in the jump film: her foot and the popper in her hand stay free.
                     cheers ? '-bottom-3 -right-9' : '-bottom-2 right-0'
                  }`}
               >
                  <Check aria-hidden="true" className="size-8" strokeWidth={3} />
               </span>
            </span>

            <div className="flex flex-col gap-2">
               <h3 className="text-[30px] font-extrabold leading-[34px] tracking-[-0.02em] text-[#3b2f4a] dark:text-[#f5f0ff]">{title}</h3>
               {subtitle ? (
                  <p className="mx-auto max-w-[310px] text-[16px] font-normal leading-[22px] text-[#7b6b8c] dark:text-[#b9abcc]">
                     {subtitle}
                  </p>
               ) : null}
            </div>

            {stats.length > 0 ? (
               <div
                  className="grid w-full max-w-[380px] gap-2.5"
                  style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}
               >
                  {stats.map((stat, index) => {
                     const tone = STAT_TONES[stat.tone];
                     return (
                        <div
                           className="connect-stat-in overflow-hidden rounded-[16px] border-2 bg-white"
                           key={stat.label}
                           style={{ borderColor: tone.border, animationDelay: `${0.25 + index * 0.08}s` }}
                        >
                           <p
                              className="px-1 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-white"
                              style={{ backgroundColor: tone.band }}
                           >
                              {stat.label}
                           </p>
                           <p
                              className={`flex min-h-[48px] items-center justify-center px-1.5 py-2 text-[15px] font-bold leading-[18px] ${tone.text}`}
                           >
                              {stat.value}
                           </p>
                        </div>
                     );
                  })}
               </div>
            ) : null}

            {children}

            {trail ? <div className="w-full max-w-[380px] pt-1">{trail}</div> : null}
         </div>

         {gold ? (
            <button
               className="mt-6 flex min-h-[56px] w-full items-center justify-center rounded-[18px] px-5 text-[18px] font-extrabold tracking-[-0.01em] text-[#4a2a00] shadow-[0_4px_0_#d99a00,0_10px_22px_rgba(255,190,26,0.35)] transition active:translate-y-[2px] active:shadow-[0_2px_0_#d99a00]"
               onClick={finish}
               style={{ backgroundImage: 'linear-gradient(180deg, #ffe27a 0%, #ffbe1a 100%)' }}
               type="button"
            >
               {continueLabel}
            </button>
         ) : (
            <PrimaryButton className="mt-6 min-h-[56px]" onClick={finish}>
               {continueLabel}
            </PrimaryButton>
         )}
         {footer ? <div className="mt-4 w-full">{footer}</div> : null}
      </div>
   );
}

// Right after the team approves a borrower: the three things left between them and the money, in as
// few words as possible. A borrower approved on 2026-11-15 asked on Messenger "what's the process?"
// and "is there a link to verify my ID?" — this answers both before they have to ask.
const APPROVED_STEPS: { title: string; hint: string; id?: true }[] = [
   { title: 'Ask for your loan', hint: 'Pick an amount · 1 min' },
   { title: 'Verify your ID', hint: 'Have your ID ready · 2 min', id: true },
   { title: 'Get your cash', hint: 'Cash out to GCash, Maya or bank' }
];

// idDone: already verified (approved in the loan flow, after KYC) — the ID step is left out.
export function ApprovedNextSteps({ idDone = false }: { idDone?: boolean }) {
   const steps = idDone ? APPROVED_STEPS.filter((step) => !step.id) : APPROVED_STEPS;
   return (
      <ol className="flex w-full max-w-[380px] flex-col gap-2.5 text-left">
         {steps.map((step, index) => (
            <li
               className="connect-stat-in flex items-center gap-3 rounded-[16px] border-2 border-[#e5ddf0] bg-white px-3.5 py-3 dark:border-[#3a2d4f] dark:bg-[#1c1528]"
               key={step.title}
               style={{ animationDelay: `${0.25 + index * 0.08}s` }}
            >
               <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#6b55f7] text-[16px] font-extrabold text-white">
                  {index + 1}
               </span>
               <span className="flex min-w-0 flex-col">
                  <span className="text-[16px] font-bold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]">{step.title}</span>
                  <span className="text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">{step.hint}</span>
               </span>
            </li>
         ))}
      </ol>
   );
}
