'use client';

import { useCallback, useEffect, useState } from 'react';

import { RefreshCw } from 'lucide-react';

import { type AdminCallBrief, getAdminCallBrief } from '@/app/admin/adminSupabase';
import CallOpenItems from '@/app/admin/CallOpenItems';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { bkkDateTime } from '@/app/admin/user/userDossierModel';

// The call brief: what we already know about the borrower, as lines the host can say back to confirm
// ("So you're an admin assistant, paid end of month — right?"), plus what to ask and what to watch.
// Written by AI from their profile, pre-screening, bot chat and proof of income; saved per person.

interface CallBriefCardProps {
   userId: string;
   // true: write one if there isn't one yet. false: show a saved one, else a button to write it.
   auto?: boolean;
   // White call-sheet look instead of the dark admin look.
   light?: boolean;
   /** When they last borrowed or sent a paper: a brief written before that says so. */
   newestDataAt?: string | null;
}

export default function CallBriefCard({ userId, auto = true, light = false, newestDataAt = null }: CallBriefCardProps) {
   const [brief, setBrief] = useState<AdminCallBrief | null>(null);
   const [writtenAt, setWrittenAt] = useState('');
   const [state, setState] = useState<'loading' | 'ready' | 'none' | 'error'>('loading');
   const [error, setError] = useState('');

   const run = useCallback(
      async (mode: 'make' | 'peek' | 'refresh') => {
         setState('loading');
         try {
            const result = await getAdminCallBrief(userId, mode);
            setBrief(result?.brief ?? null);
            setWrittenAt(result?.createdAt ?? '');
            setState(result ? 'ready' : 'none');
         } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not write the brief.');
            setState('error');
         }
      },
      [userId]
   );

   useEffect(() => {
      setBrief(null);
      void run(auto ? 'make' : 'peek');
   }, [run, auto]);

   const tone = light
      ? { box: 'border-[#e6e0f2] bg-white p-5', text: 'text-[#231b36]', dim: 'text-[#6b6280]', link: 'text-[#5b3fd6]' }
      : {
           box: 'border-[color:var(--ct-line2,#2a1453)] bg-[var(--ct-card,#1c0a3a)] p-5',
           text: 'text-[color:var(--ct-ink,#fff)]',
           dim: 'text-[color:var(--ct-dim,#a89bb8)]',
           link: 'text-[color:var(--ct-soft-ink,#c9a7ff)]'
        };
   const button = `inline-flex items-center gap-1.5 rounded text-[13px] font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7] ${tone.link}`;

   const list = (title: string, items: string[]) =>
      items.length ? (
         <div>
            <h3 className={`text-sm font-bold ${tone.text}`}>{title}</h3>
            <ul className="mt-1 space-y-1.5">
               {items.map((item) => (
                  <li key={item} className={`flex gap-2.5 text-[15px] leading-snug ${tone.text}`}>
                     <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-current opacity-40" />
                     <span>{item}</span>
                  </li>
               ))}
            </ul>
         </div>
      ) : null;

   return (
      <section className={`rounded-2xl border ${tone.box}`}>
         <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={`text-lg font-bold ${tone.text}`}>
               <BentoIcon inline name="brief" size={26} />
               Call brief
            </h2>
            {state === 'ready' ? (
               <button type="button" onClick={() => void run('refresh')} className={button} title="Write it again from the latest info">
                  <RefreshCw aria-hidden="true" className="size-3.5" /> New brief
               </button>
            ) : null}
         </div>
         {state === 'ready' && brief?.headline ? <p className={`mt-0.5 text-[15px] font-medium ${tone.text}`}>{brief.headline}</p> : null}
         {state === 'ready' && writtenAt ? (
            <p className={`mt-0.5 text-[13px] ${tone.dim}`} data-testid="call-brief-written">
               Written by AI {bkkDateTime(writtenAt)}
               {newestDataAt && Date.parse(newestDataAt) > Date.parse(writtenAt)
                  ? '. Older than their latest loan or paper: press New brief first.'
                  : ''}
            </p>
         ) : null}
         {state === 'loading' ? <p className={`mt-2 text-sm ${tone.dim}`}>Reading what they told us…</p> : null}
         {state === 'none' ? (
            <button type="button" onClick={() => void run('make')} className={`mt-2 ${button}`}>
               Write a call brief
            </button>
         ) : null}
         {state === 'error' ? (
            <p className={`mt-2 text-sm ${tone.dim}`}>
               Couldn’t write the brief ({error}).{' '}
               <button type="button" onClick={() => void run('make')} className={button}>
                  Try again
               </button>
            </p>
         ) : null}
         {state === 'ready' && brief ? (
            <div className="mt-4 space-y-4">
               {list('Say this back to them', brief.say_back)}
               {list('Then ask', brief.ask)}
               {list('Keep in mind, do not say', brief.watch)}
            </div>
         ) : null}
         {/* Worked out in code from the evidence record at view time, next to the AI brief (not part of it). */}
         <CallOpenItems userId={userId} light={light} />
      </section>
   );
}
