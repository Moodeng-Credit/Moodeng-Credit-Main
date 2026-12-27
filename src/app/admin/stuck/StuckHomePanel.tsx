'use client';

import { useEffect, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/path.css';
import { Panel } from '@/app/admin/creditLineUi';
import { PathCounts, PathKeyLine, PathLine } from '@/app/admin/stuck/PathLine';
import { loadStuckAll } from '@/app/admin/stuck/stuckApi';
import { homeSummary, LIST_DAYS, type Paths, type StuckFacts, stuckRows } from '@/app/admin/stuck/stuckModel';
import PersonLink from '@/app/admin/trail/PersonLink';

// Admin → Home, near the top: how many people stand on each dot of the way to a loan, and the ones closest to it with
// their own line of dots (George, 2026-12-27: "All I see when I wake up is Facebook Messenger … I don't know what's
// actually going on"). Nothing at all while the database does not have the list; one plain line when it could not be
// read. Home must never break over it.

type Got = { facts: StuckFacts[]; now: number; paths?: Paths | null };
type Props = {
   onOpen: () => void;
   /** For tests and the look check: skip the database. */
   preview?: Got;
};

export default function StuckHomePanel({ onOpen, preview }: Props) {
   const navigate = useNavigate();
   const [got, setGot] = useState<Got | null>(preview ?? null);
   const [hidden, setHidden] = useState(false);
   const [failed, setFailed] = useState(false);

   useEffect(() => {
      if (preview) return undefined;
      let cancelled = false;
      loadStuckAll()
         .then((load) => {
            if (cancelled) return;
            if (load.on) setGot({ facts: load.facts, now: load.at, paths: load.paths });
            else setHidden(true);
         })
         .catch(() => !cancelled && setFailed(true));
      return () => {
         cancelled = true;
      };
   }, [preview]);

   if (hidden) return null;
   const summary = got ? homeSummary(stuckRows(got.facts, got.now, got.paths ?? {})) : null;
   return (
      <Panel
         aside={
            <button className="text-sm font-bold text-[#b99cff] underline" data-testid="stuck-home-open" onClick={onOpen} type="button">
               Open the list
            </button>
         }
         title="How far people are"
      >
         {failed ? (
            <p className="text-sm text-[#a89bb8]">Couldn’t load this list. Open it to try again.</p>
         ) : !summary ? (
            <div aria-busy="true" aria-label="Loading how far people are">
               <span className="bento-wait h-[96px]" />
               <span className="bento-wait mt-3 h-[220px]" />
            </div>
         ) : !summary.counts.all ? (
            <p className="text-sm font-bold text-emerald-300">Nobody got stuck in the last {LIST_DAYS} days.</p>
         ) : (
            <div className="ph-no-capture" data-clarity-mask="true" data-testid="stuck-home">
               <p className="text-sm font-bold text-white">{summary.line}</p>
               {summary.steps ? (
                  <>
                     <PathCounts
                        on="white"
                        onPick={(step) => navigate(step ? `/admin/stuck?step=${step}` : '/admin/stuck')}
                        picked={null}
                        steps={summary.steps}
                     />
                     <PathKeyLine />
                  </>
               ) : null}
               <p className="mt-5 text-sm font-bold text-white">{summary.steps ? 'Closest to a loan' : 'Waiting longest'}</p>
               <ol className="mt-1">
                  {summary.top.map((row) => (
                     <li
                        className="grid items-center gap-x-5 gap-y-2 border-t border-[#2a1453] py-3.5 text-sm first:border-t-0 last:pb-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,660px)]"
                        key={row.userId}
                     >
                        <span className="min-w-0">
                           <PersonLink
                              className="font-bold text-white no-underline hover:underline"
                              trail={{ label: 'Home', ids: summary.top.map((r) => r.userId) }}
                              userId={row.userId}
                           >
                              {row.name}
                           </PersonLink>
                           <span className="block break-words text-[#a89bb8]">
                              {row.stageWords}
                              {row.path?.here || !row.waiting ? '' : `, ${row.waiting}`}
                           </span>
                           {row.gaps.map((gap) => (
                              <span className="mt-1 block break-words text-white" data-testid="stuck-gap" key={gap}>
                                 {gap}
                              </span>
                           ))}
                        </span>
                        {row.path ? <PathLine late={row.late} path={row.path} waiting={row.waiting} /> : null}
                     </li>
                  ))}
               </ol>
            </div>
         )}
      </Panel>
   );
}
