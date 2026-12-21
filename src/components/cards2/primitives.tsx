import {
   type ButtonHTMLAttributes,
   type CSSProperties,
   type HTMLAttributes,
   type ReactNode,
   type RefObject,
   useEffect,
   useState
} from 'react';

import '@/components/cards2/cards2.css';
import Button from '@/components/ui/Button';

// Cards v2 building blocks (design rule sheet, cards3): one painted scene per kind of card with nothing
// painted in, Moodeng as a cut-out pose, result numbers on painted objects (wooden sign = your limit, fair
// ticket = a spin win, price tag = an amount, chalkboard = a date), progress as a dotted path with her face
// as the pin and a flag at the top, a paper-tint body, ONE purple main button, gold only in the art.
// Motion shows what happened, once; with reduced motion the end state shows straight away. No sound.

export const CARDS2_ART = '/cards2';
export const art = (name: string) => `${CARDS2_ART}/${name}.webp`;

export type Cards2Theme = 'steps' | 'top' | 'spin' | 'night' | 'badge' | 'earn' | 'loan';

export const prefersReducedMotion = (): boolean =>
   typeof window !== 'undefined' &&
   typeof window.matchMedia === 'function' &&
   window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * True once the card has been seen (55% in view, or half the screen on a short phone), after a short beat;
 * at once with reduced motion or without IntersectionObserver. Plays once: it never turns back to false.
 */
export function usePlayOnce(ref: RefObject<HTMLElement | null>, enabled = true): boolean {
   const [on, setOn] = useState(false);
   useEffect(() => {
      if (!enabled || on) return;
      const el = ref.current;
      if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined' || !el) {
         setOn(true);
         return;
      }
      let timer = 0;
      const io = new IntersectionObserver(
         (entries) => {
            const hit = entries.some(
               (entry) =>
                  entry.isIntersecting && (entry.intersectionRatio >= 0.55 || entry.intersectionRect.height >= window.innerHeight * 0.5)
            );
            if (!hit) return;
            io.disconnect();
            timer = window.setTimeout(() => setOn(true), 420);
         },
         { threshold: [0.2, 0.3, 0.4, 0.5, 0.55, 0.7] }
      );
      io.observe(el);
      return () => {
         io.disconnect();
         window.clearTimeout(timer);
      };
   }, [ref, enabled, on]);
   return on;
}

/** The card: paper body, a theme taken from its painting. `on` = the moment has played (end state). */
export function Cards2Card({
   theme,
   on = false,
   className = '',
   children,
   cardRef,
   ...rest
}: {
   theme: Cards2Theme;
   on?: boolean;
   className?: string;
   children: ReactNode;
   cardRef?: RefObject<HTMLElement | null>;
} & Omit<HTMLAttributes<HTMLElement>, 'children' | 'className'>) {
   return (
      <div className="c2">
         <section
            ref={cardRef as RefObject<HTMLElement>}
            className={`ph t-${theme}${on ? ' on' : ''}${className ? ` ${className}` : ''}`}
            {...rest}
         >
            {children}
         </section>
      </div>
   );
}

/** The painted scene with the speech bubble (title + one short line) and the torn paper edge. */
export function PaintedHeader({
   bg,
   title,
   sub,
   bubbleClass = '',
   bubble,
   style,
   children
}: {
   bg: string;
   /** Replaces the bubble entirely (the at-the-top card swaps its headline). */
   bubble?: ReactNode;
   title?: ReactNode;
   sub?: ReactNode;
   bubbleClass?: string;
   style?: CSSProperties;
   children?: ReactNode;
}) {
   return (
      <div className="scene" style={{ backgroundImage: `url(${art(bg)})`, ...style }}>
         {bubble ?? (
            <div className={`say${bubbleClass ? ` ${bubbleClass}` : ''}`}>
               <b>{title}</b>
               {sub ? <small>{sub}</small> : null}
            </div>
         )}
         {children}
         <svg className="edge" viewBox="0 0 370 22" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 22V12C40 2 70 0 110 7s80 12 120 6 80-14 140-3v12z" />
         </svg>
      </div>
   );
}

export type MoodengPoseName =
   | 'hop-1'
   | 'hop-2'
   | 'hop-3'
   | 'h-ready'
   | 'h-dance'
   | 'h-star'
   | 'h-sleep'
   | 'h-top'
   | 'h-medal'
   | 'h-plane'
   | 'h-hug'
   | 'h-think'
   | 'h-check'
   | 'angel-bow';

/** Moodeng as a cut-out pose (no teeth). `alt` empty = decorative. */
export function MoodengPose({
   pose,
   alt = '',
   className = 'hip',
   style
}: {
   pose: MoodengPoseName;
   alt?: string;
   className?: string;
   style?: CSSProperties;
}) {
   return <img src={art(pose)} alt={alt} aria-hidden={alt ? undefined : true} className={className} style={style} draggable={false} />;
}

/** The wooden sign = "your limit". With `from`, the old number is pushed out by the new one when `pushed`. */
export function WoodenSign({ label, from, to, style }: { label: string; from?: number | null; to: number; style?: CSSProperties }) {
   const moves = from != null && from !== to;
   return (
      <div className="sign" style={style} data-testid="cards2-sign">
         <img src={art('sign')} alt="" draggable={false} />
         <div className="sg-l">{label}</div>
         <div className="sg-n push" data-sign>
            {moves ? <span className="old">${from}</span> : null}
            <span className="new">${to}</span>
         </div>
      </div>
   );
}

/** The fair ticket = a spin win. */
export function Ticket({ text, children }: { text: string; children?: ReactNode }) {
   return (
      <div className="ticket" data-testid="cards2-ticket">
         <img src={art('ticket')} alt="" draggable={false} />
         <b>{text}</b>
         {children}
      </div>
   );
}

/** The price tag = an amount (a discount, a loan). */
export function PriceTag({ big, small, className = 'tag' }: { big: string; small?: string; className?: string }) {
   return (
      <div className={className} data-testid="cards2-tag">
         <img src={art('tag')} alt="" draggable={false} />
         <b>{big}</b>
         {small ? <span>{small}</span> : null}
      </div>
   );
}

/** The chalkboard = a date. */
export function Chalkboard({ small, big }: { small: string; big: string }) {
   return (
      <div className="chalk" data-testid="cards2-chalk">
         <img src={art('chalk')} alt="" draggable={false} />
         <small>{small}</small>
         <b>{big}</b>
      </div>
   );
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);

/**
 * Progress to their OWN top: a dotted path, her face as the pin, a flag with the top number. The pin starts
 * at `from` and walks to `to` once `moved`. Null when the top isn't known (or is not above the start).
 */
export function PathProgress({
   start,
   from,
   to,
   top,
   moved,
   topWord,
   ariaLabel
}: {
   start: number;
   from: number;
   to: number;
   top: number | null | undefined;
   moved: boolean;
   topWord: string;
   ariaLabel: string;
}) {
   if (!top || !Number.isFinite(top) || !(top > start)) return null;
   const p = clamp01(((moved ? to : from) - start) / (top - start));
   const x = `calc(10px + ${p.toFixed(4)} * (100% - 106px))`;
   return (
      <div className="trail" role="img" aria-label={ariaLabel} data-testid="cards2-path" data-p={p.toFixed(3)}>
         <div className="tr-ln" />
         <div className="tr-dn" style={{ width: `calc(${p.toFixed(4)} * (100% - 106px))` }} />
         <div className="tr-st" />
         <div className="tr-pin" style={{ left: x }}>
            <img src={art('pin')} alt="" draggable={false} />
         </div>
         <div className="tr-flag">
            <svg viewBox="0 0 30 40" aria-hidden="true">
               <path d="M5 3v36" stroke="#7a5a2e" strokeWidth="3.2" strokeLinecap="round" />
               <path d="M6.5 4.5c7-3 11 3 20 0v15c-9 3-13-3-20 0z" fill="var(--flag)" />
            </svg>
            <div className="tr-top">
               <small>{topWord}</small>
               <b>${top}</b>
            </div>
         </div>
      </div>
   );
}

/** Banked boosts while at the top: gold segments (reward). Renders nothing for 0. */
export function BoostsBar({
   count,
   of = 5,
   label,
   savedText,
   ariaLabel
}: {
   count: number;
   of?: number;
   label: string;
   savedText: string;
   ariaLabel: string;
}) {
   if (!(count > 0)) return null;
   const filled = Math.min(Math.floor(count), of);
   return (
      <div className="boosts" role="img" aria-label={ariaLabel} data-testid="cards2-boosts">
         <div className="bh">
            <b>{label}</b>
            <span>{savedText}</span>
         </div>
         <div className="bseg">
            {Array.from({ length: of }, (_, index) => (
               <i key={index} className={index < filled ? 'on' : undefined} style={{ ['--k' as string]: index } as CSSProperties} />
            ))}
         </div>
      </div>
   );
}

/** THE one purple main button: the app's Button, dressed as the cards' purple. */
export function PurpleButton({ children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
   return (
      <Button type="button" variant="primary" fullWidth className={`go ${className}`} {...rest}>
         {children}
      </Button>
   );
}

/** A quiet text link-button under the main one ("Later", "Done"). */
export function QuietButton({ children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
   return (
      <button type="button" className="lnk" {...rest}>
         {children}
      </button>
   );
}
