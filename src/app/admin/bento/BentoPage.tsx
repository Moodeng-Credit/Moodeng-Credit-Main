'use client';

import { type ReactNode, useId, useState } from 'react';

import { ChevronDown, CircleHelp, RotateCw } from 'lucide-react';

import type { AdminTab } from '@/app/admin/adminNav';
import '@/app/admin/bento/bento.css';
import '@/app/admin/bento/page.css';
import { PageIcon } from '@/app/admin/PageIcon';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';

// What every admin page starts with, so they all look the same: the title row, the chips and the parts that open on a tap.
// Small boxes with one figure each are scorecard/StatTiles.tsx; the tray, boxes, buttons and states are bento.css.

const clock = (at: number) => new Date(at).toLocaleTimeString('en-US', { timeZone: 'Asia/Bangkok', hour: 'numeric', minute: '2-digit' });

/** The title with the page's picture, how to load it again, and behind the "?" what the page is for. */
export function BentoPageHead({
   tab,
   title,
   help,
   onRefresh,
   loading = false,
   updatedAt,
   note,
   children
}: {
   tab: AdminTab;
   title: string;
   /** What the page is for and how to read it. Shut until somebody asks: people come here for the list. */
   help?: ReactNode;
   onRefresh?: () => void;
   loading?: boolean;
   updatedAt?: number | null;
   /** In the place of updatedAt, also while it loads: how old the thing on the screen is. */
   note?: string | null;
   /** One button at the right, for example "New request". */
   children?: ReactNode;
}) {
   const [open, setOpen] = useState(false);
   const id = useId();
   return (
      <header className="bento-head">
         <div className="bento-head-row">
            <h1>
               <PageIcon tab={tab} />
               {title}
            </h1>
            {help ? (
               <button
                  aria-controls={open ? id : undefined}
                  aria-expanded={open}
                  aria-label="What is this page?"
                  className="bento-head-help"
                  onClick={() => setOpen((was) => !was)}
                  type="button"
               >
                  <CircleHelp aria-hidden strokeWidth={2.4} />
               </button>
            ) : null}
            {onRefresh ? (
               <button className="bento-link" disabled={loading} onClick={onRefresh} type="button">
                  <RotateCw
                     aria-hidden
                     className={`size-[18px] ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`}
                     strokeWidth={2.4}
                  />
                  {loading ? 'Loading' : 'Refresh'}
               </button>
            ) : null}
            {note ? (
               <span className="bento-dim" data-testid="head-note" role="status">
                  {note}
               </span>
            ) : updatedAt && !loading ? (
               <span className="bento-dim">Updated {clock(updatedAt)} Bangkok</span>
            ) : null}
            {children ? <div className="bento-head-side">{children}</div> : null}
         </div>
         {help && open ? (
            <div className="bento-head-words" id={id}>
               {help}
            </div>
         ) : null}
      </header>
   );
}

/** The filters of a page: one row, moves sideways on a phone. */
export function BentoChips<T extends string>({
   label,
   chips,
   picked,
   onPick
}: {
   /** What is being picked, for a screen reader. */
   label: string;
   chips: readonly { id: T; label: string; count?: number | null; tone?: 'bad' }[];
   picked: T;
   onPick: (id: T) => void;
}) {
   return (
      <div aria-label={label} className="bento-page-chips" role="group">
         {chips.map((chip) => (
            <button
               aria-pressed={chip.id === picked}
               className="bento-chip"
               data-tone={chip.tone}
               key={chip.id}
               onClick={() => onPick(chip.id)}
               type="button"
            >
               {chip.label}
               {chip.count === undefined || chip.count === null ? null : <b>{chip.count}</b>}
            </button>
         ))}
      </div>
   );
}

/** A part that stays shut until somebody wants it. What is inside is only on the page while it is open. */
export function BentoFold({
   title,
   art,
   hint,
   startOpen = false,
   children
}: {
   title: string;
   art?: BentoIconName;
   /** A few words that say what is inside, shown while it is shut. */
   hint?: ReactNode;
   startOpen?: boolean;
   children: ReactNode;
}) {
   const [open, setOpen] = useState(startOpen);
   const id = useId();
   return (
      <div className="bento-fold" data-open={open ? '' : undefined}>
         <button
            aria-controls={open ? id : undefined}
            aria-expanded={open}
            className="bento-fold-head"
            onClick={() => setOpen((was) => !was)}
            type="button"
         >
            {art ? <BentoIcon inline name={art} size={26} /> : null}
            <span className="bento-fold-words">
               <span className="bento-fold-title">{title}</span>
               {hint && !open ? <span className="bento-fold-hint">{hint}</span> : null}
            </span>
            <ChevronDown aria-hidden className="bento-fold-arrow" strokeWidth={2.6} />
         </button>
         {open ? (
            <div className="bento-fold-body" id={id}>
               {children}
            </div>
         ) : null}
      </div>
   );
}
