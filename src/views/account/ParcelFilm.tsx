import { useEffect, useMemo, useRef, useState } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { MORE_FILMS } from '@/components/waiting/moreFilms';

import { isParcelNew, markParcelOpened } from '@/views/account/parcelFilmState';

/** How much of the picture must be on the screen before the parcel opens. */
const SEEN = 0.6;
/** Not started by then (the card is off the screen, say): what waits for the parcel may go first. */
const START_CAP_MS = 15_000;
/** Started, but the browser never said that the opening ended: it counts as over. */
const OPEN_CAP_MS = 30_000;

/**
 * The loan money is in their wallet: Moodeng opens a parcel, once per loan on this phone, and after that holds the coin.
 * As high as `--parcel` (the wallet card sets it). `waits`: something covers the card, the opening would be missed.
 * `onBusy`: true while the parcel is about to open or is opening, so that nothing else opens over it.
 */
export default function ParcelFilm({
   loanId,
   waits = false,
   preview,
   onBusy
}: {
   loanId: string;
   waits?: boolean;
   preview?: 'new' | 'seen';
   onBusy?: (busy: boolean) => void;
}) {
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
   const [opened, setOpened] = useState(false);
   const [startOverdue, setStartOverdue] = useState(false);
   const willOpen = opens && !still;
   useEffect(() => {
      if (!willOpen) return undefined;
      const timer = window.setTimeout(() => setStartOverdue(true), START_CAP_MS);
      return () => window.clearTimeout(timer);
   }, [willOpen]);
   // The opening takes about 5 s. Should the browser never tell us it ended, nothing waits for the parcel for ever.
   useEffect(() => {
      if (!started || opened) return undefined;
      const timer = window.setTimeout(() => setOpened(true), OPEN_CAP_MS);
      return () => window.clearTimeout(timer);
   }, [started, opened]);
   // Once it has started, only the end of the opening counts, not the cap.
   const busy = willOpen && !opened && (started || !startOverdue);
   const tellBusy = useRef(onBusy);
   useEffect(() => {
      tellBusy.current = onBusy;
   }, [onBusy]);
   useEffect(() => {
      if (!busy) return undefined;
      tellBusy.current?.(true);
      return () => tellBusy.current?.(false);
   }, [busy]);
   const onStart = () => {
      setStarted(true);
      if (!preview) markParcelOpened(loanId);
   };
   return (
      <span className="block" ref={box}>
         <MoodengFilm
            box={{ height: 'var(--parcel)' }}
            onCycle={opens && !started ? onStart : undefined}
            onEnd={() => setOpened(true)}
            play={!opens || started || (inView && !waits)}
            scene={opens ? MORE_FILMS.parcelOpen : MORE_FILMS.parcelRest}
         />
      </span>
   );
}
