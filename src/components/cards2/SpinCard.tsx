import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import {
   Cards2Card,
   MoodengPose,
   PaintedHeader,
   prefersReducedMotion,
   PurpleButton,
   QuietButton,
   Ticket,
   WoodenSign
} from '@/components/cards2/primitives';
import SpinWheelSvg, { type WheelValue } from '@/components/cards2/SpinWheelSvg';
import GrowingLimitDial from '@/components/limitDial/GrowingLimitDial';

import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { afterSpinSave, getSpinResultView, pickLandingSlices } from '@/views/dashboard-v2/limitSpinDisplay';
// Pandesal hub hook (spec 6q): a missed spin hands off to "While you wait" when the hub is on.
import { LostSpinHandoff } from '@/views/pandesal/entry';
// Tansan hook (spec 6r): the cap hand-off under a spin's result.
import CapHandoff from '@/views/tansan/CapHandoffLazy';

// B1–B3 spin (cards v2): a drop-in for LimitSpinWheel with the SAME props and the same rules. The server
// already drew the result; the wheel only lands on it (pickLandingSlices, with its relabel). The slices are
// exactly the values the screen passes (the borrower's own tierWheelSlices list, or the first spin ladder's
// list). A big wheel spun by a finger flick or the centre button; the win on a fair ticket, the limit on the
// wooden sign (pushed to the new number only when the raise does not wait for the Claim tap); a miss reads
// "Try again next time". No sound, no vibration. Reduced motion: no turning, the
// end state at once.
// raise_amount_hidden: no dollars on the slices until it lands (a star instead); the slice it lands on, the ticket, the
// sign and the line under the art (GrowingLimitDial) show the amount. Never how high the limit can go.

export type SpinCardProps = {
   sliceValues?: ReadonlyArray<WheelValue> | null;
   /** The first spin ladder's own slices: used when `sliceValues` is not a full list. */
   fallbackSlices: ReadonlyArray<WheelValue>;
   teaser?: boolean;
   lost?: { title: string; body: string } | null;
   claimWaits?: boolean;
   sharkOffer?: boolean;
   amount: number;
   toLimit: number;
   bonus?: number;
   ceiling?: number | null;
   ceilingKnown?: boolean;
   onDone?: () => void | boolean | Promise<void | boolean>;
   onGiveUp?: () => void;
   copy: Cards2Copy;
   /** Test / preview seam: where the wheel stops among equal choices, and whether a teaser turn happens. */
   random?: () => number;
};

const AGAIN_CHANCE = 0.35;
const TURNS = 3;
const SPIN_MS = 1400;
const BIG_WIN = 5;
const BACKGROUNDS = ['bg-spin-a', 'bg-spin-b', 'bg-spin-c'] as const;
const CONFETTI = ['#6b55f7', '#ffd34d', '#34a853', '#ff8fb8', '#4492f1'];

type Phase = 'ready' | 'spinning' | 'again' | 'done';

export default function SpinCard({
   sliceValues = null,
   fallbackSlices,
   teaser = true,
   lost = null,
   claimWaits = false,
   sharkOffer = true,
   amount,
   toLimit,
   bonus = 0,
   ceiling = null,
   ceilingKnown = true,
   onDone,
   onGiveUp,
   copy,
   random = Math.random
}: SpinCardProps) {
   const values = useMemo<readonly WheelValue[]>(
      () => (sliceValues && sliceValues.length >= 4 ? sliceValues : fallbackSlices),
      [sliceValues, fallbackSlices]
   );
   const u = 360 / Math.max(values.length, 1);
   const bonusOnly = amount <= 0 && bonus > 0;
   const isLost = Boolean(lost);
   const noWheel = isLost && !(sliceValues && sliceValues.length >= 4);
   // Nothing to spin: a miss without their slice list, or a raise that is all Shark bonus (the wheel added $0).
   const hideWheel = noWheel || bonusOnly;
   const [phase, setPhase] = useState<Phase>(bonusOnly || noWheel ? 'done' : 'ready');
   const [retried, setRetried] = useState(false);
   const [angle, setAngle] = useState(0);
   const [relabel, setRelabel] = useState<{ index: number; value: number } | null>(null);
   const [landedOn, setLandedOn] = useState<number | null>(null);
   const hideAmount = useRaiseAmountHidden();
   const [on, setOn] = useState(false);
   const still = useMemo(() => prefersReducedMotion(), []);
   const [busy, setBusy] = useState(false);
   const [saveFailed, setSaveFailed] = useState(false);
   const failures = useRef(0);
   const inFlight = useRef(false);
   const raf = useRef(0);
   const safety = useRef(0);
   const angleRef = useRef(0);
   const wheelRef = useRef<HTMLDivElement | null>(null);
   const drag = useRef<{ id: number; last: number; total: number; dir: number } | null>(null);
   const fromLimit = Math.max(0, toLimit - amount - bonus);
   const done = phase === 'done';
   const won = done && !isLost;
   const big = won && amount >= BIG_WIN;
   const { offerPlay } = getSpinResultView({ fromLimit, toLimit, ceiling, ceilingKnown, sharkOffer });
   const canOfferPlay = offerPlay && !isLost;
   // The limit moved only when nothing waits for the Claim tap (and never on a miss).
   const limitMoved = won && !claimWaits;
   const bg = BACKGROUNDS[Math.abs(Math.round(toLimit)) % BACKGROUNDS.length];

   useEffect(
      () => () => {
         window.cancelAnimationFrame(raf.current);
         window.clearTimeout(safety.current);
      },
      []
   );
   // The result plays once: the sign pushes and the line moves a beat after it lands.
   useEffect(() => {
      if (!done) return;
      if (prefersReducedMotion()) {
         setOn(true);
         return;
      }
      const timer = window.setTimeout(() => setOn(true), 500);
      return () => window.clearTimeout(timer);
   }, [done]);

   const put = (deg: number) => {
      angleRef.current = deg;
      setAngle(deg);
   };

   const spin = (dir: 1 | -1) => {
      if (phase !== 'ready' && phase !== 'again') return;
      const extraTurn = teaser && !isLost && phase === 'ready' && !retried && random() < AGAIN_CHANCE;
      const landing = extraTurn
         ? { indexes: values.flatMap((value, index) => (value === 'again' ? [index] : [])), relabel: null }
         : pickLandingSlices(values, isLost ? 0 : amount);
      const index = landing.indexes[Math.floor(random() * landing.indexes.length)] ?? 0;
      if (landing.relabel !== null) setRelabel({ index, value: landing.relabel });
      // Land inside the slice, not dead centre.
      const centre = index * u + (random() - 0.5) * u * 0.5;
      const from = angleRef.current;
      const target = -centre;
      const delta = ((((target - from) * dir) % 360) + 360) % 360;
      const to = from + dir * (360 * TURNS + delta);
      let landedOnce = false;
      const land = () => {
         if (landedOnce) return;
         landedOnce = true;
         window.cancelAnimationFrame(raf.current);
         window.clearTimeout(safety.current);
         put(to);
         if (extraTurn) {
            setRetried(true);
            setPhase('again');
            return;
         }
         setLandedOn(index);
         setPhase('done');
      };
      setPhase('spinning');
      if (prefersReducedMotion()) {
         land();
         return;
      }
      const t0 = performance.now();
      const step = (now: number) => {
         const p = Math.min(1, (now - t0) / SPIN_MS);
         put(from + (to - from) * (1 - (1 - p) ** 3.2));
         if (landedOnce) return;
         if (p < 1) raf.current = window.requestAnimationFrame(step);
         else land();
      };
      raf.current = window.requestAnimationFrame(step);
      // Frames can stall (a busy or hidden page): it still lands, on time.
      safety.current = window.setTimeout(land, SPIN_MS + 250);
   };

   // A finger flick: the wheel follows the finger, and a flick of 15° or more starts the spin that way.
   const angleAt = (event: ReactPointerEvent<HTMLElement>) => {
      const rect = (wheelRef.current ?? event.currentTarget).getBoundingClientRect();
      return (Math.atan2(event.clientY - (rect.top + rect.height / 2), event.clientX - (rect.left + rect.width / 2)) * 180) / Math.PI;
   };
   const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
      if (drag.current || (phase !== 'ready' && phase !== 'again') || (event.pointerType === 'mouse' && event.button !== 0)) return;
      if ((event.target as HTMLElement).closest('button')) return;
      event.preventDefault();
      drag.current = { id: event.pointerId, last: angleAt(event), total: 0, dir: 0 };
      try {
         event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
         // Not capturable (synthetic event): moves still arrive on this element.
      }
   };
   const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d || d.id !== event.pointerId) return;
      const a = angleAt(event);
      let x = a - d.last;
      if (x > 180) x -= 360;
      if (x < -180) x += 360;
      d.last = a;
      d.total += x;
      if (Math.abs(x) > 0.3) d.dir = x > 0 ? 1 : -1;
      put(angleRef.current + x);
   };
   const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d || d.id !== event.pointerId) return;
      drag.current = null;
      const total = d.total;
      const dir: 1 | -1 = Math.abs(total) >= 40 ? (total > 0 ? 1 : -1) : d.dir < 0 ? -1 : 1;
      if (event.type === 'pointerup' && Math.abs(total) >= 15) spin(dir);
   };

   const finish = async (thenPlay: boolean): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      let saved = true;
      try {
         saved = (await onDone?.()) !== false;
      } catch {
         saved = false;
      }
      const outcome = afterSpinSave(saved, failures.current);
      failures.current = outcome.failures;
      setSaveFailed(outcome.showError);
      inFlight.current = false;
      setBusy(false);
      if (outcome.hide) onGiveUp?.();
      if (outcome.proceed && thenPlay) window.location.href = '/game';
      return outcome.proceed;
   };

   const title = done ? (lost ? lost.title : copy.niceSpin) : phase === 'again' ? copy.oneMore : copy.spinReady;
   const winText = `+$${amount > 0 ? amount : bonus}`;
   const state = done ? 'after' : phase === 'again' ? 'again' : phase === 'spinning' ? 'spinning' : 'before';

   return (
      <div className="w-full" data-testid="limit-spin">
         <Cards2Card
            theme="spin"
            on={on}
            className={`spin${big ? ' big' : ''}${hideWheel ? ' nowheel' : ''}`}
            data-bg={String(BACKGROUNDS.indexOf(bg))}
            data-state={state}
            data-result={done ? (isLost ? 'lost' : 'won') : undefined}
            aria-label="Limit spin"
         >
            <PaintedHeader bg={bg} title={<span data-testid={done && lost ? 'limit-spin-lost' : undefined}>{title}</span>}>
               {hideWheel ? null : (
                  <div className="wz">
                     <div className="wheelwrap">
                        <div className="ptr" aria-hidden="true" />
                        <div
                           ref={wheelRef}
                           className="wheel"
                           style={{ transform: `rotate(${angle}deg)` }}
                           onPointerDown={onPointerDown}
                           onPointerMove={onPointerMove}
                           onPointerUp={onPointerUp}
                           onPointerCancel={onPointerUp}
                           data-testid="cards2-wheel"
                           data-angle={angle.toFixed(1)}
                        >
                           <SpinWheelSvg
                              values={values}
                              againWord={copy.again}
                              relabel={relabel}
                              hideAmounts={hideAmount}
                              landed={landedOn}
                           />
                        </div>
                        <button
                           type="button"
                           className="hub"
                           disabled={phase !== 'ready' && phase !== 'again'}
                           onClick={() => spin(1)}
                           data-testid="cards2-spin-hub"
                        >
                           {copy.spin}
                        </button>
                     </div>
                  </div>
               )}
               <MoodengPose pose="h-ready" alt={done ? '' : copy.readyAlt} className="hip hr" />
               {won ? (
                  <MoodengPose
                     pose={big ? 'h-star' : 'h-dance'}
                     alt={big ? copy.jumpAlt : copy.danceAlt}
                     className={big ? 'hip hs' : 'hip hd'}
                  />
               ) : null}
               {won ? (
                  <Ticket text={winText}>{bonus > 0 ? <span className="sharktag">{copy.sharkBonus(bonus)}</span> : null}</Ticket>
               ) : null}
               <WoodenSign
                  label={copy.yourLimit}
                  from={limitMoved ? fromLimit : null}
                  to={limitMoved ? toLimit : fromLimit}
                  style={{ width: 128, right: 6, bottom: 4 }}
               />
               {big ? (
                  <div className="confetti" aria-hidden="true">
                     {Array.from({ length: 18 }, (_, index) => (
                        <i
                           key={index}
                           style={
                              {
                                 ['--x' as string]: `${(index * 53) % 100}%`,
                                 ['--c' as string]: CONFETTI[index % CONFETTI.length],
                                 ['--r' as string]: `${(index * 37) % 180}deg`,
                                 ['--d' as string]: `${(index % 6) * 0.08}s`
                              } as CSSProperties
                           }
                        />
                     ))}
                  </div>
               ) : null}
            </PaintedHeader>
            <div className="body">
               {/* The limit moved: the same line as on the home, back to the old limit and forward to the new one. Not on a
                   miss, nor while the raise waits for Claim (that card shows it). */}
               {limitMoved ? (
                  <GrowingLimitDial
                     label={copy.yourLimit}
                     doneLabel={copy.limitIs}
                     current={fromLimit}
                     from={fromLimit > 0 ? fromLimit : null}
                     to={toLimit}
                     play={on}
                     still={still}
                     // Its paper is cream in dark mode too.
                     lightPaper
                  />
               ) : null}
               {!done ? (
                  <p className="hint" data-testid="cards2-spin-hint">
                     {copy.spinFinger}{' '}
                     <span className="fing" aria-hidden="true">
                        👆
                     </span>
                  </p>
               ) : (
                  <>
                     {lost ? <p className="line sm">{lost.body}</p> : null}
                     {/* Tansan hook (spec 6r), as on the first-look wheel: "…but you got a cap!" when caps are on and one
                         waits (renders nothing otherwise; never blocks this card). */}
                     <CapHandoff where="spin" lost={isLost} />
                     {/* Pandesal hub hook (spec 6q), as on the first-look wheel: after a MISSED spin with the hub
                         switched on, the one button is "While you wait" (saves the spin as seen, then opens the hub).
                         Otherwise this footer is unchanged. */}
                     <LostSpinHandoff
                        active={isLost}
                        render={(wyw) => (
                           <div className="ft">
                              <PurpleButton disabled={busy} onClick={() => void wyw.onGo(() => finish(false))} data-testid="cards2-wyw">
                                 {wyw.label}
                              </PurpleButton>
                           </div>
                        )}
                     >
                        <div className="ft">
                           <PurpleButton disabled={busy} onClick={() => void finish(false)} data-testid="cards2-nice">
                              {copy.nice}
                           </PurpleButton>
                           {canOfferPlay ? (
                              <QuietButton disabled={busy} onClick={() => void finish(true)}>
                                 {copy.playForBonus}
                              </QuietButton>
                           ) : null}
                        </div>
                     </LostSpinHandoff>
                     {saveFailed ? (
                        <p role="alert" className="line sm">
                           {copy.saveFailed}
                        </p>
                     ) : null}
                  </>
               )}
            </div>
         </Cards2Card>
      </div>
   );
}
