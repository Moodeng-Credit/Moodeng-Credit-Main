'use client';

import { useMemo } from 'react';

import { CircleCheck, CircleX } from 'lucide-react';
import { Link } from 'react-router-dom';

import { BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import { type CallSheet, requestCall } from '@/app/admin/requestCall';
import { bkk } from '@/app/admin/requestPipeline';
import type { DossierLoad } from '@/app/admin/requestWalkModel';
import type { Tone } from '@/app/admin/user/pageParts';

// The video call of one opened request: did they come, what the host wrote, and the answers on the call sheet.

const TONE: Record<Tone, BentoTone> = { good: 'good', warn: 'warn', bad: 'bad', default: 'plain' };

function Sheet({ sheet, older }: { sheet: CallSheet; older: boolean }) {
   return (
      <div className={older ? 'bento-older' : 'mt-3'}>
         {older ? <p className="bento-label mb-2">Earlier call, {bkk(sheet.at)}</p> : null}
         {sheet.flags ? (
            <div className="mb-3">
               <BentoState tone="bad">Red flags</BentoState>
               <p className="mt-0.5 whitespace-pre-line break-words">{sheet.flags}</p>
            </div>
         ) : null}
         {sheet.notes ? (
            <div className="mb-3">
               <p className="bento-label">Notes{sheet.by ? ` from ${sheet.by}` : ''}</p>
               <p className="mt-0.5 max-w-[70ch] whitespace-pre-line break-words">{sheet.notes}</p>
            </div>
         ) : null}
         <dl className="bento-facts">
            {sheet.score != null ? (
               <div>
                  <dt>Lend to them?</dt>
                  <dd>
                     <b>{sheet.score} of 5</b>
                  </dd>
               </div>
            ) : null}
            {sheet.facts.map((f) => (
               <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>
                     {f.href ? (
                        <a className="bento-link max-w-full" href={f.href} rel="noreferrer noopener" target="_blank">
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
            <ul className="mt-3 grid gap-1.5">
               {sheet.ticks.map((t) => (
                  <li key={t.label} className="bento-check" data-mark={t.yes ? 'yes' : 'ask'}>
                     {t.yes ? <CircleCheck aria-hidden strokeWidth={2.4} /> : <CircleX aria-hidden strokeWidth={2.4} />}
                     <span>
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

type Props = { userId: string; d: DossierLoad; again: () => void; now: number };

export default function RequestCallInfo({ userId, d, again, now }: Props) {
   const call = useMemo(() => (d ? requestCall(d, now) : null), [d, now]);
   return (
      <>
         <div className="flex flex-wrap items-center justify-between gap-2">
            <h3>Call</h3>
            {call ? <BentoState tone={TONE[call.status.tone]}>{call.status.words}</BentoState> : null}
         </div>
         {d === undefined ? (
            <div aria-busy="true" aria-label="Loading the call" className="mt-3 grid gap-2">
               <span className="bento-wait h-5 w-3/4" />
               <span className="bento-wait h-5 w-1/2" />
            </div>
         ) : !call ? (
            <div role="alert" className="mt-2">
               <BentoState tone="bad">Could not load the call.</BentoState>{' '}
               <button type="button" onClick={again} className="bento-link">
                  Try again
               </button>
            </div>
         ) : (
            <>
               {call.detail ? <p className="bento-dim mt-1">{call.detail}</p> : null}
               {call.sheets.map((s, i) => (
                  <Sheet key={`${s.at}|${i}`} sheet={s} older={i > 0} />
               ))}
               {!call.sheets.length ? <p className="bento-dim mt-2">Nobody filled in a call sheet.</p> : null}
               <Link to={`/admin/calls?sheet=${userId}`} className="bento-link mt-2">
                  Open the call sheet
               </Link>
            </>
         )}
      </>
   );
}
