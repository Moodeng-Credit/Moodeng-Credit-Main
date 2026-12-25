'use client';

import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { Panel, Pill, secondaryButton } from '@/app/admin/creditLineUi';
import {
   firstItems,
   homeChipCounts,
   type HomeWorkGroup,
   type HomeWorkItem,
   isQuiet,
   orderGroups,
   waitingWords,
   withAlso,
   workStatus
} from '@/app/admin/home/homeWorkModel';
import { retryHomeWork, useHomeWork } from '@/app/admin/home/homeWorkStore';
import PersonLink from '@/app/admin/trail/PersonLink';

// Admin → Home: who needs George or Emma now, how long they have waited, and one button that
// opens the exact place to deal with it. The rules are in homeWorkModel.ts, the reads in homeData.ts.

const LONG_WAIT_MS = 3 * 86_400_000;

function Row({ item, group, now }: { item: HomeWorkItem; group: HomeWorkGroup; now: number }) {
   const waiting = group.planned ? '' : waitingWords(item.waitingSince, now);
   const long = now - Date.parse(item.waitingSince ?? '') >= LONG_WAIT_MS;
   const waitTone = long ? 'text-amber-300' : 'text-[#a89bb8]';
   const name = 'font-bold text-white underline-offset-4 hover:underline';
   return (
      <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#2a1453] py-2.5 first:border-t-0">
         <div className="min-w-0 flex-1">
            {item.userId ? (
               <PersonLink
                  userId={item.userId}
                  className={name}
                  trail={{ label: group.title, ids: group.items.map((entry) => entry.userId) }}
               >
                  {item.title}
               </PersonLink>
            ) : (
               <Link to={item.href} className={name}>
                  {item.title}
               </Link>
            )}
            {item.detail ? <p className="text-xs text-[#a89bb8]">{item.detail}</p> : null}
            {/* On a phone the wait goes under the name, so the name keeps the whole line. */}
            {waiting ? <p className={`text-xs font-bold sm:hidden ${waitTone}`}>{waiting}</p> : null}
         </div>
         {waiting ? <span className={`hidden text-xs font-bold sm:inline ${waitTone}`}>{waiting}</span> : null}
         <Link to={item.href} className={secondaryButton} aria-label={`Open ${item.title}, ${group.title}`}>
            Open
         </Link>
      </li>
   );
}

function Group({ group, now }: { group: HomeWorkGroup; now: number }) {
   const { shown, seeAll } = firstItems(group);
   return (
      <section className="border-t border-[#2a1453] pt-4">
         <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-black text-white">{group.title}</h4>
            {group.total ? <Pill tone={group.planned ? 'neutral' : group.tone === 'now' ? 'warn' : 'info'}>{group.total}</Pill> : null}
            {seeAll ? (
               <Link to={group.seeAllHref} className="ml-auto text-xs font-bold text-[#b99cff] underline">
                  See all {seeAll}
               </Link>
            ) : null}
         </div>
         {group.state === 'failed' ? (
            <p className="mt-2 text-sm text-red-300" role="status">
               Couldn&apos;t load “{group.title}”.{group.total ? ' This list may be old.' : ''}{' '}
               {group.retry ? (
                  <button className="font-bold underline" onClick={group.retry} type="button">
                     Try again
                  </button>
               ) : null}
            </p>
         ) : null}
         {shown.length ? (
            <ul className="mt-1">
               {shown.map((item) => (
                  <Row group={group} item={item} key={item.id} now={now} />
               ))}
            </ul>
         ) : null}
      </section>
   );
}

/** The list itself, from groups already read. */
export function HomeWorklistView({ groups, now }: { groups: HomeWorkGroup[]; now: number }) {
   const ordered = withAlso(orderGroups(groups));
   const status = workStatus(ordered);
   const { badge } = homeChipCounts(ordered);
   const open = ordered.filter((group) => group.state === 'failed' || (group.total > 0 && !isQuiet(group)));
   const quiet = ordered.filter((group) => group.total > 0 && isQuiet(group) && group.state !== 'failed');
   const loading = ordered.filter((group) => group.state === 'loading' && !group.total);
   return (
      <Panel aside={badge ? <Pill tone="warn">{badge} waiting</Pill> : null} title="Needs you now">
         {status === 'empty' ? <p className="text-sm font-bold text-emerald-300">Nothing needs you right now.</p> : null}
         {status === 'quiet-only' ? <p className="text-sm font-bold text-emerald-300">Nothing urgent.</p> : null}
         <div className="space-y-4">
            {open.map((group) => (
               <Group group={group} key={group.key} now={now} />
            ))}
            {status === 'loading' || loading.length ? (
               <p className="text-sm text-[#a89bb8]" role="status">
                  {open.length
                     ? `Still checking: ${loading.map((group) => (group.short ?? group.title).toLowerCase()).join(', ')}…`
                     : 'Checking what needs you…'}
               </p>
            ) : null}
            {quiet.length ? (
               <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[#2a1453] pt-4 text-xs text-[#a89bb8]">
                  <span>When you have a minute:</span>
                  {quiet.map((group) => (
                     <Link className="font-bold text-[#b99cff] underline" key={group.key} to={group.seeAllHref}>
                        {group.title} ({group.total})
                     </Link>
                  ))}
               </p>
            ) : null}
         </div>
      </Panel>
   );
}

/** Reads its own groups; `extraGroups` = groups loaded elsewhere, merged into the same order (same key = replaces ours). */
export default function HomeWorklist({ extraGroups }: { extraGroups?: HomeWorkGroup[] }) {
   const own = useHomeWork();
   // "waiting 5 min" keeps counting while the page stays open.
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
      const timer = window.setInterval(() => setNow(Date.now()), 60_000);
      return () => window.clearInterval(timer);
   }, []);
   const ours = own.map((group) => ({ ...group, retry: () => void retryHomeWork(group.key) }));
   return <HomeWorklistView groups={[...ours, ...(extraGroups ?? [])]} now={now} />;
}
