import { type ComponentProps, type ReactNode, useId, useState } from 'react';

import { ChevronDown } from 'lucide-react';

import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import { LINK_BTN } from '@/app/admin/scorecard/scorecardLook';
import '@/app/admin/scorecard/tiles.css';

// The titled groups of the evidence card and the link that opens something under a row. What lies in them is tiles.css.

/** The quiet link that opens something under it and closes it again: one look for all of them. */
export function FoldLink({ open, children, ...button }: Omit<ComponentProps<'button'>, 'type' | 'className'> & { open: boolean }) {
   return (
      <button {...button} aria-expanded={open} className={LINK_BTN} type="button">
         {children}
         <ChevronDown
            aria-hidden="true"
            className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
         />
      </button>
   );
}

/** A block of rows on the card itself: its title and the boxes under it, no frame of its own. */
export function FoldBox({
   name,
   title,
   titleTestId,
   art,
   className = '',
   children
}: {
   /** Its name for tests: `data-box`. */
   name: string;
   title: string;
   titleTestId?: string;
   /** A picture before the title. */
   art?: BentoIconName;
   className?: string;
   children: ReactNode;
}) {
   const id = useId();
   return (
      <section aria-labelledby={id} className={`min-w-0 ${className}`} data-box={name} data-testid="fold-box">
         {/* The card's own heading is an h2: its blocks are h3, what opens inside a block is h4. */}
         <h3 className="ev-title" data-group="" data-testid={titleTestId} id={id}>
            {art ? <BentoIcon className="-my-1" name={art} size={24} /> : null}
            {title}
         </h3>
         {children}
      </section>
   );
}

/** Two boxes next to each other, or under each other when narrow. One on its own takes the whole width. */
export function BoxPair({ narrow, boxes }: { narrow: boolean; boxes: ReactNode[] }) {
   const real = boxes.filter(Boolean);
   if (!real.length) return null;
   const two = !narrow && real.length > 1;
   return (
      <div className={`grid gap-2 ${two ? 'grid-cols-2' : 'grid-cols-1'}`} data-columns={two ? 2 : 1}>
         {real}
      </div>
   );
}

/** Two short answers that belong together: next to each other on the narrow card too, under each other only below about 340px. */
export function AnswerPair({ children }: { children: ReactNode }) {
   return (
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.25rem,1fr))] gap-1.5" data-columns="fit">
         {children}
      </div>
   );
}

/** What most calls do not need, one tap further. Closed each time the row is opened. */
export function MoreDetail({ children }: { children: ReactNode }) {
   const [open, setOpen] = useState(false);
   const id = useId();
   return (
      <div data-testid="more-detail">
         <FoldLink aria-controls={open ? id : undefined} onClick={() => setOpen((v) => !v)} open={open}>
            More detail
         </FoldLink>
         {open ? (
            <div className="mt-1.5 space-y-2" id={id}>
               {children}
            </div>
         ) : null}
      </div>
   );
}
