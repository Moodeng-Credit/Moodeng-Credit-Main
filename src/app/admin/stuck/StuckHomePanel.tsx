'use client';

import { useEffect, useState } from 'react';

import { Panel } from '@/app/admin/creditLineUi';
import { loadStuckPeople } from '@/app/admin/stuck/stuckApi';
import { homeSummary, LIST_DAYS, type StuckFacts, stuckRows } from '@/app/admin/stuck/stuckModel';
import PersonLink from '@/app/admin/trail/PersonLink';

// Admin → Home: how many people are stuck and on whom, and the three newest who wait for us. Nothing at all while
// the database does not have the list; one plain line when it could not be read. Home must never break over it.

type Props = {
   onOpen: () => void;
   /** For tests and the look check: skip the database. */
   preview?: { facts: StuckFacts[]; now: number };
};

export default function StuckHomePanel({ onOpen, preview }: Props) {
   const [got, setGot] = useState<{ facts: StuckFacts[]; now: number } | null>(preview ?? null);
   const [hidden, setHidden] = useState(false);
   const [failed, setFailed] = useState(false);

   useEffect(() => {
      if (preview) return undefined;
      let cancelled = false;
      loadStuckPeople()
         .then((load) => {
            if (cancelled) return;
            if (load.on) setGot({ facts: load.facts, now: load.at });
            else setHidden(true);
         })
         .catch(() => !cancelled && setFailed(true));
      return () => {
         cancelled = true;
      };
   }, [preview]);

   if (hidden) return null;
   const summary = got ? homeSummary(stuckRows(got.facts, got.now)) : null;
   return (
      <Panel
         aside={
            <button className="text-xs font-bold text-[#b99cff] underline" data-testid="stuck-home-open" onClick={onOpen} type="button">
               Open the list
            </button>
         }
         title="Stuck people"
      >
         {failed ? (
            <p className="text-sm text-[#a89bb8]">Couldn’t load this list. Open it to try again.</p>
         ) : !summary ? (
            <p className="text-sm text-[#a89bb8]">Loading…</p>
         ) : !summary.counts.all ? (
            <p className="text-sm font-bold text-emerald-300">Nobody got stuck in the last {LIST_DAYS} days.</p>
         ) : (
            <div className="ph-no-capture" data-clarity-mask="true" data-testid="stuck-home">
               <p className="text-sm font-bold text-white">{summary.line}</p>
               {summary.newest.length ? (
                  <>
                     <p className="mt-3 text-xs text-[#a89bb8]">Waiting for you, newest first</p>
                     <ul className="mt-1">
                        {summary.newest.map((row) => (
                           <li
                              className="flex items-center gap-3 border-t border-[#2a1453] py-2.5 text-sm first:border-t-0 first:pt-0 last:pb-0"
                              key={row.userId}
                           >
                              <span className="min-w-0 flex-1">
                                 <PersonLink
                                    className="font-bold text-white no-underline hover:underline"
                                    trail={{ label: 'Home', ids: summary.newest.map((r) => r.userId) }}
                                    userId={row.userId}
                                 >
                                    {row.name}
                                 </PersonLink>
                                 <span className="block break-words text-xs text-[#a89bb8]">{row.stageWords}</span>
                              </span>
                              <span className={`shrink-0 font-bold tabular-nums ${row.late ? 'text-amber-300' : 'text-white'}`}>
                                 {row.waiting}
                              </span>
                           </li>
                        ))}
                     </ul>
                  </>
               ) : null}
            </div>
         )}
      </Panel>
   );
}
