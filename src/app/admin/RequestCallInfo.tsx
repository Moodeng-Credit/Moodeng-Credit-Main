'use client';

import { useEffect, useMemo, useState } from 'react';

import { Check, TriangleAlert, X } from 'lucide-react';
import { Link } from 'react-router-dom';

import { type CallSheet, requestCall } from '@/app/admin/requestCall';
import { bkk } from '@/app/admin/requestPipeline';
import { sharedDossier } from '@/app/admin/sharedLoads';
import { LINK, Pill } from '@/app/admin/user/pageParts';
import type { Dossier } from '@/app/admin/user/userDossierModel';

// The video call of one opened request: did they come, what the host wrote, and the answers on the call sheet.

function Sheet({ sheet, older }: { sheet: CallSheet; older: boolean }) {
   return (
      <div className={older ? 'mt-5 border-t border-[#2a1453] pt-4' : 'mt-3'}>
         {older ? <p className="mb-2 text-[13px] text-[#a89bb8]">Earlier call, {bkk(sheet.at)}</p> : null}
         {sheet.flags ? (
            <div className="mb-3 text-sm">
               <p className="flex items-center gap-1.5 font-semibold text-red-300">
                  <TriangleAlert aria-hidden className="size-4 shrink-0" /> Red flags
               </p>
               <p className="mt-0.5 whitespace-pre-line break-words text-white">{sheet.flags}</p>
            </div>
         ) : null}
         {sheet.notes ? (
            <div className="mb-3 text-sm">
               <p className="font-semibold text-white">Notes{sheet.by ? ` from ${sheet.by}` : ''}</p>
               <p className="mt-0.5 max-w-[70ch] whitespace-pre-line break-words leading-relaxed text-[#e8e0f2]">{sheet.notes}</p>
            </div>
         ) : null}
         <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
            {sheet.score != null ? (
               <>
                  <dt className="text-[#a89bb8]">Lend to them?</dt>
                  <dd className="font-semibold tabular-nums text-white">{sheet.score} of 5</dd>
               </>
            ) : null}
            {sheet.facts.map((f) => (
               <div key={f.label} className="contents">
                  <dt className="text-[#a89bb8]">{f.label}</dt>
                  <dd className="min-w-0 break-words text-white">
                     {f.href ? (
                        <a className={`${LINK} max-w-full !text-sm`} href={f.href} rel="noreferrer noopener" target="_blank">
                           <span className="truncate">{f.value.replace(/^https?:\/\/(www\.)?/i, '')}</span>
                        </a>
                     ) : (
                        f.value
                     )}
                  </dd>
               </div>
            ))}
         </dl>
         {sheet.ticks.length ? (
            <ul className="mt-3 space-y-1 text-sm">
               {sheet.ticks.map((t) => (
                  <li key={t.label} className="flex items-start gap-1.5">
                     {t.yes ? (
                        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                     ) : (
                        <X aria-hidden className="mt-0.5 size-4 shrink-0 text-[#a89bb8]" />
                     )}
                     <span className={t.yes ? 'text-[#cfc6dd]' : 'text-[#a89bb8]'}>
                        {t.label}
                        {t.yes ? '' : ': no'}
                     </span>
                  </li>
               ))}
            </ul>
         ) : null}
      </div>
   );
}

export default function RequestCallInfo({ userId, now }: { userId: string; now: number }) {
   // undefined = still reading; null = could not be read. Never shown as "no call".
   const [dossier, setDossier] = useState<Dossier | null | undefined>(undefined);
   const [turn, setTurn] = useState(0);
   useEffect(() => {
      let live = true;
      setDossier(undefined);
      sharedDossier(userId).then(
         (d) => live && setDossier(d ?? null),
         () => live && setDossier(null)
      );
      return () => {
         live = false;
      };
   }, [userId, turn]);
   const call = useMemo(() => (dossier ? requestCall(dossier, now) : null), [dossier, now]);

   return (
      <div className="ph-no-capture" data-clarity-mask="true">
         <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Call</h3>
            {call ? <Pill tone={call.status.tone}>{call.status.words}</Pill> : null}
         </div>
         {dossier === undefined ? (
            <div aria-busy="true" aria-label="Loading the call" className="mt-3 space-y-2">
               <div className="h-4 w-3/4 animate-pulse rounded bg-[#241044] motion-reduce:animate-none" />
               <div className="h-4 w-1/2 animate-pulse rounded bg-[#241044] motion-reduce:animate-none" />
            </div>
         ) : !call ? (
            <p role="alert" className="mt-2 text-sm text-red-300">
               Could not load the call.{' '}
               <button type="button" onClick={() => setTurn((t) => t + 1)} className="rounded font-semibold underline">
                  Try again
               </button>
            </p>
         ) : (
            <>
               {call.detail ? <p className="mt-1 text-[13px] text-[#a89bb8]">{call.detail}</p> : null}
               {call.sheets.map((s, i) => (
                  <Sheet key={`${s.at}|${i}`} sheet={s} older={i > 0} />
               ))}
               {!call.sheets.length ? <p className="mt-2 text-sm text-[#a89bb8]">Nobody filled in a call sheet.</p> : null}
               <Link to={`/admin/calls?sheet=${userId}`} className={`${LINK} mt-2 min-h-11 md:min-h-9`}>
                  Open the call sheet
               </Link>
            </>
         )}
      </div>
   );
}
