'use client';

import { useEffect, useState } from 'react';

import { type Applicant, type ApplicantsPage, countLine, GROUPS } from '../../../supabase/functions/_shared/newApplicantsList';
import { Link, useSearchParams } from 'react-router-dom';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import { useCallFaces } from '@/app/admin/CallFaces';
import { bangkokToday, clock, dayBefore, dayLabel, isDay, loadApplicants } from '@/app/admin/newApplicants';

// Approvals → New applicants (/admin/new-applicants?day=2026-12-24): everyone new on one Bangkok day, best first, with
// what is good and what to watch. Never recorded: names, pay and papers.

const personUrl = (a: Applicant) => `/admin/user/${a.userId}`;

function Notes({ title, tone, notes }: { title: string; tone: 'good' | 'warn'; notes: string[] }) {
   if (!notes.length) return null;
   return (
      <div className="min-w-0">
         <BentoState tone={tone}>{title}</BentoState>
         <ul className="mt-1 list-disc space-y-1 pl-5">
            {notes.map((note) => (
               <li className="break-words" key={note}>
                  {note}
               </li>
            ))}
         </ul>
      </div>
   );
}

function Person({ a, face }: { a: Applicant; face?: AdminCallFace }) {
   const says = [a.earns, a.loanFor ? `loan for: ${a.loanFor}` : null].filter(Boolean).join(' · ');
   return (
      <li className="bento-box" data-testid="applicant" data-tone={a.group === 'no' || a.group === 'started' ? 'white' : undefined}>
         <div className="flex items-start gap-3">
            {a.place ? (
               <span className="bento-num w-8 shrink-0 pt-1 text-center text-3xl" aria-label={`Place ${a.place}`}>
                  {a.place}
               </span>
            ) : null}
            <BentoPhoto className="h-14 w-14" face={face} name={a.name} />
            <div className="min-w-0 flex-1">
               <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <h3 className="min-w-0 text-xl">
                     <Link className="break-words text-inherit no-underline hover:underline" to={personUrl(a)}>
                        {a.name}
                     </Link>
                  </h3>
                  <BentoState pill tone={a.standing.tone}>
                     {a.standing.text}
                  </BentoState>
               </div>
               {a.job ? <p className="mt-1 break-words">{a.job}</p> : null}
               {says ? <p className="bento-dim break-words">{says.charAt(0).toUpperCase() + says.slice(1)}</p> : null}
            </div>
         </div>
         {a.good.length || a.bad.length ? (
            <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
               <Notes notes={a.good} title="Good" tone="good" />
               <Notes notes={a.bad} title="Watch out" tone="warn" />
            </div>
         ) : null}
         {a.asked ? (
            <p className="mt-3 break-words">
               <b>We asked them:</b> {a.asked}
            </p>
         ) : null}
         <div className="mt-2 flex flex-wrap items-center gap-x-5">
            {a.screenId && a.appliedAt ? (
               <Link className="bento-link" to={`/admin/pre-screening?screen=${a.screenId}`}>
                  Open their answers
               </Link>
            ) : null}
            <Link className="bento-link" to={personUrl(a)}>
               Open the person
            </Link>
            <span className="bento-dim">{a.appliedAt ? `Sent at ${clock(a.appliedAt)}` : `Signed up at ${clock(a.signedUpAt)}`}</span>
         </div>
      </li>
   );
}

/** Nothing to judge yet: names in one box. */
function OnlySignedUp({ people }: { people: Applicant[] }) {
   return (
      <ul className="bento-box grid gap-x-6 gap-y-1 sm:grid-cols-2" data-tone="white">
         {people.map((a) => (
            <li className="min-w-0" key={a.userId}>
               <Link className="bento-link max-w-full" to={personUrl(a)}>
                  <span className="min-w-0 break-words">{a.name}</span>
               </Link>
               <span className="bento-dim -mt-2 block break-words pb-2">
                  {[clock(a.signedUpAt), a.messenger ? 'on Messenger' : 'not on Messenger', ...a.good, ...a.bad].join(' · ')}
               </span>
            </li>
         ))}
      </ul>
   );
}

export default function NewApplicantsSection() {
   const [params, setParams] = useSearchParams();
   const today = bangkokToday();
   const asked = params.get('day');
   const day = isDay(asked) ? asked : today;
   const [got, setGot] = useState<ApplicantsPage | null>(null);
   const [failed, setFailed] = useState<string | null>(null);
   const [round, setRound] = useState(0);

   useEffect(() => {
      let cancelled = false;
      setFailed(null);
      loadApplicants(day)
         .then((next) => !cancelled && setGot(next))
         .catch((error: unknown) => !cancelled && setFailed(error instanceof Error ? error.message : 'That did not work.'));
      return () => {
         cancelled = true;
      };
   }, [day, round]);

   const ready = got?.day === day ? got : null;
   const list = ready?.people ?? [];
   const faces = useCallFaces(list.filter((a) => a.group !== 'signed_up').map((a) => a.userId));
   // The day buttons stay while another day loads. Today, and the day asked for, always have one.
   const counts = new Map((got?.days ?? []).map((d) => [d.day, d.people]));
   const days = [...new Set([today, day, ...counts.keys()])].sort().reverse();

   return (
      <section className="bento ph-no-capture mx-auto max-w-[900px]" data-clarity-mask="true" data-testid="new-applicants">
         <h1>New applicants</h1>
         <p className="mt-2 max-w-[62ch]">
            Everyone new on this day, best first. The order is how much is proven so far, not a guess about who pays back. Lines that start with
            &ldquo;AI&rdquo; are what the AI saw: check them.
         </p>
         <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-2" role="group" aria-label="Day">
            {days.map((d) => (
               <button
                  aria-pressed={d === day}
                  className="bento-chip"
                  key={d}
                  onClick={() => setParams(d === today ? {} : { day: d }, { replace: true })}
                  type="button"
               >
                  {dayLabel(d, today)} {got ? <b>{counts.get(d) ?? 0}</b> : null}
               </button>
            ))}
         </div>
         {failed ? (
            <div className="mt-4" role="alert">
               <p className="font-bold text-[#b60413]">{failed}</p>
               <button className="bento-btn mt-2" onClick={() => setRound((n) => n + 1)} type="button">
                  Try again
               </button>
            </div>
         ) : !ready ? (
            <p className="bento-dim mt-5" role="status">
               Loading…
            </p>
         ) : !list.length ? (
            <div className="bento-tray mt-4">
               <div className="bento-box">
                  <p>{day === today ? 'Nobody new yet today.' : 'Nobody new on this day.'}</p>
                  {day === today ? (
                     <button className="bento-btn mt-3" onClick={() => setParams({ day: dayBefore(today) }, { replace: true })} type="button">
                        See yesterday
                     </button>
                  ) : null}
               </div>
            </div>
         ) : (
            <>
               <p className="mt-3 font-bold" data-testid="applicants-count">
                  {countLine(list)}
               </p>
               {GROUPS.map((group) => {
                  const people = list.filter((a) => a.group === group.id);
                  if (!people.length) return null;
                  return (
                     <div className="mt-6" key={group.id}>
                        <h2 className="text-2xl">
                           {group.title} <span className="text-[color:var(--bento-purple)]">{people.length}</span>
                        </h2>
                        <p className="bento-dim mt-1">{group.about}</p>
                        <div className="bento-tray mt-3">
                           {group.id === 'signed_up' ? (
                              <OnlySignedUp people={people} />
                           ) : (
                              <ol className="space-y-3">
                                 {people.map((a) => (
                                    <Person a={a} face={faces[a.userId]} key={a.userId} />
                                 ))}
                              </ol>
                           )}
                        </div>
                     </div>
                  );
               })}
            </>
         )}
      </section>
   );
}
