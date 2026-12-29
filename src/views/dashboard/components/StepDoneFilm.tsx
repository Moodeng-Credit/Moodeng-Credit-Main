import { useEffect, useState } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

// The jump is over long before this. A film that does not load, or hangs, must not keep the rosette away.
const ROSETTE_AT_LATEST_MS = 3000;

/**
 * A sign-up step is done: she crouches, fires two party poppers, jumps like a star and lands. The purple rosette with
 * the tick is a picture of its own and pops in once she is back on the ground. Motion off: both at once, standing still.
 *
 * Wider than the place it sits in, the streamers fly to both sides of the screen: it lies over the box, so nothing moves.
 */
export function StepDoneFilm() {
   const still = useFilmStill();
   const [landed, setLanded] = useState(false);
   useEffect(() => {
      const timer = window.setTimeout(() => setLanded(true), ROSETTE_AT_LATEST_MS);
      return () => window.clearTimeout(timer);
   }, []);
   return (
      <span className="absolute bottom-0 left-1/2 block -translate-x-1/2">
         <MoodengFilm box={{ width: 'min(calc(100vw - 24px), 344px)' }} onEnd={() => setLanded(true)} scene={WAIT_FILMS.stepDone} />
         <img
            alt=""
            className={`absolute left-[69%] top-[3%] w-[15%] select-none ${still ? '' : landed ? 'connect-celebrate-pop' : 'opacity-0'}`}
            draggable={false}
            height={111}
            src="/hippos/film/rosette.webp"
            width={91}
         />
      </span>
   );
}
