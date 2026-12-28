'use client';

import { useEffect, useRef, useState } from 'react';

import { Check, Clock, Eye, type LucideIcon, Minus, X } from 'lucide-react';
import { Link } from 'react-router-dom';

import MissingItems from '@/app/admin/stuck/MissingItems';
import { PathLine } from '@/app/admin/stuck/PathLine';
import { loadChecklist, loadPaths, loadStuckPeople, OLD_LIST_OK_MS } from '@/app/admin/stuck/stuckApi';
import {
   type Checklist,
   checklistAnswer,
   type ChecklistState,
   type PathFacts,
   personPath,
   type StuckFacts,
   stuckRow,
   stuckRows,
   updateSeen,
   whereNow
} from '@/app/admin/stuck/stuckModel';
import UnstickLink, { useClaudeFolder } from '@/app/admin/stuck/UnstickLink';
import UpdateBox from '@/app/admin/stuck/UpdateBox';

// The person page, near the top: the step this person stands on, what stops them and for how long, in the same words
// as the Stuck people list and the team's Telegram post, their line of dots, "Send an update" and "Get unstuck with Claude" for someone on that list,
// and the one checklist (ID, job, pay, money history, betting, other loans, bills). Nothing when they are not stuck and there is nothing to list, when the database does not
// have it yet, or when it could not be read.

type Props = {
   userId: string;
   /** Their access now: when it changes on this page (a yes or a no), the line is read again, not from the kept list. */
   status?: string | null;
   /** For tests and the look check: skip the database. */
   preview?: { facts: StuckFacts[]; now: number; checklist?: Checklist | null; path?: PathFacts | null; claude?: string };
};

const WHOSE = { us: 'Needs you', them: 'Waiting on them', system: 'Our system', other: '' } as const;

const MARK: Record<ChecklistState, { icon: LucideIcon; tone: string; words: string }> = {
   done: { icon: Check, tone: 'text-emerald-300', words: 'done' },
   seen: { icon: Check, tone: 'text-emerald-300', words: 'a person has seen it' },
   missing: { icon: X, tone: 'text-amber-300', words: 'missing' },
   checking: { icon: Clock, tone: 'text-purple-300', words: 'being checked' },
   person: { icon: Eye, tone: 'text-amber-300', words: 'look at this' },
   later: { icon: Minus, tone: 'text-[#8a7d9b]', words: 'later' },
   none: { icon: Minus, tone: 'text-[#8a7d9b]', words: 'not needed' }
};

export default function StuckLine({ userId, status, preview }: Props) {
   const [got, setGot] = useState<{ facts: StuckFacts[]; now: number } | null>(preview ?? null);
   const [list, setList] = useState<Checklist | null>(preview?.checklist ?? null);
   const [path, setPath] = useState<PathFacts | null>(preview?.path ?? null);

   const folder = useClaudeFolder(preview);
   const readFor = useRef(status);
   const [item, setItem] = useState<string | null>(null);

   useEffect(() => {
      if (preview) return undefined;
      let cancelled = false;
      const changed = readFor.current !== status;
      readFor.current = status;
      if (changed) {
         setGot(null);
         setList(null);
         setPath(null);
      }
      loadStuckPeople(changed, OLD_LIST_OK_MS)
         .then((load) => !cancelled && load.on && setGot({ facts: load.facts, now: load.at }))
         .catch(() => undefined);
      loadChecklist(userId)
         .then((checklist) => !cancelled && setList(checklist))
         .catch(() => undefined);
      loadPaths([userId])
         .then((paths) => !cancelled && setPath(paths?.[userId] ?? null))
         .catch(() => undefined);
      return () => {
         cancelled = true;
      };
   }, [preview, userId, status]);

   const where = got ? whereNow(got.facts, userId, got.now) : null;
   const lines = list?.lines ?? [];
   // The database's list goes back 45 days: someone older still gets the checklist's own sentence.
   const words = where?.words ?? (lines.length ? list?.line : '');
   if (!words) return null;
   const now = got?.now ?? Date.now();
   const listed = Boolean(got && stuckRows(got.facts, got.now).some((r) => r.userId === userId));
   // With the dots: a step that is no paper (the interview, the call) is a button too.
   const facts = got?.facts.find((f) => f.user_id === userId);
   const row = facts && where ? stuckRow(facts, now, path) : null;
   const line = row?.path ?? (path ? personPath(path, now) : null);
   const whose = checklistAnswer(list) || (where ? WHOSE[where.row.list] : '');
   return (
      <div className="ph-no-capture mt-2.5 text-sm text-[#a89bb8]" data-clarity-mask="true">
         <p className="break-words" data-testid="where-now">
            Where they are now: <span className="font-semibold text-white">{words}</span>
            {whose ? (
               <>
                  {' · '}
                  {listed ? (
                     <Link className="font-semibold text-[#b99cff] underline underline-offset-2" to={`/admin/stuck?person=${userId}`}>
                        {whose}
                     </Link>
                  ) : (
                     <span className="font-semibold text-[#b99cff]">{whose}</span>
                  )}
               </>
            ) : null}
         </p>
         {row?.gaps.map((gap) => (
            <p className="mt-1 break-words font-semibold text-white" data-testid="where-gap" key={gap}>
               {gap}
            </p>
         ))}
         {row && row.items.length > 0 ? (
            <div className="bento">
               <MissingItems
                  canTell={Boolean(path && listed) && !row.update?.fresh && row.reach.tone !== 'warn'}
                  items={row.items}
                  onPick={setItem}
                  picked={item}
               />
            </div>
         ) : null}
         {line ? (
            <div className="mt-3 max-w-[760px]" data-testid="person-path">
               <PathLine
                  late={where?.row.late}
                  onDot={(dot) => {
                     const key = row?.items.find((i) => i.dot === dot)?.key ?? null;
                     setItem((was) => (was === key ? null : key));
                  }}
                  opens={new Set(row?.items.map((i) => i.dot))}
                  path={line}
                  waiting={where?.row.waiting}
               />
            </div>
         ) : null}
         {path && where && listed ? (
            <div className="mb-3 mt-3">
               <UpdateBox name={where.row.name} seen={updateSeen(path.update, now)} userId={userId} />
            </div>
         ) : null}
         {where && listed && folder ? (
            <div className="mb-3 mt-3">
               <UnstickLink folder={folder} name={where.row.name} userId={userId} />
            </div>
         ) : null}
         {lines.length ? (
            <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2" data-testid="checklist">
               {lines.map((l) => {
                  const { icon: Icon, tone, words: mark } = MARK[l.state];
                  return (
                     <li className="flex min-w-0 items-start gap-1.5" data-state={l.state} key={l.key}>
                        <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${tone}`} />
                        <span className="min-w-0 break-words">
                           <span className="font-semibold text-white">{l.label}</span>
                           <span className="sr-only"> ({mark})</span>
                           {l.text ? `: ${l.text}` : null}
                        </span>
                     </li>
                  );
               })}
            </ul>
         ) : null}
      </div>
   );
}
