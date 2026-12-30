import { useMemo } from 'react';
import type { CSSProperties } from 'react';

import { filmTimeline } from '@/components/waiting/filmTimeline';
import type { FilmScene } from '@/components/waiting/filmTimeline';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { windowSky } from '@/components/waiting/windowSky';

const LIGHT_WIDTH = 22;
const STARS: readonly (readonly [left: number, top: number, size: number])[] = [
   [20, 58, 3],
   [52, 72, 2],
   [78, 50, 3]
];

function Window() {
   // Read once: this screen is opened again and again, it does not have to turn dark while they look at it.
   const sky = useMemo(() => windowSky(new Date().getHours()), []);
   const light: CSSProperties = {
      left: `${sky.light.along * (100 - LIGHT_WIDTH)}%`,
      top: `${sky.light.top}%`,
      width: `${LIGHT_WIDTH}%`,
      background: sky.light.color
   };
   return (
      <span
         className="absolute right-[7%] top-[11%] block h-[70%] w-[30%] overflow-hidden rounded-t-[14px] rounded-b-[4px] border-[3px] border-[#cdbfe6] dark:border-[#4a3d66]"
         data-sky={sky.part}
         style={{ background: `linear-gradient(${sky.from}, ${sky.to})` }}
      >
         <span className="absolute block aspect-square rounded-full" style={light} />
         {sky.part === 'night'
            ? STARS.map(([left, top, size]) => (
                 <span
                    className="moodeng-star absolute block rounded-full bg-[#fff6d6]"
                    key={left}
                    style={{ left: `${left}%`, top: `${top}%`, width: size, height: size, animationDelay: `${-left * 37}ms` }}
                 />
              ))
            : null}
         {sky.part === 'day' ? (
            <span
               className="moodeng-cloud absolute left-0 top-[52%] block w-full"
               style={{ animationDuration: '46s', animationDelay: '-17s' }}
            >
               <img alt="" className="block w-[62%] max-w-none opacity-90" draggable={false} src="/hippos/film/cloud-a.webp" />
            </span>
         ) : null}
         {/* The bars of the window. */}
         <span className="absolute inset-y-0 left-1/2 block w-[2px] -translate-x-1/2 bg-[#cdbfe6] dark:bg-[#4a3d66]" />
         <span className="absolute inset-x-0 top-[44%] block h-[2px] bg-[#cdbfe6] dark:bg-[#4a3d66]" />
      </span>
   );
}

/**
 * The long wait after the interview: Moodeng on a bench with their folder, by a window with the sky of their own clock.
 * `film` null: nothing known yet, so `still` (the picture this screen always had) stands in the same room.
 */
export default function BenchScene({ film, still }: { film: FilmScene | null; still: string }) {
   return (
      <span
         aria-hidden="true"
         className="relative mx-auto block aspect-[2/1] w-[min(100%,300px)] overflow-hidden rounded-[18px] bg-[#f4f1fb] shadow-[inset_0_0_0_1px_rgba(120,90,200,0.12)] dark:bg-[#221a31] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]"
         data-testid="bench-scene"
      >
         <Window />
         {film ? (
            <BenchFilm film={film} key={film.name} />
         ) : (
            <img alt="" className="absolute bottom-[6px] left-[18%] h-[78%] w-auto select-none" draggable={false} src={still} />
         )}
      </span>
   );
}

function BenchFilm({ film }: { film: FilmScene }) {
   const startMs = useMemo(() => Math.floor(Math.random() * filmTimeline(film).totalMs), [film]);
   return <MoodengFilm box={{ height: '92%' }} className="!absolute bottom-[4px] left-[15%]" scene={film} startMs={startMs} />;
}
