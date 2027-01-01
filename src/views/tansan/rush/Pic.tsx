// The game's small pictures as page elements: all of them are cut out of things.webp and customers.webp by CSS.
import type { CSSProperties } from 'react';

import { ASSET } from '@/views/tansan/config';
import { GUEST, guestSheet } from '@/views/tansan/rush/poses';
import { type Bread, BREADS, type Who } from '@/views/tansan/rush/sim';
import { useArrived } from '@/views/tansan/rush/useArrived';

/** One bread. `b` picks it; its size is the font size of its box. */
export const BreadPic = ({ b, className = '', style }: { b: Bread; className?: string; style?: CSSProperties }) => (
   <span className={`bd b-${b} ${className}`} aria-hidden="true" style={{ backgroundPosition: `${BREADS.indexOf(b) * 20}% 0`, ...style }} />
);

/** A felt star: won or still empty. */
export const StarPic = ({ on, className = '', style }: { on: boolean; className?: string; style?: CSSProperties }) => (
   <span className={`bd ${on ? 'st-on' : 'st-off'} ${className}`} aria-hidden="true" style={style} />
);

const AT: Record<Who, number> = { pio: 0, kiko: 2, tala: 4, hen: 6, pup: 8, cat: 10, maya: 12, gecko: 14, shark: 16 };
/** A customer standing, `tall` px high (the cell, feet on its last row). */
export function GuestPic({ who, happy = false, tall, className = '' }: { who: Who; happy?: boolean; tall: number; className?: string }) {
   const n = AT[who] + (happy ? 1 : 0);
   return (
      <span
         className={`gp ${className}`}
         aria-hidden="true"
         style={{ width: (tall * 155) / 171, height: tall, backgroundPosition: `${(n % 6) * 20}% ${Math.floor(n / 6) * 50}%` }}
      />
   );
}

/** A customer on the card after a level, in frames: hugs the bag, smells it, cheers (or stands there with nothing). The still until they come. */
export function GuestPlay({ who, happy, tall, turn }: { who: Who; happy: boolean; tall: number; turn: number }) {
   const here = useArrived(guestSheet(who));
   const k = tall / 171;
   const { w, h, ax } = GUEST[who];
   return (
      <span className="gw" style={{ width: 155 * k, height: tall }}>
         {here ? (
            <span
               className={`gf ${happy ? 'yay' : 'sad'}`}
               aria-hidden="true"
               style={{ width: w * k, height: h * k, left: (77 - ax) * k, '--turn': `${-turn * 0.37}s` } as CSSProperties}
            >
               <i style={{ backgroundImage: `url(${ASSET(guestSheet(who))})` }} />
            </span>
         ) : (
            <GuestPic who={who} tall={tall} happy={happy} />
         )}
      </span>
   );
}
