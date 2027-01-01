import { type ReactNode, startTransition, useEffect, useRef, useState } from 'react';

import { Check, ExternalLink, Smartphone } from 'lucide-react';

import GuidePath from '@/components/guide/GuidePath';
import GuideShot from '@/components/guide/GuideShot';
import { swipeTarget } from '@/components/guide/guideSwipe';
import { OPEN_WORD } from '@/components/guide/openWord';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { readStep, writeStep } from '@/lib/stepMemory';
import { Card, GoldButton, SoftButton } from '@/views/indonesia/ui';

// One small card at a time: a picture, one short instruction, and a gold "Done" button. Done steps
// fold into green rows above it (tap one to look again), so people always see how far they got.
// After the last card, `finalStep` shows (e.g. a live "waiting for your money" check).
// Used by Repay (getting USDC into the wallet) and Cash out (sending to an exchange, then pesos).

export type GuideCard = {
   key: string;
   title: ReactNode;
   text?: ReactNode;
   /** A screenshot (public/repay-guides/<app>/, public/cashout-guides/<app>/). */
   img?: string;
   /** Tap path shown as chips, e.g. "Wallet → USDCBASE → Withdraw". */
   path?: string;
   /** Yellow tip, e.g. "Buy $105 USDC". */
   tip?: ReactNode;
   /** Red warning line. */
   danger?: ReactNode;
   /** Show an "Open <app>" button. */
   open?: boolean;
   /** Extra content inside the card (an address to copy, a paste box…). */
   content?: ReactNode;
   /** A checkbox they must tick before Done (used for the Base network). */
   confirm?: string;
   /** False keeps Done disabled (e.g. until a pasted address is valid). */
   canContinue?: boolean;
   doneLabel?: string;
   /** A plain second way under the gold button, e.g. "Not yet". */
   second?: { label: string; onTap: () => void };
   /** Said when Done is tapped before the card is ready (`canContinue` false). */
   waitsFor?: string;
   /** Wraps the whole card while it shows (Repay: the Base games stand in for the address card until done). */
   wrap?: (card: ReactNode) => ReactNode;
};

/** Shorter than this is a slip of the finger, not a visit to the other app. */
const AWAY_FROM_SECONDS = 2;

const wrapCard = (card: GuideCard, node: ReactNode) => (card.wrap ? card.wrap(node) : node);

type Props = {
   appName: string;
   appLogo?: ReactNode;
   cards: GuideCard[];
   onOpenApp?: () => void;
   /** Shown in place of the "Open <app>" button where that button can't work (see appLinksUnreliable). */
   openAppNote?: string | null;
   /** Shown under the "Open <app>" button when the app did not come up. */
   openAppHelp?: ReactNode;
   /** Shown after the last card; omit to stop at the last card's Done (onFinish). */
   finalStep?: ReactNode;
   onFinish?: () => void;
   /** Remember the card they're on (a day), so a reloaded page picks up where they were. */
   memoryKey?: string;
   /** Called each time a card shows (for analytics). `key` is 'final' for finalStep. */
   onStep?: (index: number, key: string) => void;
   /** Called when they come back after the page was hidden on a card: did they do the step in the other app? */
   onAway?: (index: number, key: string, seconds: number) => void;
   /** Change this number to send them back to card 1 (Repay: "No USDC yet" → the steps again). */
   resetSignal?: number;
};

export default function GuideCards({ appName, appLogo, cards, onOpenApp, openAppNote, openAppHelp, finalStep, onFinish, memoryKey, onStep, onAway, resetSignal }: Props) {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const [index, setIndex] = useState(() => {
      const saved = memoryKey ? readStep<number>(memoryKey) : null;
      return typeof saved === 'number' && saved >= 0 && saved <= cards.length ? saved : 0;
   });
   // The furthest card they got to with Done: a forward swipe can go back up to here, never past it.
   const [furthest, setFurthest] = useState(index);
   // How the card on screen arrived ('fwd' / 'back' after a swipe, for the slide-in), and how many times a
   // forward swipe hit an undone card (wiggles Done + a one-line hint).
   const [slide, setSlide] = useState<'fwd' | 'back' | null>(null);
   const [nudges, setNudges] = useState(0);
   const touchStart = useRef<{ x: number; y: number } | null>(null);
   const [confirmed, setConfirmed] = useState(false);
   // More than 2 steps done: fold them into one "✓ N steps done" line (tap to see them).
   const [showDone, setShowDone] = useState(false);
   const topRef = useRef<HTMLDivElement>(null);
   // Back on a later card after the page was loaded again: that card is what they see, not the top of the page.
   useEffect(() => {
      if (index > 0) topRef.current?.scrollIntoView?.({ block: 'start' });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
   }, []);
   /** Done tapped too early: what comes first. It was a grey button that said nothing. */
   const [early, setEarly] = useState(false);
   const allDone = index >= cards.length;
   const card = cards[Math.min(index, cards.length - 1)];
   const total = cards.length + (finalStep ? 1 : 0);
   const notReady = (card.confirm ? !confirmed : false) || card.canContinue === false;
   const lastReset = useRef(resetSignal);
   useEffect(() => {
      if (resetSignal === lastReset.current) return;
      lastReset.current = resetSignal;
      setConfirmed(false);
      setShowDone(false);
      setIndex(0);
      setFurthest(0);
   }, [resetSignal]);

   useEffect(() => {
      setFurthest((f) => Math.max(f, index));
      setNudges(0);
      setEarly(false);
   }, [index]);

   useEffect(() => {
      if (memoryKey) writeStep(memoryKey, index);
      onStep?.(index, index >= cards.length ? 'final' : cards[index].key);
      // Only when the card changes.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [index, memoryKey]);

   const shownKey = !allDone ? card.key : finalStep ? 'final' : null;
   const latest = useRef({ index, shownKey, onAway });
   useEffect(() => {
      latest.current = { index, shownKey, onAway };
   });
   useEffect(() => {
      let left: { index: number; key: string; at: number } | null = null;
      const onVisibility = () => {
         if (document.visibilityState === 'hidden') {
            const now = latest.current;
            left = now.shownKey === null ? null : { index: now.index, key: now.shownKey, at: Date.now() };
            return;
         }
         if (!left) return;
         const { index: at, key, at: since } = left;
         left = null;
         const ms = Date.now() - since;
         if (ms >= AWAY_FROM_SECONDS * 1000) latest.current.onAway?.(at, key, Math.round(ms / 1000));
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => document.removeEventListener('visibilitychange', onVisibility);
   }, []);

   const done = () => {
      if (index + 1 >= cards.length) onFinish?.();
      // The press is drawn first, the next card right after it. index + 1, not "one more": two quick taps on one card are one step.
      startTransition(() => {
         setConfirmed(false);
         setShowDone(false);
         setSlide(null);
         setIndex(index + 1);
      });
      topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
   };

   return (
      <div ref={topRef} className="flex scroll-mt-24 flex-col gap-3">
         {index > 2 && !showDone ? (
            <button
               type="button"
               onClick={() => setShowDone(true)}
               className="flex w-full items-center gap-3 rounded-[14px] bg-[#eafbef] px-3 py-2.5 text-left text-[15px] font-bold text-[#1f7a3d] dark:bg-[#12301e] dark:text-[#8fe3a8]"
            >
               <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#2f9e44] text-white">
                  <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
               </span>
               <span className="min-w-0 flex-1">{index} steps done</span>
               <span className="text-[13px] font-semibold opacity-75">Show</span>
            </button>
         ) : index > 0 ? (
            <ol className="flex flex-col gap-1.5">
               {cards.slice(0, index).map((c, i) => (
                  <li key={c.key}>
                     <button
                        type="button"
                        onClick={() => {
                           setShowDone(false);
                           setIndex(i);
                        }}
                        className="flex w-full items-center gap-3 rounded-[14px] bg-[#eafbef] px-3 py-2.5 text-left text-[15px] font-bold text-[#1f7a3d] dark:bg-[#12301e] dark:text-[#8fe3a8]"
                     >
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#2f9e44] text-white">
                           <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{c.title}</span>
                     </button>
                  </li>
               ))}
            </ol>
         ) : null}

         {allDone
            ? (finalStep ?? null)
            : wrapCard(
                 card,
                 <div
                    key={index}
                    data-guide-card=""
                    className={slide === 'fwd' ? 'connect-step-in-forward' : slide === 'back' ? 'connect-step-in-back' : undefined}
                    onTouchStart={(e) => {
                       const t = e.touches[0];
                       touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
                    }}
                    onTouchEnd={(e) => {
                       const start = touchStart.current;
                       const t = e.changedTouches[0];
                       touchStart.current = null;
                       if (!start || !t) return;
                       const result = swipeTarget({ dx: t.clientX - start.x, dy: t.clientY - start.y, index, furthest });
                       if (result?.kind === 'move') {
                          setConfirmed(false);
                          setShowDone(false);
                          setSlide(result.to > index ? 'fwd' : 'back');
                          setIndex(result.to);
                       } else if (result?.kind === 'nudge') {
                          setNudges((n) => n + 1);
                       }
                    }}
                 >
                 <Card>
                    <div className="flex items-center justify-between gap-2">
                       <span className="inline-flex min-w-0 items-center gap-2 text-[14px] font-bold text-[#7a6a4f] dark:text-[#bfb29a]">
                          {appLogo}
                          {appName} · step {index + 1} of {total}
                       </span>
                       <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-[#efe6cc] dark:bg-[#2a2335]" aria-hidden="true">
                          <span
                             className="block h-full rounded-full bg-[#2f9e44] transition-[width] duration-300"
                             style={{ width: `${Math.round(((index + 1) / total) * 100)}%` }}
                          />
                       </span>
                    </div>

                    <div className="flex items-start gap-3">
                       <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#ffd75a] text-[17px] font-extrabold text-[#4a2a00]">
                          {index + 1}
                       </span>
                       <div className="min-w-0 flex-1">
                          <h3 className="text-[20px] font-extrabold leading-[24px] tracking-[-0.01em]">{card.title}</h3>
                          {card.text ? (
                             <p className="mt-1 text-[16px] leading-[21px] text-[#5c4d36] dark:text-[#d8ccb4]">{card.text}</p>
                          ) : null}
                       </div>
                    </div>

                    {card.img ? (
                       <GuideShot
                          src={card.img}
                          alt=""
                          active
                          className="rounded-[14px] border border-[#f0e6c8] dark:border-[#2e2638]"
                       />
                    ) : null}

                    {card.path ? <GuidePath path={card.path} /> : null}

                    {card.tip ? (
                       // Dotted outline, no yellow fill: the gold Done stays the only yellow on the card (owner 2026-12-05).
                       <p className="rounded-[14px] border-2 border-dotted border-[#b9a67c] px-3 py-2.5 text-center text-[18px] font-extrabold text-[#3b2a12] dark:border-[#6b5c40] dark:text-[#f5efe3]">
                          {card.tip}
                       </p>
                    ) : null}

                    {card.danger ? (
                       <p className="text-center text-[15px] font-extrabold text-[#b91c1c] dark:text-[#fca5a5]">⚠️ {card.danger}</p>
                    ) : null}

                    {card.open && openAppNote ? (
                       <p className="flex items-center justify-center gap-2 text-center text-[16px] font-bold leading-[21px] text-[#5c4d36] dark:text-[#d8ccb4]">
                          <Smartphone className="size-5 shrink-0" aria-hidden="true" />
                          <span>{openAppNote}</span>
                       </p>
                    ) : card.open && onOpenApp ? (
                       <>
                          <SoftButton onClick={onOpenApp}>
                             {`${OPEN_WORD[locale]} ${appName}`} <ExternalLink className="size-4" aria-hidden="true" />
                          </SoftButton>
                          {openAppHelp ?? null}
                       </>
                    ) : null}

                    {card.content ?? null}

                    {card.confirm ? (
                       <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[14px] bg-[#fffaf0] px-3 py-2 text-[16px] font-bold leading-[21px] dark:bg-[#100d17]">
                          <input
                             checked={confirmed}
                             className="size-6 shrink-0 accent-[#ffbe1a]"
                             onChange={(e) => setConfirmed(e.target.checked)}
                             type="checkbox"
                          />
                          {card.confirm}
                       </label>
                    ) : null}

                    <div key={nudges} className={nudges > 0 ? 'guide-done-nudge' : undefined}>
                       <GoldButton
                          className={notReady ? 'opacity-60' : ''}
                          onClick={() => {
                             if (!notReady) return done();
                             setEarly(true);
                             return setNudges((n) => n + 1);
                          }}
                       >
                          <Check aria-hidden="true" className="size-5" strokeWidth={3} />
                          {card.doneLabel ?? 'Done'}
                       </GoldButton>
                    </div>
                    {nudges > 0 ? (
                       <p role="status" className="-mt-1 text-center text-[14px] font-bold text-[#7a6a4f] dark:text-[#bfb29a]">
                          {early && notReady
                             ? card.confirm && !confirmed
                                ? 'Tick the box first'
                                : (card.waitsFor ?? 'Do it first, then tap the yellow button')
                             : 'Do it first, then tap the yellow button'}
                       </p>
                    ) : null}
                    {card.second ? (
                       <button
                          type="button"
                          onClick={card.second.onTap}
                          className="min-h-[44px] w-full text-[16px] font-bold text-[#7a5a14] underline underline-offset-4 dark:text-[#ffd36b]"
                       >
                          {card.second.label}
                       </button>
                    ) : null}
                 </Card>
                 </div>
              )}
      </div>
   );
}
