'use client';

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import { adminRequestApprove, listRequestPipeline, turnDownRequest } from '@/app/admin/adminSupabase';
import {
   bkk,
   howLong,
   isActive,
   isStale,
   money,
   type PipelineFacts,
   pipelineRow,
   type PipelineRow,
   sortRows,
   type Stage,
   stageCounts,
   STAGES,
   STEP_LABELS,
   type StepState,
   type Whose,
   WHOSE_WORDS
} from '@/app/admin/requestPipeline';
import { BUTTON } from '@/app/admin/user/pageParts';

// Dark classes only: the light admin look remaps them (scripts/gen-admin-figma-look.py).
const TRACK: Record<StepState, string> = {
   done: 'bg-[#a06bff]',
   now: 'bg-amber-500',
   todo: 'bg-[#3d1f6e]',
   skip: 'bg-[#3d1f6e]',
   bad: 'bg-red-500'
};
const STEP_TEXT: Record<StepState, string> = {
   done: 'text-[#cfc6dd]',
   now: 'text-amber-300 font-bold',
   todo: 'text-[#6f6385]',
   skip: 'text-[#6f6385]',
   bad: 'text-red-300 font-bold'
};
const WHOSE_TEXT: Record<Whose, string> = {
   us: 'text-red-300',
   borrower: 'text-amber-300',
   lenders: 'text-[#b99cff]',
   nobody: 'text-[#a89bb8]'
};
const TONE_TEXT = { bad: 'text-red-300', warn: 'text-amber-300', wait: 'text-[#b99cff]', good: 'text-emerald-300' } as const;

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

type Filter = 'active' | Stage;

type Props = {
   /** For tests and the look check: skip the database. */
   facts?: PipelineFacts[];
   now?: number;
   /** A sent request's own panel (review note, keep, flag, Remove), shown inside its open row. */
   renderRequest?: (loanId: string) => ReactNode;
   /** Tell the page which sent request is open, so its buttons act on that one. */
   onOpenRequest?: (loanId: string) => void;
};

/**
 * Every loan request in motion as a pipeline (George, 2026-12-18). Across the top: the stages in the order a request
 * moves, with how many are in each (tap one to show only those). Below: one row per person with the same six steps,
 * the step they're stuck on in amber, whose move it is and for how long. Our move first, oldest first. Tap a row to
 * open it: what happened, each paper, the proof link, and Approve / Remove / close the account.
 */
export default function RequestPipelineSection({ facts: given, now: givenNow, renderRequest, onOpenRequest }: Props) {
   const [facts, setFacts] = useState<PipelineFacts[]>(given ?? []);
   const [loading, setLoading] = useState(!given);
   const [error, setError] = useState<string | null>(null);
   const [filter, setFilter] = useState<Filter>('active');
   const [open, setOpen] = useState<string | null>(null);
   const [now, setNow] = useState(givenNow ?? Date.now());

   const load = useCallback(async () => {
      if (given) return;
      setLoading(true);
      try {
         setFacts(await listRequestPipeline(7));
         setNow(Date.now());
         setError(null);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setLoading(false);
      }
   }, [given]);

   useEffect(() => {
      void load();
   }, [load]);

   const rows = useMemo(() => sortRows(facts.map((f) => pipelineRow(f, now))), [facts, now]);
   const counts = useMemo(() => stageCounts(rows), [rows]);
   const active = rows.filter(isActive);
   const shown = filter === 'active' ? active : rows.filter((r) => r.stage === filter);
   const ourMove = active.filter((r) => r.whose === 'us').length;

   const toggle = (r: PipelineRow) => {
      const next = open === r.userId ? null : r.userId;
      setOpen(next);
      if (next && r.requestId) onOpenRequest?.(r.requestId);
   };

   const flow = STAGES.filter((s) => s.key !== 'removed' && s.key !== 'blocked');
   const exits = STAGES.filter((s) => s.key === 'removed' || s.key === 'blocked');

   return (
      <section className="mt-6 space-y-4">
         <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
               <h2 className="break-words text-2xl font-black sm:text-3xl">Loan requests</h2>
               <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                  Every request from started to funded. Amber is where each one is stuck.{' '}
                  {ourMove ? <b className="text-red-300">{ourMove} waiting on us.</b> : 'Nothing is waiting on us.'} Times are Bangkok.
               </p>
            </div>
            {given ? null : (
               <button
                  type="button"
                  onClick={() => void load()}
                  className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
               >
                  {loading ? 'Loading…' : 'Refresh'}
               </button>
            )}
         </div>

         {/* The pipeline: the stages in order, how many in each. */}
         <div className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-3">
            <div className="flex flex-wrap items-stretch gap-y-2">
               <StageButton
                  label="All in motion"
                  count={active.length}
                  selected={filter === 'active'}
                  onClick={() => setFilter('active')}
               />
               <span className="mx-2 w-px self-stretch bg-[#2a1453]" aria-hidden />
               {flow.map((s, i) => (
                  <Fragment key={s.key}>
                     {i > 0 ? (
                        <span className="hidden items-center px-1 text-[#6f6385] sm:flex" aria-hidden>
                           →
                        </span>
                     ) : null}
                     <StageButton
                        label={s.label}
                        hint={s.hint}
                        count={counts[s.key]}
                        selected={filter === s.key}
                        urgent={s.key === 'our_check' && counts[s.key] > 0}
                        onClick={() => setFilter(filter === s.key ? 'active' : s.key)}
                     />
                  </Fragment>
               ))}
               <span className="mx-2 w-px self-stretch bg-[#2a1453]" aria-hidden />
               {exits.map((s) => (
                  <StageButton
                     key={s.key}
                     label={s.label}
                     hint={s.hint}
                     count={counts[s.key]}
                     selected={filter === s.key}
                     onClick={() => setFilter(filter === s.key ? 'active' : s.key)}
                  />
               ))}
            </div>
         </div>

         {error ? <p className="text-sm font-bold text-red-300">{error}</p> : null}
         {!shown.length && !loading && !error ? <p className="text-base font-bold text-[#6f6385]">Nobody here.</p> : null}

         {shown.length ? (
            <div className="overflow-hidden rounded-2xl border border-[#2a1453] bg-[#1c0a3a]">
               {/* Column names, wide screens only. */}
               <div className="hidden grid-cols-[15rem_repeat(6,minmax(0,1fr))_8.5rem] gap-x-2 border-b border-[#2a1453] px-4 py-2 text-xs font-black uppercase tracking-wide text-[#a89bb8] lg:grid">
                  <span>Who</span>
                  {Object.values(STEP_LABELS).map((l) => (
                     <span key={l}>{l}</span>
                  ))}
                  <span>Whose move</span>
               </div>
               <ul>
                  {shown.map((r) => (
                     <li key={r.userId} className={`border-b border-[#2a1453] last:border-b-0 ${open === r.userId ? 'bg-[#241044]' : ''}`}>
                        <button
                           type="button"
                           onClick={() => toggle(r)}
                           aria-expanded={open === r.userId}
                           className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-2 px-4 py-3 text-left lg:grid-cols-[15rem_repeat(6,minmax(0,1fr))_8.5rem] lg:items-start"
                        >
                           <span className="order-1 min-w-0 lg:order-none">
                              <span className="block truncate text-base font-black text-white">{r.name}</span>
                              <span className="block text-sm font-bold text-[#e8e0f2]">
                                 {money(r.amount)}
                                 {r.repay ? <span className="font-medium text-[#a89bb8]"> → {money(r.repay)}</span> : null}
                              </span>
                              {r.reason ? <span className="block truncate text-xs text-[#a89bb8]">“{r.reason}”</span> : null}
                           </span>
                           {r.steps.map((s) => (
                              <span key={s.key} className="hidden min-w-0 lg:block">
                                 <span className={`block h-1.5 rounded-full ${TRACK[s.state]}`} />
                                 <span className={`mt-1.5 block break-words text-xs leading-snug ${STEP_TEXT[s.state]}`}>
                                    {s.words || ' '}
                                 </span>
                              </span>
                           ))}
                           {/* Narrow screens: the six steps as one bar, and the stuck step in words. */}
                           <span className="order-3 col-span-2 lg:hidden">
                              <span className="flex gap-1">
                                 {r.steps.map((s) => (
                                    <span
                                       key={s.key}
                                       className={`h-1.5 flex-1 rounded-full ${TRACK[s.state]}`}
                                       title={STEP_LABELS[s.key]}
                                    />
                                 ))}
                              </span>
                              <span className="mt-1.5 block text-xs text-[#cfc6dd]">
                                 {(() => {
                                    const now = r.steps.find((s) => s.state === 'bad') ?? r.steps.find((s) => s.state === 'now');
                                    return now ? (
                                       <>
                                          <b className={STEP_TEXT[now.state]}>{STEP_LABELS[now.key]}:</b> {now.words}
                                       </>
                                    ) : null;
                                 })()}
                              </span>
                           </span>
                           <span className="order-2 text-right text-sm lg:order-none lg:text-left">
                              <span className={`block font-black ${WHOSE_TEXT[r.whose]}`}>
                                 {r.whose === 'nobody' && r.stage === 'blocked' ? 'Closed' : WHOSE_WORDS[r.whose]}
                              </span>
                              {r.since ? (
                                 <span
                                    className={`block text-xs ${isStale(r.since, now) && isActive(r) ? 'font-bold text-amber-300' : 'text-[#a89bb8]'}`}
                                 >
                                    {isActive(r) ? `for ${howLong(r.since, now)}` : bkk(r.since)}
                                 </span>
                              ) : null}
                           </span>
                        </button>
                        {open === r.userId ? <OpenRow row={r} renderRequest={renderRequest} onChanged={load} /> : null}
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}
      </section>
   );
}

function StageButton({
   label,
   hint,
   count,
   selected,
   urgent,
   onClick
}: {
   label: string;
   hint?: string;
   count: number;
   selected: boolean;
   urgent?: boolean;
   onClick: () => void;
}) {
   return (
      <button
         type="button"
         title={hint}
         aria-pressed={selected}
         onClick={onClick}
         className={`rounded-xl px-3 py-1.5 text-left text-sm font-bold ${
            selected ? 'bg-[#a06bff] text-white' : count ? 'bg-[#241044] text-[#e8e0f2]' : 'text-[#6f6385]'
         }`}
      >
         {label} <span className={`ml-1 font-black ${selected ? 'text-white' : urgent ? 'text-red-300' : ''}`}>{count}</span>
      </button>
   );
}

function OpenRow({
   row,
   renderRequest,
   onChanged
}: {
   row: PipelineRow;
   renderRequest?: (loanId: string) => ReactNode;
   onChanged: () => Promise<void>;
}) {
   const [approving, setApproving] = useState(false);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [done, setDone] = useState<string | null>(null);
   const [failed, setFailed] = useState<string | null>(null);

   const approve = async () => {
      if (!row.approve || note.trim().length < 3) return;
      setBusy(true);
      setFailed(null);
      try {
         const r = await adminRequestApprove(row.userId, note.trim());
         const held = r.request?.hold;
         setDone(
            row.requestId
               ? held
                  ? `Approved, but it is still off the board (${held.replace(/_/g, ' ')}).`
                  : 'Approved. On the board now: fund it from there.'
               : `Approved. ${row.approve.after}`
         );
         setApproving(false);
         await onChanged();
      } catch (err) {
         setFailed(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };

   const close = async () => {
      if (
         !window.confirm(
            `Close ${row.name}'s account? They get the kind message ("Thank you… We can't offer you a loan") and can't send a new request. ` +
               `A loan they owe stays the same. Undo in Telegram: /reopen, then /approve.`
         )
      )
         return;
      setBusy(true);
      setFailed(null);
      try {
         const r = await turnDownRequest(row.userId);
         if (r.ok) setDone(r.summary);
         else setFailed(r.summary);
         await onChanged();
      } catch (err) {
         setFailed(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };

   return (
      <div className="space-y-4 px-4 pb-4">
         <p className="rounded-xl bg-[#1c0a3a] px-3 py-2 text-sm font-bold text-[#e8e0f2]">{row.headline}</p>

         <div className="grid gap-4 md:grid-cols-2">
            {row.papers.length ? (
               <div>
                  <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">Papers the form wants</p>
                  <ul className="mt-1.5 space-y-1">
                     {row.papers.map((p) => (
                        <li key={p.label} className="flex flex-wrap justify-between gap-x-3 text-sm">
                           <span className="font-bold text-[#e8e0f2]">{p.label}</span>
                           <span className={`font-bold ${TONE_TEXT[p.tone]}`}>{p.words}</span>
                        </li>
                     ))}
                  </ul>
               </div>
            ) : null}
            {row.checks.length ? (
               <div>
                  <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">What our checks found</p>
                  <ul className="mt-1.5 space-y-1.5">
                     {row.checks.map((c) => (
                        <li key={`${c.label}|${c.words}`} className="text-sm">
                           <span className="font-bold text-[#e8e0f2]">{c.label}:</span>{' '}
                           <span className={c.tone === 'wait' ? 'font-bold text-amber-300' : 'text-[#cfc6dd]'}>{c.words}</span>
                        </li>
                     ))}
                  </ul>
               </div>
            ) : null}
            {row.linkLines.length ? (
               <div>
                  <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">Our proof link</p>
                  <ul className="mt-1.5 space-y-1 text-sm text-[#cfc6dd]">
                     {row.linkLines.map((l) => (
                        <li key={l}>{l}</li>
                     ))}
                  </ul>
               </div>
            ) : null}
         </div>

         {done ? <p className="text-sm font-bold text-emerald-300">{done}</p> : null}
         {failed ? <p className="text-sm font-bold text-red-300">{failed}</p> : null}

         {approving && row.approve ? (
            <div className="space-y-2">
               <label className="grid gap-1.5 text-sm font-semibold text-[#a89bb8]">
                  Why it can go ahead (saved with your name; marks their proof link as looked at)
                  <input
                     value={note}
                     onChange={(e) => setNote(e.target.value)}
                     maxLength={300}
                     placeholder="e.g. payslip checked by hand, paid in cash"
                     className="rounded-lg border border-[#3d1f6e] bg-[#241044] p-2.5 text-sm font-medium text-white placeholder:text-[#a89bb8]"
                  />
               </label>
               <div className="flex flex-wrap gap-2">
                  <button
                     type="button"
                     disabled={busy || note.trim().length < 3}
                     onClick={() => void approve()}
                     className="inline-flex min-h-9 items-center justify-center rounded-lg bg-emerald-600 px-3 text-[13px] font-semibold text-white disabled:opacity-50"
                  >
                     {busy ? 'Approving…' : row.approve.label}
                  </button>
                  <button type="button" onClick={() => setApproving(false)} className={BUTTON}>
                     Cancel
                  </button>
               </div>
            </div>
         ) : (
            <div className="flex flex-wrap items-center gap-2">
               {row.approve && !done ? (
                  <button
                     type="button"
                     onClick={() => setApproving(true)}
                     className="inline-flex min-h-9 items-center justify-center rounded-lg bg-emerald-600 px-3 text-[13px] font-semibold text-white"
                  >
                     {row.approve.label}
                  </button>
               ) : null}
               <Link to={`/admin/user/${row.userId}`} className={BUTTON}>
                  Open their page
               </Link>
               {row.canClose && !done ? (
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => void close()}
                     className="ml-auto inline-flex min-h-9 items-center justify-center rounded-lg border border-red-800 px-3 text-[13px] font-semibold text-red-300 disabled:opacity-50"
                  >
                     Close their account (kind message)
                  </button>
               ) : null}
            </div>
         )}

         {row.requestId && renderRequest ? <div className="border-t border-[#2a1453] pt-4">{renderRequest(row.requestId)}</div> : null}
      </div>
   );
}
