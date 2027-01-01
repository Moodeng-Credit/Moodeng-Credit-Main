// What the trophy shelf says and keeps of the zoo gift: the quiet line on the way to the next one, and the small framed card
// with the count of hers, which opens the card again.
import { useState } from 'react';

import type { PdlLang } from '@/views/pandesal/strings';
import type { ZooGift } from '@/views/pandesal/types';
import { zt } from '@/views/pandesal/zoo/strings';
import '@/views/pandesal/zoo/zoo.css';
import ZooCardLazy from '@/views/pandesal/zoo/ZooCardLazy';

/** How many of the next `every` she has: 0 = nothing to say (no run now, or a gift was just reached). */
export const onTheWay = (z: ZooGift): number => {
   const n = z.every - z.toGo;
   return z.current >= 1 && n >= 1 && n < z.every ? n : 0;
};

export function ZooLine({ zoo, lang }: { zoo: ZooGift; lang: PdlLang }) {
   const n = onTheWay(zoo);
   return n ? <p data-zooline={n}>{zt(lang, 'line', { n, every: zoo.every })}</p> : null;
}

/** One more place on the trophies' board. */
export function ZooKeepsake({ zoo, lang }: { zoo: ZooGift; lang: PdlLang }) {
   const [open, setOpen] = useState(false);
   if (!zoo.newest?.seen || !zoo.gifts) return null;
   return (
      <li data-zookeep={zoo.gifts}>
         <button
            type="button"
            className="zoo-keep"
            aria-haspopup="dialog"
            aria-label={`${zt(lang, 'title')} ${zoo.gifts}`}
            onClick={() => setOpen(true)}
         >
            <span>
               <img src="/pandesal/zoo-card-s.webp" alt="" draggable={false} loading="lazy" />
            </span>
            <b>{zoo.gifts}</b>
         </button>
         {open ? <ZooCardLazy zoo={zoo} lang={lang} from="shelf" onClose={() => setOpen(false)} /> : null}
      </li>
   );
}
