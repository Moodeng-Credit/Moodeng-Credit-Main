'use client';

import { useMemo } from 'react';

import { Ban, Check, ClipboardList } from 'lucide-react';
import { Link } from 'react-router-dom';

import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/calls.css';
import { useCallFaces } from '@/app/admin/CallFaces';
import { AFTER_GROUPS, type AfterCallPerson, callWords, decisionRow, placeWords, yesWords } from '@/app/admin/calls/afterCall';
import { actionWords, personName } from '@/app/admin/calls/callWords';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import PersonLink from '@/app/admin/trail/PersonLink';
import type { CallAction, CallNotice } from '@/app/admin/useCallDecisions';

// Calls → After the call: who waits for our yes or no, who has a yes but misses something, who waits for money. The yes
// carries the name and the time of who pressed it. One list, so nobody has to ask in the chat who approved whom.

const GROUP_ICON: Record<AfterCallPerson['group'], BentoIconName> = { decide: 'question', missing: 'hourglass', money: 'loan' };

interface Props {
   people: AfterCallPerson[] | null;
   error: string | null;
   now: number;
   /** The Calls list: somebody who is still on it brings their open request along. */
   rows: AdminCallApprovalRow[] | null;
   busyId: string | null;
   notice: CallNotice | null;
   actionsFor: (row: AdminCallApprovalRow) => CallAction[];
   /** Why they cannot get the yes yet (the account they spend from is not seen), or null. */
   heldWords?: (row: AdminCallApprovalRow) => string | null;
   onOpenSheet: (row: AdminCallApprovalRow) => void;
}

export default function AfterCallSection({ people, error, now, rows, busyId, notice, actionsFor, heldWords, onOpenSheet }: Props) {
   const ids = useMemo(() => (people ?? []).map((p) => p.id), [people]);
   const faces = useCallFaces(ids);
   const trail = { label: 'After the call', ids };

   const person = (p: AfterCallPerson) => {
      const row = decisionRow(
         p,
         rows?.find((r) => r.userId === p.id)
      );
      const name = personName(row);
      const yes = yesWords(p, now);
      const place = placeWords(p, now);
      const waits = p.group === 'decide';
      const held = waits ? heldWords?.(row) : null;
      return (
         <li className="calls-row" data-after={p.group} data-tone={waits ? 'butter' : undefined} key={p.id}>
            <div className="calls-row-line">
               <BentoPhoto className="calls-row-photo" face={faces[p.id]} name={name} trail={trail} userId={p.id} />
               <span className="calls-row-who">
                  <span className="calls-row-name">
                     <PersonLink className="calls-name" trail={trail} userId={p.id}>
                        {name}
                     </PersonLink>
                  </span>
                  <span className="calls-row-sub">{callWords(p, now)}</span>
               </span>
               <span className="calls-row-acts">
                  {waits ? (
                     <button className="bento-btn" onClick={() => onOpenSheet(row)} type="button">
                        <ClipboardList aria-hidden className="size-[18px]" strokeWidth={2.4} />
                        Call sheet{p.score ? `, ${p.score} of 5` : ''}
                     </button>
                  ) : p.loan ? (
                     <Link className="bento-btn" to={`/admin/requests?user=${p.id}`}>
                        Open request
                     </Link>
                  ) : (
                     <PersonLink className="bento-btn" trail={trail} userId={p.id}>
                        Full profile
                     </PersonLink>
                  )}
               </span>
            </div>
            <div className="calls-after-facts">
               {yes ? <BentoState tone="good">{yes}</BentoState> : null}
               <BentoState tone={place.tone}>{place.text}</BentoState>
            </div>
            {waits ? (
               <div aria-label={`Yes or no for ${name}`} className="calls-row-decide" role="group">
                  {actionsFor(row).map((a) => {
                     const Icon = a.key === 'reject' ? Ban : Check;
                     return (
                        <button
                           className="bento-btn"
                           data-kind={a.tone === 'main' ? 'ink' : a.tone === 'bad' ? 'bad' : undefined}
                           disabled={busyId === p.id || a.locked}
                           key={a.key}
                           onClick={() => void a.run()}
                           type="button"
                        >
                           <Icon aria-hidden className="size-[18px]" strokeWidth={2.6} />
                           {actionWords(a)}
                        </button>
                     );
                  })}
                  {held ? <p className="calls-held">{held}</p> : null}
               </div>
            ) : null}
         </li>
      );
   };

   return (
      <div className="calls-lists">
         {notice ? (
            <p className="bento-notice" role="status">
               <BentoState tone={notice.ok ? 'good' : 'warn'}>{notice.text}</BentoState>
            </p>
         ) : null}
         {error ? (
            <p className="bento-notice" role="alert">
               <BentoState tone="bad">Could not load the list. It tries again by itself. ({error})</BentoState>
            </p>
         ) : null}
         {!people && !error ? (
            <div aria-busy="true" className="bento-tray calls-wait" role="status">
               <div className="bento-box" data-tone="white">
                  <BentoIcon name="phone" size={56} />
                  <p>Loading the list…</p>
               </div>
            </div>
         ) : null}
         {people
            ? AFTER_GROUPS.map((group) => {
                 const list = people.filter((p) => p.group === group.id);
                 return (
                    <section aria-label={group.title} className="bento-tray calls-group" key={group.id}>
                       <h2 className="calls-group-title calls-after-title">
                          <BentoIcon name={GROUP_ICON[group.id]} size={28} />
                          <b>
                             {group.title} <span>{list.length}</span>
                          </b>
                       </h2>
                       {list.length ? <ul>{list.map(person)}</ul> : <p className="calls-after-none">{group.none}</p>}
                    </section>
                 );
              })
            : null}
      </div>
   );
}
