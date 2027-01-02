// Small shared pieces for the Base lessons: copy, jeep / sign, the "pick the right one" block, the slide-to-confirm,
// the speaker toggle, reduced motion. Ported from the prototype (base-cards.html).

import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useReplayClass } from '@/components/motion/TapDelight';

import { useLocalization } from '@/i18n';
import { ASSET, type BaseApp, coinLabel, jeep, NET, type Net, randInt, type Rng, shuffle, wrongNets } from '@/views/baseLessons/networks';
import { buzz, isSoundOn, setSoundOn, subscribeSound } from '@/views/baseLessons/sound';
import { baseCopy, type BaseCopy, baseLangOf } from '@/views/baseLessons/strings';

export function useBaseCopy(): BaseCopy {
   const { locale } = useLocalization();
   return baseCopy(baseLangOf(locale));
}

export function useReducedMotion(): boolean {
   const [rm] = useState(() => {
      try {
         return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      } catch {
         return false;
      }
   });
   return rm;
}

/** Our own static SVG markup (no user data inside). */
export function Jeep({ net }: { net: Net }) {
   return <span className="bl-jeepwrap" dangerouslySetInnerHTML={{ __html: jeep(net) }} />;
}
export function Sign({ net }: { net: Net }) {
   return (
      <span className="bl-sign" style={{ background: NET[net].c }}>
         {net.toUpperCase()}
      </span>
   );
}

export type PickItem = { id: string; ok: boolean; node: ReactNode };

// The right answer never sits in the same place twice in a row (per picker key, per page load).
const LASTPOS: Record<string, number> = {};
export function arrange(items: PickItem[], key: string, rng: Rng = Math.random): PickItem[] {
   const ord = shuffle(items.slice(), rng);
   const oi = ord.findIndex((x) => x.ok);
   if (oi === LASTPOS[key] && ord.length > 1) {
      const j = (oi + 1 + randInt(rng, ord.length - 1)) % ord.length;
      [ord[oi], ord[j]] = [ord[j], ord[oi]];
   }
   LASTPOS[key] = ord.findIndex((x) => x.ok);
   return ord;
}

/** One "pick the right one" block. `round` changes = new order. */
export function Picker({
   items,
   pickKey,
   round = 0,
   cols = 3,
   cls = '',
   pointAfterWrong = false,
   onRight,
   onWrong
}: {
   items: PickItem[];
   pickKey: string;
   round?: number;
   cols?: 1 | 2 | 3;
   cls?: string;
   /** After a wrong tap an arrow points at the right one and the others step back. They still tap it themselves. */
   pointAfterWrong?: boolean;
   onRight: (it: PickItem) => void;
   onWrong: (it: PickItem) => void;
}) {
   // eslint-disable-next-line react-hooks/exhaustive-deps
   const order = useMemoOnce(() => arrange(items, pickKey), [round]);
   const [yes, setYes] = useState<string | null>(null);
   const [no, setNo] = useState<{ id: string; n: number } | null>(null);
   useEffect(() => {
      setYes(null);
      setNo(null);
   }, [round]);
   const pointing = pointAfterWrong && Boolean(no) && !yes;
   // The arrow hangs under its button: with no answers below it, the row keeps room for it.
   const rightIsLast = order.findIndex((it) => it.ok) >= order.length - cols;
   return (
      <div className={`bl-opts c${cols} ${pointing ? `pointing ${rightIsLast ? 'room' : ''}` : ''}`} data-testid="bl-picker">
         {order.map((it) => (
            <button
               key={`${round}-${it.id}`}
               type="button"
               data-id={it.id}
               className={`bl-opt ${cls} ${yes === it.id ? 'yes' : ''} ${no?.id === it.id ? `no no${no.n % 2}` : ''} ${pointing && it.ok ? 'this' : ''}`}
               onClick={() => {
                  if (yes) return;
                  if (it.ok) {
                     setYes(it.id);
                     onRight(it);
                  } else {
                     setNo((p) => ({ id: it.id, n: (p?.n ?? 0) + 1 }));
                     buzz(60);
                     onWrong(it);
                  }
               }}
            >
               {it.node}
               {/* Inside the button, so a tap on the arrow is a tap on the right answer. */}
               {pointing && it.ok ? <img key={no?.n} className="bl-arrow" src={ASSET('arrow-up.webp')} alt="" data-testid="bl-arrow" /> : null}
            </button>
         ))}
      </div>
   );
}

function useMemoOnce<T>(make: () => T, deps: unknown[]): T {
   const ref = useRef<{ deps: unknown[]; v: T } | null>(null);
   if (!ref.current || ref.current.deps.some((d, i) => d !== deps[i])) ref.current = { deps, v: make() };
   return ref.current.v;
}

export const netItems = (ns: Net[]): PickItem[] => ns.map((n) => ({ id: n, ok: n === 'Base', node: <Jeep net={n} /> }));
export const signItems = (ns: Net[]): PickItem[] => ns.map((n) => ({ id: n, ok: n === 'Base', node: <Sign net={n} /> }));

/** The names as rows of the list in their app (the games' tap version). */
export const coinItems = (app: BaseApp | null, round: number): PickItem[] =>
   (['Base', ...wrongNets(app)] as Net[]).map((n) => {
      const l = coinLabel(app, n, round);
      return {
         id: n,
         ok: n === 'Base',
         node: (
            <>
               <i>$</i>
               <span>
                  <b>{l.name}</b>
                  {l.sub ? <small>{l.sub}</small> : null}
               </span>
            </>
         )
      };
   });

/** Why a wrong name is wrong: "Not plain USDC. That is Ethereum. Money sent there is lost." */
export function wrongCoinText(copy: BaseCopy, app: BaseApp | null, net: Net): string {
   const { name } = coinLabel(app, net);
   return copy.notCoinLost(name === 'USDC' ? copy.plainUsdc : name, net);
}

/** Under a game: the easier way while playing, the purple button once it is won. Never a grey button: people read it as
 * "blocked" (2026-12-23). The row keeps its height, so nothing jumps. */
/**
 * A tap on a game that moves nothing in it (they are played by dragging): the line that says what to do moves, and the
 * easier way lights up, both brought onto the screen. It never answers for them. `strays` goes to GameFooter's nudge.
 */
export function useTapAnswer() {
   const { ref, play } = useReplayClass<HTMLParagraphElement>();
   const [strays, setStrays] = useState(0);
   const answerTap = useCallback(() => {
      play('tap-point');
      setStrays((n) => n + 1);
      window.requestAnimationFrame(() =>
         ref.current?.closest('.bl')?.querySelector('.bl-sec.wide, .bl-sl, .bl-main')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
      );
   }, [play, ref]);
   return { sayRef: ref, strays, answerTap };
}

export function GameFooter({
   copy,
   done,
   onTap,
   nudge
}: {
   copy: BaseCopy;
   done: { label: string; onClick: () => void } | null;
   onTap: (() => void) | null;
   /** Taps so far that did nothing in the game: each one lights the button up again. 0 = quiet. */
   nudge?: number;
}) {
   if (done)
      return (
         <button type="button" className="bl-main" onClick={done.onClick}>
            {done.label}
         </button>
      );
   return onTap ? (
      <button key={nudge ?? 0} type="button" className={`bl-sec wide ${nudge ? 'nudge' : ''}`} onClick={onTap}>
         {copy.tapEasier}
      </button>
   ) : null;
}

/** The big button on a card that has to stay up a moment: it fills while they read, then turns into the next step.
 * It used to be flat grey, which looked blocked. The hold itself is the caller's. */
export function HoldButton({ copy, held, ms, label, onClick, fill = '' }: { copy: BaseCopy; held: boolean; ms: number; label: string; onClick: () => void; fill?: string }) {
   return (
      <button
         key={fill}
         type="button"
         className={`bl-main ${held ? 'ready' : 'hold'}`}
         style={{ '--hold': `${ms}ms` } as CSSProperties}
         aria-disabled={!held}
         onClick={() => (held ? onClick() : undefined)}
      >
         <span>{held ? label : copy.readFirst}</span>
      </button>
   );
}

/** Slide to confirm. Sideways drags are ours; up-down drags stay with the page (touch-action: pan-y). Tap twice also works. */
export function Slider({ onDone, copy }: { onDone: (how: 'slide' | 'tap_twice') => void; copy: BaseCopy }) {
   const el = useRef<HTMLDivElement>(null);
   const h = useRef<HTMLButtonElement>(null);
   const [x, setX] = useState(0);
   const [armed, setArmed] = useState(false);
   const [done, setDone] = useState(false);
   const [dragging, setDragging] = useState(false);
   const st = useRef({ on: false, moved: false, sx: 0, skip: false, x: 0 });
   const max = () => (el.current && h.current ? el.current.clientWidth - h.current.offsetWidth - 12 : 200);
   const set = (v: number) => {
      st.current.x = Math.max(0, Math.min(max(), v));
      setX(st.current.x);
   };
   const finish = (how: 'slide' | 'tap_twice') => {
      if (done) return;
      setDone(true);
      setArmed(false);
      set(max());
      onDone(how);
   };
   useEffect(() => {
      const mv = (e: PointerEvent) => {
         const s = st.current;
         if (!s.on) return;
         const dx = e.clientX - s.sx;
         if (!s.moved && Math.abs(dx) > 6) s.moved = true;
         if (s.moved) set(dx);
      };
      const up = (e: PointerEvent) => {
         const s = st.current;
         if (!s.on) return;
         s.on = false;
         setDragging(false);
         if (s.moved) {
            s.skip = true;
            setTimeout(() => {
               s.skip = false;
            }, 0);
            if (e.type !== 'pointercancel' && s.x >= max() * 0.85) finish('slide');
            else {
               s.moved = false;
               set(0);
            }
         }
      };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      return () => {
         window.removeEventListener('pointermove', mv);
         window.removeEventListener('pointerup', up);
         window.removeEventListener('pointercancel', up);
      };
   });
   const near = x >= max() * 0.85;
   return (
      <div ref={el} className={`bl-sl ${near ? 'near' : ''} ${armed ? 'armed' : ''} ${done ? 'done' : ''}`}>
         <button
            ref={h}
            type="button"
            className={`h ${dragging ? 'drag' : ''}`}
            aria-label={copy.slideToConfirm}
            style={{ transform: `translateX(${x}px)` }}
            onDragStart={(e) => e.preventDefault()}
            onPointerDown={(e) => {
               if (done) return;
               st.current.on = true;
               st.current.moved = false;
               st.current.sx = e.clientX;
               setDragging(true);
            }}
            onClick={() => {
               if (done || st.current.skip) return;
               if (!armed) {
                  setArmed(true);
                  buzz(15);
               } else finish('tap_twice');
            }}
         >
            BASE
         </button>
         <span className="slt">{done ? '✓' : armed ? copy.tapAgainToConfirm : copy.slideToConfirm}</span>
         <div className="slot">{done ? '' : '→'}</div>
      </div>
   );
}

export function SoundToggle({ copy }: { copy: BaseCopy }) {
   const on = useSyncExternalStore(subscribeSound, isSoundOn, isSoundOn);
   return (
      <button
         type="button"
         className={`bl-snd ${on ? '' : 'off'}`}
         aria-pressed={on}
         aria-label={on ? copy.soundOn : copy.soundOff}
         onClick={() => setSoundOn(!on)}
      >
         <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
         >
            <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor" />
            {on ? <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
         </svg>
      </button>
   );
}

/** The card frame every lesson / game sits in: small purple header, speaker button, body, footer. */
export function BaseCard({
   kick,
   copy,
   className = '',
   children,
   footer
}: {
   kick: string;
   copy: BaseCopy;
   className?: string;
   children: ReactNode;
   footer?: ReactNode;
}) {
   return (
      <div className={`bl-ph ${className}`}>
         <div className="bl-head">
            <div className="bl-kick">{kick}</div>
            <SoundToggle copy={copy} />
         </div>
         {children}
         {footer ? <div className="bl-ft">{footer}</div> : null}
      </div>
   );
}

/** The "BASE!" / "1 / 2" pop-up word. */
export function Yay({ word, n }: { word: string; n: number }) {
   return word ? (
      <span key={n} className="bl-yay go">
         {word}
      </span>
   ) : null;
}

/** Load an image once for canvas drawing; redraw when it arrives. */
const IMGS = new Map<string, HTMLImageElement>();
export function canvasImg(src: string, onLoad?: () => void): HTMLImageElement | null {
   if (typeof Image === 'undefined') return null;
   let i = IMGS.get(src);
   if (!i) {
      i = new Image();
      i.decoding = 'async';
      i.src = src;
      IMGS.set(src, i);
   }
   if (onLoad && !(i.complete && i.naturalWidth)) i.addEventListener('load', onLoad, { once: true });
   return i;
}
export const imgReady = (i: HTMLImageElement | null): i is HTMLImageElement => Boolean(i && i.complete && i.naturalWidth);
