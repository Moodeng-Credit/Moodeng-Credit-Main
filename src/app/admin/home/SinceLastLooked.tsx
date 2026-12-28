'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { type AdminHistoryEvent, getRecentStateChanges } from '@/app/admin/adminLiveData';
import AdminStatusBadge from '@/app/admin/AdminStatusBadge';
import { Panel, Pill } from '@/app/admin/creditLineUi';
import { endLook, takeLook } from '@/app/admin/home/lastLook';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { bkkDateTime } from '@/app/admin/user/userDossierModel';

// Admin → Home: what happened while you were away, newest first, each line opening the person. The same events as
// "Recent changes" on Users, cut off at the last time Home was looked at in this browser (lastLook.ts).

const LIMIT = 40;
const FIRST = 8;

export default function SinceLastLooked() {
   const [look, setLook] = useState(() => takeLook());
   const [events, setEvents] = useState<AdminHistoryEvent[] | null>(null);
   const [failed, setFailed] = useState(false);
   const [all, setAll] = useState(false);

   const load = useCallback(async () => {
      try {
         const recent = await getRecentStateChanges(LIMIT);
         // There is always older history, so nothing at all means the reads failed, not a quiet day.
         setFailed(!recent.length);
         if (recent.length) setEvents(recent);
      } catch {
         setFailed(true);
      }
   }, []);
   useEffect(() => {
      void load();
   }, [load]);
   useAdminLiveReload(['users', 'loans', 'loan_access_requests', 'admin_audit_logs', 'account_status_audit_logs'], load);
   // Leaving Home, or this browser tab, ends the look; coming back after a break lists from that moment.
   useEffect(() => {
      const onVisibility = () => {
         if (document.visibilityState === 'hidden') endLook(look);
         else setLook(takeLook());
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => document.removeEventListener('visibilitychange', onVisibility);
   }, [look]);
   const lookRef = useRef(look);
   lookRef.current = look;
   useEffect(() => () => endLook(lookRef.current), []);

   const fresh = (events ?? []).filter((event) => Date.parse(event.at) > look.since);
   const shown = all ? fresh : fresh.slice(0, FIRST);
   const trail = { label: 'Since you last looked', ids: fresh.map((event) => event.userId) };
   return (
      <Panel
         aside={fresh.length ? <Pill tone="neutral">{fresh.length >= LIMIT ? `${LIMIT}+` : fresh.length}</Pill> : null}
         title={
            <>
               <BentoIcon inline name="look" size={24} />
               Since you last looked
            </>
         }
      >
         {failed ? <p className="text-sm text-red-300">Couldn&apos;t load what changed. Reload the page to try again.</p> : null}
         {!events && !failed ? <p className="text-sm text-[#a89bb8]">Loading…</p> : null}
         {events && !fresh.length && !failed ? (
            <p className="text-sm text-[#a89bb8]">No changes since {bkkDateTime(new Date(look.since).toISOString())}.</p>
         ) : null}
         {shown.length ? (
            <ul>
               {shown.map((event) => (
                  <li
                     className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#2a1453] py-2.5 text-sm first:border-t-0 first:pt-0 last:pb-0"
                     key={event.key}
                  >
                     {event.status ? <AdminStatusBadge status={event.status} /> : null}
                     {event.userId ? (
                        <PersonLink className="font-bold text-white underline-offset-4 hover:underline" trail={trail} userId={event.userId}>
                           {event.name || (event.username ? `@${event.username}` : 'Open person')}
                        </PersonLink>
                     ) : null}
                     <span className="min-w-0 text-white">{event.label}</span>
                     {event.detail ? <span className="text-[#a89bb8]">{event.detail}</span> : null}
                     <span className="ml-auto text-xs text-[#a89bb8]">
                        {event.actorName ? `by ${event.actorName} · ` : ''}
                        <time dateTime={event.at}>{bkkDateTime(event.at)}</time>
                     </span>
                  </li>
               ))}
            </ul>
         ) : null}
         {fresh.length > shown.length ? (
            <button className="mt-3 text-xs font-bold text-[#b99cff] underline" onClick={() => setAll(true)} type="button">
               Show all {fresh.length}
            </button>
         ) : null}
      </Panel>
   );
}
