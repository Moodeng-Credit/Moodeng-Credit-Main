import { useState } from 'react';

import '@/components/loading/Loading.scss';

/**
 * The app opens: only Moodeng's head, very small. She blinks at once, an ear flicks, the bell swings.
 * No film player here, this is the first thing anybody loads: one still, and over it one sheet of 3 x 3 frames that
 * Loading.scss moves (public/hippos/film/head.webp). Motion off: the still, and the sheet is never fetched.
 */
const Loading = () => {
   const [playing, setPlaying] = useState(false);
   return (
      <div className="loading" role="status" aria-live="polite" aria-label="Loading Moodeng">
         <div className="loading-card" aria-hidden="true">
            <div className={playing ? 'loading-head is-playing' : 'loading-head'}>
               <img src="/hippos/film/head-first.webp" width={96} height={96} alt="" className="loading-still" />
               <picture>
                  <source media="(prefers-reduced-motion: reduce)" srcSet="/hippos/film/head-first.webp" />
                  <img alt="" className="loading-sheet" fetchPriority="low" onLoad={() => setPlaying(true)} src="/hippos/film/head.webp" />
               </picture>
            </div>
            <div className="loading-track">
               <span />
               <span />
               <span />
            </div>
         </div>
      </div>
   );
};

export default Loading;
