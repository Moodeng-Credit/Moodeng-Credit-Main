// The finish card over the race: game_finish's place and Pandesal, shown before the result board. It only
// presents the server's answer: the place lands, the Pandesal earned counts up to the server's number (never
// past it), first place gets a few pieces of confetti, last place a calm sway. With motion off (rm) the card
// is simply there with the final number.

import { type CSSProperties, useEffect, useState } from 'react';

import type { Frame } from '@/games/pixel/grid';
import { mooBraveAt, mooBraveStill, mooCheerAt, mooIdleAt, roll } from '@/views/tansan/aroundArt';
import type { FinishCard } from '@/views/tansan/GameLayer';
import { Pix } from '@/views/tansan/Pix';
import type { TansanT } from '@/views/tansan/strings';

/** The count starts once the place has landed and is over well before the card leaves (2.2 s). */
const COUNT_FROM_MS = 600;
const COUNT_STEP_MS = 140;
const COUNT_MAX_MS = 560;

/** First-place confetti: how far each piece flies (x, peak y, in px), its turn, its colour, its delay, round or not. */
const CONFETTI: readonly [number, number, number, string, number, boolean][] = [
   [-150, -150, -540, '#f2b632', 0, false],
   [-112, -205, 420, '#6b55f7', 40, true],
   [-84, -120, -300, '#ff8fb1', 90, false],
   [-52, -230, 600, '#37c2b0', 20, false],
   [-24, -165, -480, '#f2b632', 120, true],
   [0, -250, 360, '#ff9f43', 0, false],
   [26, -170, -420, '#6b55f7', 70, false],
   [54, -225, 560, '#ff8fb1', 30, true],
   [82, -125, -360, '#37c2b0', 110, false],
   [114, -200, 480, '#f2b632', 50, false],
   [148, -145, -600, '#ff9f43', 10, true],
   [-132, -90, 300, '#37c2b0', 150, false],
   [130, -85, -280, '#6b55f7', 160, false],
   [-40, -95, 240, '#ff9f43', 180, true]
];

/** First: jumping for joy. 2nd and 3rd: pleased. 4th: a small sigh, then a brave smile (only the smile with motion off). */
function mood(place: number, rm: boolean): (seconds: number) => Frame {
   if (place === 1) return (s) => mooCheerAt(s, 'L');
   if (place < 4) return (s) => mooIdleAt(s, 'L');
   return rm ? () => mooBraveStill() : (s) => mooBraveAt(s);
}

/** 1, 2, … up to the Pandesal the server paid. */
function usePayCount(pay: number, rm: boolean): number {
   const [n, setN] = useState(1);
   const counting = !rm && pay > 1;
   useEffect(() => {
      if (!counting) return;
      const t0 = performance.now();
      const span = Math.min(COUNT_MAX_MS, COUNT_STEP_MS * (pay - 1));
      const id = window.setInterval(() => {
         const u = Math.min(1, Math.max(0, (performance.now() - t0 - COUNT_FROM_MS) / span));
         setN(1 + Math.round((pay - 1) * u));
         if (u >= 1) window.clearInterval(id);
      }, 40);
      return () => window.clearInterval(id);
   }, [counting, pay]);
   return counting ? Math.min(n, pay) : pay;
}

export default function FinishCardView({ finish, t, rm }: { finish: FinishCard; t: TansanT; rm: boolean }) {
   const place = finish.place + 1;
   const shown = usePayCount(finish.pay, rm);
   return (
      <div className="gfin" data-fin="" data-place={place} role="status">
         {place === 1 && !rm ? (
            <span className="cfs" aria-hidden="true">
               {CONFETTI.map(([x, y, r, color, d, round]) => (
                  <i key={`${x},${y}`} className={round ? 'o' : undefined} style={{ '--x': `${x}px`, '--y': `${y}px`, '--r': `${r}deg`, '--d': `${d}ms`, background: color } as CSSProperties} />
               ))}
            </span>
         ) : null}
         <div className="card">
            <Pix className="moo" at={mood(place, rm)} clip={`fin${place}`} rm={rm} />
            <b className={`pl p${Math.min(place, 4)}`}>#{place}</b>
            <strong>{t('finPlace', { p: place })}</strong>
            {finish.pay > 0 ? (
               // the count is for the eyes only; a screen reader hears the final line once
               <span className="got" data-k={shown % 2 ? 'a' : 'b'}>
                  <Pix className="roll" at={roll} clip="roll" fps={0.2} />
                  <span aria-hidden="true">{t('got', { n: shown })}</span>
                  <span className="vh">{t('got', { n: finish.pay })}</span>
               </span>
            ) : (
               <span className="sub">{finish.dailyFull ? t('dailyFull') : t('tryH')}</span>
            )}
         </div>
      </div>
   );
}
