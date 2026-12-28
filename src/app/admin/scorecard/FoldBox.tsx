import { type ComponentProps, type ReactNode, useId, useState } from 'react';

import { ChevronDown } from 'lucide-react';

import { BOX_EDGE, BOX_TITLE, LINK_BTN } from '@/app/admin/scorecard/scorecardLook';

// The titled boxes of the evidence card: a short title says what is in the box, so what opens under a row reads in parts.
// Only colour classes the light admin look repaints (adminFigmaLook.css). A box always has its own fill: without one that
// look gives it another.

type Tone = 'plain' | 'answer' | 'ask' | 'group';

const FILL: Record<Tone, string> = {
   plain: 'bg-[#120429]',
   // The one that holds the figure to look at first.
   answer: 'bg-purple-950/60',
   ask: 'bg-[#120429]',
   // A block of rows on the card itself: the other boxes lie inside it.
   group: 'bg-[#1c0a3a]'
};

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

export function FoldBox({
   name,
   title,
   titleTestId,
   tone = 'plain',
   className = '',
   children
}: {
   /** Its name for tests: `data-box`. */
   name: string;
   title: string;
   titleTestId?: string;
   tone?: Tone;
   className?: string;
   children: ReactNode;
}) {
   const id = useId();
   const group = tone === 'group';
   // The card's own heading is an h2: its blocks are h3, what opens inside a block is h4.
   const Title = group ? 'h3' : 'h4';
   return (
      <section
         aria-labelledby={id}
         className={`relative min-w-0 overflow-hidden px-3 py-2.5 ${BOX_EDGE} ${FILL[tone]} ${className}`}
         data-box={name}
         data-testid="fold-box"
      >
         {/* A strip, not a border: the light look paints all four borders one colour. */}
         {tone === 'ask' ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-amber-400" /> : null}
         <Title className={group ? 'text-sm font-bold text-[#cfc6dd]' : `mb-1 ${BOX_TITLE}`} data-testid={titleTestId} id={id}>
            {title}
         </Title>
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
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.25rem,1fr))] gap-2" data-columns="fit">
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

/** The figure of an answer box. */
export function BigFigure({ children, tone = 'text-white', small = false }: { children: ReactNode; tone?: string; small?: boolean }) {
   return <span className={`${small ? 'text-lg' : 'text-xl'} font-bold leading-tight tabular-nums ${tone}`}>{children}</span>;
}

/** What it is on the left, the amount on the right. Goes in a `dl`. */
export function AmountLine({ label, children }: { label: ReactNode; children: ReactNode }) {
   return (
      <div className="flex items-baseline justify-between gap-3">
         <dt className="min-w-0 text-[#cfc6dd]">{label}</dt>
         <dd className="shrink-0 text-right tabular-nums text-white">{children}</dd>
      </div>
   );
}
