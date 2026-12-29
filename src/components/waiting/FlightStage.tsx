import type { ReactNode } from 'react';

/**
 * The sky the cash-out film plays in: a soft panel with clouds in three depths. The clouds are a few
 * small cut-out pictures that the browser slides across by itself (only `transform` moves, so a cheap
 * phone stays smooth). Each has its own speed and start, so the sky never looks like a short loop.
 *
 * `flying` false: the hippo still stands on the ground, only the far clouds drift.
 * `flying` true: the near clouds come in and the plane rocks gently. `calm` rocks it more slowly.
 */

const DIR = '/hippos/film';

type Cloud = { src: string; top: number; width: number; seconds: number; delay: number; opacity: number; near: boolean; front?: boolean };

// far (small, pale, slow) → near (big, quick; the two nearest pass in front of the plane). A minus delay starts a
// cloud mid-way, so the sky is full at once.
const CLOUDS: readonly Cloud[] = [
   { src: `${DIR}/cloud-c.webp`, top: 16, width: 44, seconds: 38, delay: -9, opacity: 0.55, near: false },
   { src: `${DIR}/cloud-a.webp`, top: 58, width: 74, seconds: 31, delay: -22, opacity: 0.6, near: false },
   { src: `${DIR}/cloud-d.webp`, top: 6, width: 96, seconds: 17, delay: -5, opacity: 0.85, near: true },
   { src: `${DIR}/cloud-b.webp`, top: 96, width: 78, seconds: 14, delay: -11, opacity: 0.85, near: true },
   { src: `${DIR}/cloud-a.webp`, top: 200, width: 168, seconds: 8.5, delay: -3, opacity: 1, near: true, front: true },
   { src: `${DIR}/cloud-d.webp`, top: 214, width: 140, seconds: 7, delay: -6.2, opacity: 1, near: true, front: true }
];

const STARS: readonly (readonly [left: number, top: number, size: number, blink: boolean])[] = [
   [9, 14, 3, true],
   [22, 40, 2, false],
   [38, 9, 2, true],
   [55, 28, 3, false],
   [68, 12, 2, true],
   [90, 34, 2, false],
   [81, 60, 3, true]
];

const cloudNode = (cloud: Cloud, flying: boolean) => (
   <span
      className="moodeng-cloud absolute left-0 w-full dark:opacity-30"
      key={`${cloud.src}-${cloud.top}`}
      style={{ top: cloud.top, animationDuration: `${cloud.seconds}s`, animationDelay: `${cloud.delay}s` }}
   >
      <img
         alt=""
         className="block max-w-none transition-opacity duration-700"
         draggable={false}
         loading="lazy"
         src={cloud.src}
         style={{ width: cloud.width, opacity: cloud.near && !flying ? 0 : cloud.opacity }}
      />
   </span>
);

export function FlightStage({
   flying,
   calm = false,
   children
}: {
   flying: boolean;
   calm?: boolean;
   /** The film. Its frame sits at the bottom middle of the sky. */
   children: ReactNode;
}) {
   return (
      <span
         aria-hidden="true"
         className="relative block h-[252px] w-full max-w-[312px] overflow-hidden rounded-[28px] bg-gradient-to-b from-[#d9caff] via-[#ebe1ff] to-[#fff1cc] shadow-[inset_0_0_0_1px_rgba(120,90,200,0.10)] dark:from-[#1a1433] dark:via-[#241a3d] dark:to-[#33260f] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]"
         data-flight={flying ? (calm ? 'calm' : 'flying') : 'ground'}
      >
         {/* Night: a moon and a few stars (plain shapes, no pictures). */}
         <span className="absolute right-[22px] top-[18px] hidden h-[30px] w-[30px] rounded-full bg-[#ffe9a8] shadow-[0_0_18px_rgba(255,225,150,0.55)] dark:block" />
         {STARS.map(([left, top, size, blink]) => (
            <span
               className={`absolute hidden rounded-full bg-[#fff6d6] dark:block ${blink ? 'moodeng-star' : 'opacity-70'}`}
               key={`${left}-${top}`}
               style={{ left: `${left}%`, top, width: size, height: size, animationDelay: `${-left * 37}ms` }}
            />
         ))}
         {CLOUDS.filter((cloud) => !cloud.front).map((cloud) => cloudNode(cloud, flying))}
         {/* On the ground: a soft shadow under the feet. It fades when the plane takes off. */}
         <span
            className={`absolute bottom-[10px] left-[calc(50%-92px)] h-[14px] w-[96px] rounded-[50%] bg-[#594d65]/20 blur-[5px] transition-opacity duration-500 dark:bg-black/40 ${flying ? 'opacity-0' : 'opacity-100'}`}
         />
         <span className="absolute inset-x-0 bottom-[14px] flex justify-center">
            <span className={flying ? (calm ? 'moodeng-plane-bob-calm' : 'moodeng-plane-bob') : ''}>{children}</span>
         </span>
         {CLOUDS.filter((cloud) => cloud.front).map((cloud) => cloudNode(cloud, flying))}
      </span>
   );
}
