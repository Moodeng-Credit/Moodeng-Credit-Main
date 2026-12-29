import { useEffect, useMemo, useRef, useState } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { MORE_FILMS } from '@/components/waiting/moreFilms';

import { isParcelNew, markParcelOpened } from '@/views/account/parcelFilmState';

/** How much of the picture must be on the screen before the parcel opens. */
const SEEN = 0.6;

/**
 * The loan money is in their wallet: Moodeng opens a parcel, once per loan on this phone, and after that holds the coin.
 * As high as `--parcel` (the wallet card sets it). `waits`: something covers the card, the opening would be missed.
 */
export default function ParcelFilm({ loanId, waits = false, preview }: { loanId: string; waits?: boolean; preview?: 'new' | 'seen' }) {
   const still = useFilmStill();
   // Asked once: after it has opened, the key is there, and it must not turn into the open parcel mid-film.
   const opens = useMemo(() => (preview ? preview === 'new' : isParcelNew(loanId)), [preview, loanId]);
   const box = useRef<HTMLSpanElement>(null);
   const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');
   // Once it has started it plays on, whatever opens over it.
   const [started, setStarted] = useState(false);
   useEffect(() => {
      if (!opens || still || started || !box.current || typeof IntersectionObserver === 'undefined') return undefined;
      // Followed until it starts: they may scroll away while the picture loads or a popup is open.
      const watch = new IntersectionObserver((entries) => setInView(entries[entries.length - 1].intersectionRatio >= SEEN), {
         threshold: SEEN
      });
      watch.observe(box.current);
      return () => watch.disconnect();
   }, [opens, still, started]);
   const onStart = () => {
      setStarted(true);
      if (!preview) markParcelOpened(loanId);
   };
   return (
      <span className="block" ref={box}>
         <MoodengFilm
            box={{ height: 'var(--parcel)' }}
            onCycle={opens && !started ? onStart : undefined}
            play={!opens || started || (inView && !waits)}
            scene={opens ? MORE_FILMS.parcelOpen : MORE_FILMS.parcelRest}
         />
      </span>
   );
}
