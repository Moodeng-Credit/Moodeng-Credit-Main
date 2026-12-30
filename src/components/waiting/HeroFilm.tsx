import type { ReactNode } from 'react';

import { APPLICATION_FILMS, type ApplicationFilmName } from '@/components/waiting/applicationFilms';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { MORE_FILMS } from '@/components/waiting/moreFilms';

const HERO_FILMS = { ...APPLICATION_FILMS, keep: MORE_FILMS.keep } as const;

/**
 * A film in the hippo box beside the speech bubble (ConnectHero `film`), exactly as big as the still picture it replaces,
 * so nothing below it moves. `behind`: something real behind her, like the clock with the time of the call.
 * `startMs`: a loop starts this far in.
 */
export default function HeroFilm({
   film,
   small = false,
   behind,
   startMs
}: {
   film: ApplicationFilmName | 'keep';
   small?: boolean;
   behind?: ReactNode;
   startMs?: number;
}) {
   return (
      <span
         className={`relative block shrink-0 drop-shadow-[0_8px_12px_rgba(89,77,101,0.18)] ${small ? 'h-[84px] w-[72px]' : 'h-[112px] w-[96px]'}`}
      >
         {behind}
         {/* The socket is at the right edge of its picture: a little to the left, clear of the tip of the speech bubble. */}
         <MoodengFilm
            box={{ width: '100%' }}
            className={film === 'plug' ? 'relative -translate-x-2.5' : 'relative'}
            scene={HERO_FILMS[film]}
            startMs={startMs}
         />
      </span>
   );
}
