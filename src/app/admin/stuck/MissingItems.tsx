'use client';

import { type ReactNode, useId } from 'react';

import { ChevronDown, Clock, Eye } from 'lucide-react';

import '@/app/admin/bento/missing.css';
import { itemWords, missingCount } from '@/app/admin/stuck/itemWords';
import type { PinItem } from '@/app/admin/stuck/pathStops';

import type { ItemWho } from '../../../../supabase/functions/_shared/stuckItems';

// What is missing, as buttons (George, 2026-12-28: "red circles with highlights, like what is missing and turns into button
// and it opens up a bit more"). Red = they still have to do it. Butter = one of us has to look. Pale = our AI reads it, or
// nobody asked yet. The number is the one on the pin over its dot. A tap opens one explanation at a time. The rule is stuckItems.ts, the words itemWords.ts.

const WHO: Record<ItemWho, string> = {
   them: 'Missing from them',
   us: 'For one of us',
   reading: 'Being read',
   later: 'Not asked yet'
};

type Props = {
   items: readonly PinItem[];
   /** The one that is open, by its key. */
   picked: string | null;
   onPick: (key: string | null) => void;
   canTell?: boolean;
   /** Over the buttons, before "2 things missing". */
   title?: string;
   /** Buttons under the explanation. */
   renderActions?: (item: PinItem) => ReactNode;
};

export default function MissingItems({ items, picked, onPick, canTell = false, title, renderActions }: Props) {
   const box = useId();
   if (!items.length) return null;
   const open = items.find((i) => i.key === picked);
   const words = open ? itemWords(open, canTell) : null;
   const count = missingCount(items.filter((i) => i.who === 'them').length);
   return (
      <div className="bento-miss" data-testid="missing-items">
         {count || title ? (
            <p className="bento-miss-count" data-quiet={count ? undefined : ''}>
               {[title, count].filter(Boolean).join(': ')}
            </p>
         ) : null}
         <ul className="bento-miss-list">
            {items.map((i) => (
               <li key={i.key}>
                  <button
                     aria-controls={i.key === picked ? box : undefined}
                     aria-expanded={i.key === picked}
                     className="bento-miss-item"
                     data-who={i.who}
                     onClick={() => onPick(i.key === picked ? null : i.key)}
                     type="button"
                  >
                     <span aria-hidden className="bento-miss-dot" data-pin={i.pin ? '' : undefined}>
                        {i.pin ? i.pin : i.who === 'us' ? <Eye strokeWidth={3} /> : i.who === 'reading' ? <Clock strokeWidth={3} /> : null}
                     </span>
                     <span>
                        <span className="sr-only">{WHO[i.who]}: </span>
                        <b>{i.name}</b>
                        {i.why && i.why !== 'not here yet' ? <span className="bento-miss-why"> {i.why}</span> : null}
                     </span>
                     <ChevronDown aria-hidden className="bento-miss-fold" strokeWidth={2.6} />
                  </button>
               </li>
            ))}
         </ul>
         {open && words ? (
            <div aria-label={open.name} className="bento-miss-more" data-testid="missing-more" data-who={open.who} id={box} role="region">
               <p className="bento-miss-title">
                  {WHO[open.who]}: {open.name}
               </p>
               <p>{words.now}</p>
               {words.counts ? (
                  <p>
                     <b>What counts:</b> {words.counts}
                  </p>
               ) : null}
               {words.next ? <p className="bento-miss-next">{words.next}</p> : null}
               {renderActions ? <div className="bento-miss-acts">{renderActions(open)}</div> : null}
            </div>
         ) : null}
      </div>
   );
}
