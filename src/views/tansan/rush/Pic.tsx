// The game's small pictures as page elements: all of them are cut out of things.webp and customers.webp by CSS.
import type { CSSProperties } from 'react';

import { type Bread, BREADS, type Who } from '@/views/tansan/rush/sim';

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
