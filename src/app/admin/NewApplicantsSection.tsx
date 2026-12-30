'use client';

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Link, useSearchParams } from 'react-router-dom';

import { PageIcon } from '@/app/admin/PageIcon';
import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { draftAsk, loadWaiting, notClosedYet, runMoves, type SortMove, type SortResult } from '@/app/admin/applicantSorting';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import { useCallFaces } from '@/app/admin/CallFaces';
import { bangkokToday, clock, dayBefore, dayLabel, isDay, loadApplicants } from '@/app/admin/newApplicants';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { useNotSeen } from '@/app/admin/spendingSeen';
import { useCleanForLoan } from '@/app/admin/useCleanForLoan';

import { type Applicant, type ApplicantsPage, countLine, GROUPS } from '../../../supabase/functions/_shared/newApplicantsList';

// Approvals → New applicants (/admin/new-applicants?day=2026-12-24): everyone new on one Bangkok day, best first, with
// what is good and what to watch. ?view=sort: everyone who waits for a yes or no, dragged into Approve or Reject.
// Never recorded: names, pay and papers.

const SortBoard = lazy(() => import('@/app/admin/sortBoard/SortBoard'));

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

function Person({ a, face, trail }: { a: Applicant; face?: AdminCallFace; trail: PersonLinkTrail }) {
   const says = [a.earns, a.loanFor ? `loan for: ${a.loanFor}` : null].filter(Boolean).join(' · ');
   return (
      <li className="bento-box" data-testid="applicant" data-tone={a.group === 'no' || a.group === 'started' ? 'white' : undefined}>
         <div className="flex items-start gap-3">
            {a.place ? (
               <span className="bento-num w-8 shrink-0 pt-1 text-center text-3xl" aria-label={`Place ${a.place}`}>
                  {a.place}
               </span>
            ) : null}
            <BentoPhoto className="h-14 w-14" face={face} name={a.name} trail={trail} userId={a.userId} />
            <div className="min-w-0 flex-1">
               <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <h3 className="min-w-0 text-xl">
                     <PersonLink className="break-words text-inherit no-underline hover:underline" trail={trail} userId={a.userId}>
                        {a.name}
                     </PersonLink>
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
         {a.page ? (
            <div className="min-w-0 break-words">
               <p>
                  <b>We asked:</b> {a.page.asked}
               </p>
               {a.page.answer ? (
                  <p>
                     <b>They answered:</b> {a.page.answer}
                  </p>
               ) : null}
            </div>
         ) : null}
         {a.asked ? (
            <p className="mt-3 break-words">
               <b>Asked on Messenger:</b> {a.asked}
            </p>
         ) : null}
         <div className="mt-2 flex flex-wrap items-center gap-x-5">
            {a.screenId && a.appliedAt ? (
               <Link className="bento-link" to={`/admin/pre-screening?screen=${a.screenId}`}>
                  Open their answers
               </Link>
            ) : null}
            <PersonLink className="bento-link" trail={trail} userId={a.userId}>
               Open the person
            </PersonLink>
            <span className="bento-dim">{a.appliedAt ? `Sent at ${clock(a.appliedAt)}` : `Signed up at ${clock(a.signedUpAt)}`}</span>
         </div>
      </li>
   );
}

/** Nothing to judge yet: names in one box. */
function OnlySignedUp({ people, trail }: { people: Applicant[]; trail: PersonLinkTrail }) {
   return (
      <ul className="bento-box grid gap-x-6 gap-y-1 sm:grid-cols-2" data-tone="white">
         {people.map((a) => (
            <li className="min-w-0" key={a.userId}>
               <PersonLink className="bento-link max-w-full" trail={trail} userId={a.userId}>
                  <span className="min-w-0 break-words">{a.name}</span>
               </PersonLink>
               <span className="bento-dim -mt-2 block break-words pb-2">
                  {[clock(a.signedUpAt), a.messenger ? 'on Messenger' : 'not on Messenger', ...a.good, ...a.bad].join(' · ')}
               </span>
            </li>
         ))}
      </ul>
   );
}

/** Everyone who waits for a yes or no, whatever day they finished. */
function SortView({
   people,
   failed,
   onDecided,
   onReload,
   onBack
}: {
   people: Applicant[] | null;
   failed: string | null;
   /** They got their yes or no: off the board at once, then the list loads again. */
   onDecided: (userIds: string[]) => void;
   onReload: () => void;
   onBack: () => void;
}) {
   const faces = useCallFaces((people ?? []).map((a) => a.userId));
   const clean = useCleanForLoan((people ?? []).filter((a) => a.screenId).map((a) => a.userId));
   const notSeen = useNotSeen((people ?? []).filter((a) => a.screenId).map((a) => a.userId));
   const [stillOpen, setStillOpen] = useState<string[]>([]);
   const [lowestFirst, setLowestFirst] = useState(false);
   const decided = useRef<string[]>([]);
   const shown = useMemo(() => (lowestFirst ? [...(people ?? [])].reverse() : (people ?? [])), [people, lowestFirst]);
   const confirm = useCallback(async (moves: SortMove[], onResult: (r: SortResult) => void) => {
      const results = await runMoves(moves, onResult);
      const done = new Set(results.filter((r) => r.ok).map((r) => r.userId));
      // Someone who was asked stays on the board: they still wait for a yes or no.
      decided.current = moves.filter((m) => m.side !== 'ask' && done.has(m.userId)).map((m) => m.userId);
      // The account is closed by the server a few seconds after a no is saved: look once that it was.
      window.setTimeout(() => {
         notClosedYet(moves.filter((m) => done.has(m.userId)))
            .then(setStillOpen)
            .catch(() => undefined);
      }, 25_000);
      return results;
   }, []);
   const loading = (
      <p className="bento-dim mt-5" role="status">
         Loading…
      </p>
   );
   return (
      <>
         <button className="bento-link" onClick={onBack} type="button">
            Back to the days
         </button>
         <h1>Approve for call or loan, ask or reject</h1>
         {stillOpen.length ? (
            <p className="mt-3 font-bold text-[#b60413]" role="alert">
               You said no, but the account is not closed yet: {stillOpen.join(', ')}. Open the person to check.
            </p>
         ) : null}
         {failed ? (
            <div className="mt-4" role="alert">
               <p className="font-bold text-[#b60413]">{failed}</p>
               <button className="bento-btn mt-2" onClick={onReload} type="button">
                  Try again
               </button>
            </div>
         ) : null}
         {people ? (
            <>
               {people.length > 1 ? (
                  <div aria-label="Order" className="mb-4 mt-3 flex flex-wrap gap-2" role="group">
                     <button aria-pressed={!lowestFirst} className="bento-chip" onClick={() => setLowestFirst(false)} type="button">
                        Best first
                     </button>
                     <button aria-pressed={lowestFirst} className="bento-chip" onClick={() => setLowestFirst(true)} type="button">
                        Lowest first
                     </button>
                  </div>
               ) : null}
               <Suspense fallback={loading}>
                  <SortBoard
                     clean={clean}
                     faces={faces}
                     notSeen={notSeen}
                     onConfirm={confirm}
                     onDone={() => onDecided(decided.current)}
                     onDraft={draftAsk}
                     people={shown}
                  />
               </Suspense>
            </>
         ) : failed ? null : (
            loading
         )}
      </>
   );
}

export default function NewApplicantsSection() {
   const [params, setParams] = useSearchParams();
   const sorting = params.get('view') === 'sort';
   const [waiting, setWaiting] = useState<Applicant[] | null>(null);
   const [waitingFailed, setWaitingFailed] = useState<string | null>(null);
   const [waitingRound, setWaitingRound] = useState(0);
   useEffect(() => {
      let cancelled = false;
      setWaitingFailed(null);
      loadWaiting()
         .then((next) => !cancelled && setWaiting(next))
         .catch((error: unknown) => !cancelled && setWaitingFailed(error instanceof Error ? error.message : 'That did not work.'));
      return () => {
         cancelled = true;
      };
   }, [waitingRound]);
   // The old list stays while the new one loads, so names already moved keep their side.
   const reloadWaiting = useCallback(() => setWaitingRound((n) => n + 1), []);
   const dropDecided = useCallback(
      (ids: string[]) => {
         setWaiting((old) => old && old.filter((a) => !ids.includes(a.userId)));
         reloadWaiting();
      },
      [reloadWaiting]
   );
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
   // The people as the page shows them: group after group.
   const trail: PersonLinkTrail = {
      label: 'New applicants',
      ids: GROUPS.flatMap((group) => list.filter((a) => a.group === group.id).map((a) => a.userId))
   };
   const faces = useCallFaces(list.filter((a) => a.group !== 'signed_up').map((a) => a.userId));
   // The day buttons stay while another day loads. Today, and the day asked for, always have one.
   const counts = new Map((got?.days ?? []).map((d) => [d.day, d.people]));
   const days = [...new Set([today, day, ...counts.keys()])].sort().reverse();

   if (sorting)
      return (
         <section className="bento ph-no-capture mx-auto max-w-[1100px]" data-clarity-mask="true" data-testid="sort-applicants">
            <SortView
               failed={waitingFailed}
               onBack={() => {
                  // The day list shows what was just decided.
                  setRound((n) => n + 1);
                  setParams({}, { replace: true });
               }}
               onDecided={dropDecided}
               onReload={reloadWaiting}
               people={waiting}
            />
         </section>
      );

   return (
      <section className="bento ph-no-capture mx-auto max-w-[900px]" data-clarity-mask="true" data-testid="new-applicants">
         <h1><PageIcon tab="new-applicants" />New applicants</h1>
         <p className="mt-2 max-w-[62ch]">
            Everyone new on this day, best first. The order is how much is proven so far, not a guess about who pays back. Lines that start
            with &ldquo;AI&rdquo; are what the AI saw: check them.
         </p>
         {waiting?.length ? (
            <div className="bento-tray mt-4">
               <div className="bento-box flex flex-wrap items-center justify-between gap-3" data-tone="butter">
                  <p className="min-w-0">
                     <b>
                        {waiting.length} {waiting.length === 1 ? 'person waits' : 'people wait'} for your yes or no,
                     </b>{' '}
                     from all days.
                  </p>
                  <button
                     className="bento-btn"
                     data-kind="ink"
                     data-testid="open-sort"
                     onClick={() => setParams({ view: 'sort' })}
                     type="button"
                  >
                     Approve for call or loan, ask or reject
                  </button>
               </div>
            </div>
         ) : null}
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
                     <button
                        className="bento-btn mt-3"
                        onClick={() => setParams({ day: dayBefore(today) }, { replace: true })}
                        type="button"
                     >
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
                              <OnlySignedUp people={people} trail={trail} />
                           ) : (
                              <ol className="space-y-3">
                                 {people.map((a) => (
                                    <Person a={a} face={faces[a.userId]} key={a.userId} trail={trail} />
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
