import { type ReactNode, useId } from 'react';

import type { LucideIcon } from 'lucide-react';

import { Peso } from '@/app/admin/bento/Bento';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import '@/app/admin/scorecard/tiles.css';

// Small boxes with one figure each, in the admin's bento look: its name above it in quiet type, the figure in the title
// font, at most one short line under it. A run of numbers in one box has to be read; a figure in its own box is found.
// The look is tiles.css.

/** nori = the figure that matters, one in a group. butter = to ask. blush = wrong. white = a part of a figure above. */
export type TileTone = 'rice' | 'nori' | 'butter' | 'blush' | 'white';

/** The little sticker before a name. `fill` is a background class: the colour of its part of a bar. */
export function Sticker({ icon: Icon, fill }: { icon: LucideIcon; fill?: string }) {
   return (
      <span aria-hidden="true" className={`ev-ico ${fill ?? ''}`} data-fill={fill ? '' : undefined}>
         <Icon strokeWidth={2.6} />
      </span>
   );
}

/** A title and the small boxes under it. Counts as a box of the card (`data-box`), without a frame of its own. */
export function StatGroup({ name, title, children }: { name: string; title: string; children: ReactNode }) {
   const id = useId();
   return (
      <section aria-labelledby={id} className="min-w-0" data-box={name} data-testid="fold-box">
         <h4 className="ev-title" id={id}>
            {title}
         </h4>
         {children}
      </section>
   );
}

/** Two boxes in a row; three or four in a row where the card is wide and the figures are short. */
export function StatGrid({
   children,
   three = false,
   four = false,
   className = ''
}: {
   children: ReactNode;
   three?: boolean;
   four?: boolean;
   className?: string;
}) {
   return (
      <dl className={`ev-tiles ${className}`} data-four={four ? '' : undefined} data-three={three ? '' : undefined}>
         {children}
      </dl>
   );
}

export function Stat({
   label,
   children,
   note,
   tone = 'rice',
   big = false,
   small = false,
   wide = false,
   words = false,
   icon,
   art,
   fill,
   aside,
   testid,
   name,
   line,
   data
}: {
   label: ReactNode;
   /** The figure, or two or three words. */
   children: string;
   note?: ReactNode;
   tone?: TileTone;
   /** The first figure of its group. */
   big?: boolean;
   /** A part of a figure shown above it. */
   small?: boolean;
   /** Takes the whole row. */
   wide?: boolean;
   /** Words, not a figure. */
   words?: boolean;
   icon?: LucideIcon;
   /** A picture in the corner instead of the sticker. */
   art?: BentoIconName;
   /** The colour of its part of a bar, a background class: a mark before the name, as in a chart's legend. */
   fill?: string;
   /** A second, quiet figure at the right of the first: a share. */
   aside?: ReactNode;
   testid?: string;
   name?: string;
   /** Which line of a sum it is. */
   line?: string;
   /** Other names of the box (`data-*`). */
   data?: Record<`data-${string}`, string>;
}) {
   return (
      <div
         className="ev-tile"
         data-big={big ? '' : undefined}
         data-line={line}
         data-small={small ? '' : undefined}
         data-stat={name}
         data-testid={testid}
         data-tone={tone}
         data-wide={wide ? '' : undefined}
         data-words={words ? '' : undefined}
         {...data}
      >
         <dt className="ev-name">
            {icon ? <Sticker fill={fill} icon={icon} /> : fill ? <span aria-hidden="true" className={`ev-key ${fill}`} /> : null}
            <span className="min-w-0">{label}</span>
            {art ? <BentoIcon className="ev-art" name={art} size={30} /> : null}
         </dt>
         <dd className="ev-fig-row">
            <span className="ev-fig">
               <Peso>{children}</Peso>
            </span>
            {aside ? <span className="ev-share">{aside}</span> : null}
         </dd>
         {note ? <dd className="ev-note">{note}</dd> : null}
      </div>
   );
}

/** A box with a title and a few words in it: what to ask, a note. Counts as a box of the card (`data-box`). */
export function TileBox({
   name,
   title,
   tone = 'white',
   icon,
   art,
   children
}: {
   name: string;
   title: string;
   tone?: TileTone;
   icon?: LucideIcon;
   /** A picture before the title instead of the sticker. */
   art?: BentoIconName;
   children: ReactNode;
}) {
   const id = useId();
   return (
      <section aria-labelledby={id} className="ev-tile ev-box" data-box={name} data-testid="fold-box" data-tone={tone}>
         <h4 className="ev-box-title" id={id}>
            {art ? <BentoIcon className="-my-1" name={art} size={24} /> : icon ? <Sticker icon={icon} /> : null}
            {title}
         </h4>
         {children}
      </section>
   );
}
