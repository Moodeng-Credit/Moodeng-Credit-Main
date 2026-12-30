import HeroFilm from '@/components/waiting/HeroFilm';

import { type CallClock, callClock } from '@/lib/callClock';

/** On a round face of 56: the end of a line `length` long at `angle` degrees from the top. */
const end = (angle: number, length: number) => {
   const a = (angle * Math.PI) / 180;
   return { x: 28 + length * Math.sin(a), y: 28 - length * Math.cos(a) };
};
const TICKS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((angle) => ({
   angle,
   from: end(angle, 22.5),
   to: end(angle, angle % 90 ? 21 : 19)
}));
const HANDS = 'stroke-[#6b55f7] dark:stroke-[#9584ff]';

function ClockFace({ clock: { hour, minute, mark, film } }: { clock: CallClock }) {
   const h = end(hour, 11);
   const m = end(minute, 17);
   const gold = mark === null ? null : end(mark, 24);
   return (
      <svg aria-hidden="true" className="absolute -left-1.5 top-0 size-[56px] overflow-visible" data-testid="call-clock" viewBox="0 0 56 56">
         <circle className="fill-[#fffaf0] stroke-[#cbbce6] dark:fill-[#221a31] dark:stroke-[#5b4a7a]" cx="28" cy="28" r="26" strokeWidth="2.5" />
         {TICKS.map(({ angle, from, to }) => (
            <line
               className="stroke-[#b9abcc] dark:stroke-[#6b5c8c]"
               key={angle}
               strokeLinecap="round"
               strokeWidth="1.5"
               x1={from.x}
               x2={to.x}
               y1={from.y}
               y2={to.y}
            />
         ))}
         <line className={HANDS} strokeLinecap="round" strokeWidth="3.5" x1="28" x2={h.x} y1="28" y2={h.y} />
         <line className={HANDS} strokeLinecap="round" strokeWidth="2.2" x1="28" x2={m.x} y1="28" y2={m.y} />
         <circle className="fill-[#6b55f7] dark:fill-[#9584ff]" cx="28" cy="28" r="2.4" />
         {gold && film === 'clockSoon' ? <circle cx={gold.x} cy={gold.y} fill="#ffb703" opacity="0.3" r="7" /> : null}
         {gold ? <circle cx={gold.x} cy={gold.y} data-testid="call-mark" fill="#ffb703" r="4" stroke="#fff" strokeWidth="1.2" /> : null}
      </svg>
   );
}

/** Between booking and the call: a wall clock with the real time and the call marked on it, and Moodeng getting ready. */
export default function CallClockFilm({ startsMs, now }: { startsMs: number; now: number }) {
   const clock = callClock(startsMs, now);
   return <HeroFilm behind={<ClockFace clock={clock} />} film={clock.film} />;
}
