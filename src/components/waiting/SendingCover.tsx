import { useEffect, useState } from 'react';

import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

/** A send that takes this long gets a line that says so: nothing is stuck. */
const SLOW_MS = 9000;

/**
 * Laid over a card while its send runs: nothing under it can be tapped, and it says what is happening. Moodeng puts the
 * letter in an envelope and sends it off; never a tick, we do not know yet.
 */
export default function SendingCover({ doing }: { doing: string }) {
   const [slow, setSlow] = useState(false);
   useEffect(() => {
      const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
      return () => window.clearTimeout(timer);
   }, []);
   return (
      <div
         className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[#fdfcfd] px-6 text-center dark:bg-[#1b1525]"
         data-testid="sending-cover"
         role="status"
      >
         <MoodengFilm scene={WAIT_FILMS.send} size={200} />
         <p className="text-[22px] font-bold leading-[27px] text-[#3b2f4a] dark:text-[#f5f0ff]">{doing}</p>
         <p className="max-w-[280px] text-[16px] leading-[22px] text-[#70617f] dark:text-[#b9abcc]">
            {slow ? 'Still working. Your line may be slow. Please stay here.' : 'Hold on. No need to tap again.'}
         </p>
      </div>
   );
}
