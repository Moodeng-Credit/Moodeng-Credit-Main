import { useEffect, useMemo, useRef, useState } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

import { isRequestUnveilNew, markRequestUnveiled, useRequestFilmCovered } from '@/views/dashboard/components/requestFilmState';

// She and the board side by side: wider than high. A little smaller on a narrow phone, the words come first.
const BOX = { width: 'clamp(88px, 27vw, 104px)' };

/**
 * The picture at the right of the "Your request" card. Its box has its size from the first paint.
 * One player for the cloth, the cloth coming off and the open board: they share one sheet, so she never disappears between them.
 */
export default function RequestFilm({ film, requestId }: { film: 'cover' | 'open'; requestId?: string }) {
   const open = film === 'open';
   const first = useMemo(() => open && isRequestUnveilNew(requestId), [open, requestId]);
   const still = useFilmStill();
   const covered = useRequestFilmCovered();
   const box = useRef<HTMLSpanElement>(null);
   const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');
   const waits = first && !still && (covered || !inView);
   useEffect(() => {
      if (!first || inView || !box.current) return undefined;
      const watch = new IntersectionObserver(([entry]) => entry.isIntersecting && setInView(true), { threshold: 0.9 });
      watch.observe(box.current);
      return () => watch.disconnect();
   }, [first, inView]);
   return (
      <span className="block" ref={box}>
         <MoodengFilm
            box={BOX}
            onCycle={first && !waits ? () => markRequestUnveiled(requestId) : undefined}
            scene={!open || waits ? WAIT_FILMS.boardCover : first ? WAIT_FILMS.boardUnveil : WAIT_FILMS.boardOpen}
         />
      </span>
   );
}
