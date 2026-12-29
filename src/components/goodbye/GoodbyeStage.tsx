import { useState } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import { FILMS } from '@/components/waiting/films';
import { filmStartOf } from '@/components/waiting/filmTimeline';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';

const DIR = '/hippos/film';

/** The heart leaves the chest when the paw comes to rest there. */
const REST_FRAME = 15;

/**
 * The goodbye picture: Moodeng on a small hill takes the hat off, holds it to the chest, bows once and rests with a paw on
 * the heart. Once, never a loop: this is a "no", so it is a thank-you and not a show.
 */
export function GoodbyeStage({ play, small = false }: { play: boolean; small?: boolean }) {
   const still = useFilmStill();
   const [started, setStarted] = useState(false);
   const [ended, setEnded] = useState(false);
   return (
      <div
         aria-hidden="true"
         className={`relative w-full shrink-0 overflow-hidden rounded-[28px] bg-gradient-to-b from-[#ddd0ff] via-[#f0e8ff] to-[#fff3d6] shadow-[inset_0_0_0_1px_rgba(120,90,200,0.08)] dark:from-[#1a1433] dark:via-[#241a3d] dark:to-[#2b2140] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] ${small ? 'h-[196px]' : 'h-[288px]'}`}
         data-goodbye-stage={ended ? 'rest' : started ? 'playing' : 'ready'}
      >
         <span className="absolute right-[26px] top-[20px] hidden h-[28px] w-[28px] rounded-full bg-[#ffe9a8] shadow-[0_0_18px_rgba(255,225,150,0.5)] dark:block" />
         <img
            alt=""
            className="moodeng-goodbye-drift absolute left-[7%] top-[24px] w-[66px] opacity-80 dark:opacity-20"
            draggable={false}
            src={`${DIR}/cloud-a.webp`}
         />
         <img
            alt=""
            className="moodeng-goodbye-drift absolute right-[9%] top-[62px] w-[48px] opacity-70 dark:opacity-15"
            draggable={false}
            src={`${DIR}/cloud-c.webp`}
            style={{ animationDelay: '-6s' }}
         />
         <img
            alt=""
            className="absolute bottom-0 left-1/2 w-[112%] max-w-none -translate-x-1/2 dark:brightness-[0.62] dark:saturate-[0.8]"
            draggable={false}
            src={`${DIR}/goodbye-hill.webp`}
         />
         <span className={`absolute inset-x-0 flex justify-center ${small ? 'bottom-[16px]' : 'bottom-[22px]'}`}>
            <span className={ended && !still ? 'moodeng-goodbye-breath' : ''}>
               <MoodengFilm
                  onEnd={() => setEnded(true)}
                  onStart={() => setStarted(true)}
                  play={play}
                  scene={FILMS.thanks}
                  size={small ? 158 : 236}
               />
            </span>
            {started && !still ? (
               <img
                  alt=""
                  className={`moodeng-goodbye-heart absolute left-1/2 ${small ? 'bottom-[64px] w-[24px]' : 'bottom-[98px] w-[34px]'}`}
                  draggable={false}
                  src={`${DIR}/goodbye-heart.webp`}
                  style={{ animationDelay: `${filmStartOf(FILMS.thanks, REST_FRAME)}ms` }}
               />
            ) : null}
         </span>
      </div>
   );
}
