'use client';

import { useEffect, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/path.css';
import { Panel } from '@/app/admin/creditLineUi';
import { PathCounts, PathKeyLine, PathLine } from '@/app/admin/stuck/PathLine';
import { loadJoinedSince, loadStuckAll } from '@/app/admin/stuck/stuckApi';
import {
   HOME_NEW,
   homeSummary,
   joinedWords,
   LIST_DAYS,
   newFrom,
   type Paths,
   quietRows,
   type StuckFacts,
   type StuckRow,
   stuckRows
} from '@/app/admin/stuck/stuckModel';
import PersonLink from '@/app/admin/trail/PersonLink';

// Admin → Home, near the top: how many people stand on each dot of the way to a loan, everyone who signed up yesterday or
// today, and the ones closest to a loan, each with their own line of dots (George, 2026-12-27: "All I see when I wake up is Facebook Messenger … I don't know what's
// actually going on"). Nothing at all while the database does not have the list; one plain line when it could not be
// read. Home must never break over it.

type Got = {
   facts: StuckFacts[];
   now: number;
   paths?: Paths | null;
   /** Everyone who signed up yesterday or today, by id. Not there = could not be read: nothing is said about the others. */
   joined?: readonly string[] | null;
};
type Props = {
   onOpen: () => void;
   /** For tests and the look check: skip the database. */
   preview?: Got;
};

/** One person: who, what they wait for, and their dots. */
function HomeRow({ row, ids, signedUp }: { row: StuckRow; ids: string[]; signedUp?: string }) {
   return (
      <li className="grid items-center gap-x-5 gap-y-2 border-t border-[#2a1453] py-3.5 text-sm first:border-t-0 last:pb-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,660px)]">
         <span className="min-w-0">
            <PersonLink className="font-bold text-white no-underline hover:underline" trail={{ label: 'Home', ids }} userId={row.userId}>
               {row.name}
            </PersonLink>
            {signedUp ? <span className="block text-[#a89bb8]">{signedUp}</span> : null}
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
   );
}

/** Everyone who signed up yesterday or today, the furthest along first. */
function NewPeople({ rows, now, others }: { rows: StuckRow[]; now: number; others: number }) {
   const [all, setAll] = useState(false);
   const ids = rows.map((r) => r.userId);
   return (
      <section className="mt-5" data-testid="stuck-home-new">
         <p className="text-sm font-bold text-white">
            New since yesterday <span className="tabular-nums text-[#a89bb8]">{rows.length}</span>
         </p>
         {rows.length ? (
            <ol className="mt-1">
               {(all ? rows : rows.slice(0, HOME_NEW)).map((row) => (
                  <HomeRow ids={ids} key={row.userId} row={row} signedUp={joinedWords(row.joined as string, now)} />
               ))}
            </ol>
         ) : (
            <p className="mt-1 text-sm text-[#a89bb8]">Nobody new is waiting.</p>
         )}
         {rows.length > HOME_NEW ? (
            <button className="mt-3 text-sm font-bold text-[#b99cff] underline" onClick={() => setAll(!all)} type="button">
               {all ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
         ) : null}
         {others ? (
            <p className="mt-3 text-xs text-[#a89bb8]">
               {`${others} more signed up and ${others === 1 ? 'is' : 'are'} not in this list: we said no, they look like a no, they did not answer us for over a day, or there is nothing left to do.`}
            </p>
         ) : null}
      </section>
   );
}

/** The bottom of the ranking: how many left it, and where they are. */
function QuietLine({ count }: { count: number }) {
   return (
      <p className="mt-4 text-xs text-[#a89bb8]" data-testid="stuck-home-quiet">
         {`${count} more did not answer us for over a day, so they are not counted here. Open the list to see them.`}
      </p>
   );
}

export default function StuckHomePanel({ onOpen, preview }: Props) {
   const navigate = useNavigate();
   const [got, setGot] = useState<Got | null>(preview ?? null);
   const [hidden, setHidden] = useState(false);
   const [failed, setFailed] = useState(false);

   useEffect(() => {
      if (preview) return undefined;
      let cancelled = false;
      Promise.all([
         loadStuckAll(),
         // Only for the small line under the new people: the box opens without it.
         loadJoinedSince(newFrom(Date.now())).catch(() => null)
      ])
         .then(([load, joined]) => {
            if (cancelled) return;
            if (load.on) setGot({ facts: load.facts, now: load.at, paths: load.paths, joined });
            else setHidden(true);
         })
         .catch(() => !cancelled && setFailed(true));
      return () => {
         cancelled = true;
      };
   }, [preview]);

   if (hidden) return null;
   const summary = got ? homeSummary(stuckRows(got.facts, got.now, got.paths ?? {}), got.now) : null;
   const quiet = got ? quietRows(got.facts, got.now).length : 0;
   const shownNew = new Set(summary?.fresh.map((r) => r.userId));
   const others = (got?.joined ?? []).filter((id) => !shownNew.has(id)).length;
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
            <>
               <p className="text-sm font-bold text-emerald-300">
                  {quiet ? 'Nobody else is stuck.' : `Nobody got stuck in the last ${LIST_DAYS} days.`}
               </p>
               {quiet ? <QuietLine count={quiet} /> : null}
            </>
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
               <NewPeople now={got?.now ?? 0} others={others} rows={summary.fresh} />
               <p className="mt-6 text-sm font-bold text-white">{summary.steps ? 'Closest to a loan' : 'Waiting longest'}</p>
               <ol className="mt-1" data-testid="stuck-home-top">
                  {summary.top.map((row) => (
                     <HomeRow ids={summary.top.map((r) => r.userId)} key={row.userId} row={row} />
                  ))}
               </ol>
               {quiet ? <QuietLine count={quiet} /> : null}
            </div>
         )}
      </Panel>
   );
}
