'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';

import { adminRequestApprove, listRequestPipeline, turnDownRequest } from '@/app/admin/adminSupabase';
import {
   bkk,
   currentStep,
   type GroupKey,
   groupOf,
   groupRows,
   howLong,
   isActive,
   isStale,
   money,
   type PipelineFacts,
   pipelineRow,
   type PipelineRow,
   rowWords,
   type Stage,
   stageCounts,
   STAGES,
   STEP_LABELS,
   type StepState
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
const TONE_TEXT = { bad: 'text-red-300', warn: 'text-amber-300', wait: 'text-[#b99cff]', good: 'text-emerald-300' } as const;

// Said out loud by a screen reader; on screen the bar's colour says it.
const STEP_SAID: Record<StepState, string> = {
   done: 'done',
   now: 'waiting here',
   todo: 'not yet',
   skip: 'not needed',
   bad: 'stopped here'
};
// Inside the ring: the lists and the counts clip what sticks out.
const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!-outline-offset-2 focus-visible:!outline-[#6b55f7]';

const APPROVE =
   'inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-600 px-3 text-[13px] font-semibold text-white disabled:opacity-50 sm:min-h-9';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

type Props = {
   /** For tests and the look check: skip the database. */
   facts?: PipelineFacts[];
   now?: number;
   /** A sent request's own panel (review note, keep, flag, Remove), one tap inside its open row. */
   renderRequest?: (loanId: string) => ReactNode;
   /** Tell the page which sent request is open, so its buttons act on that one. */
   onOpenRequest?: (loanId: string) => void;
   /** Goes up when something outside changed a request (Remove): read the list again. */
   version?: number;
   /** A request picked in the admin search: open its row and bring it up. */
   findRequestId?: string | null;
   /** The search is used up. here = false: it isn't in these lists (a test account), the page shows it in the full list. */
   onFindDone?: (loanId: string, here: boolean) => void;
};

/**
 * Every loan request in motion (George, 2026-12-18: "easier to read, it's still a bit over the place"). Across the top:
 * the pipeline, how many at each step (tap one to see only those). Below: short lists by whose move it is, ours first,
 * the longest waiting on top; closed and finished ones are folded. A row says who, how much, what it is stuck on and for
 * how long. Everything else (each step with its date, papers, the proof link, the buttons) is inside the open row.
 */
export default function RequestPipelineSection({
   facts: given,
   now: givenNow,
   renderRequest,
   onOpenRequest,
   version = 0,
   findRequestId,
   onFindDone
}: Props) {
   const [facts, setFacts] = useState<PipelineFacts[]>(given ?? []);
   const [loading, setLoading] = useState(!given);
   const [error, setError] = useState<string | null>(null);
   const [stage, setStage] = useState<Stage | null>(null);
   const [open, setOpen] = useState<string | null>(null);
   const [unfolded, setUnfolded] = useState<GroupKey[]>([]);
   const [now, setNow] = useState(givenNow ?? Date.now());
   // What the last button did. Up here, not in the row: the row moves to another list when it is done.
   const [notice, setNotice] = useState<string | null>(null);
   const noticeRef = useRef<HTMLParagraphElement>(null);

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
   }, [load, version]);

   // The button that was pressed is gone with its row: put the reader on the answer.
   useEffect(() => {
      if (notice) noticeRef.current?.focus();
   }, [notice]);

   useEffect(() => {
      if (!findRequestId || loading || error) return;
      const hit = facts.map((f) => pipelineRow(f, now)).find((r) => r.requestId === findRequestId);
      onFindDone?.(findRequestId, Boolean(hit));
      if (!hit) return;
      const group = groupOf(hit);
      setStage(null);
      setUnfolded((u) => (u.includes(group) ? u : [...u, group]));
      setOpen(hit.userId);
      requestAnimationFrame(() => document.getElementById(`request-${hit.userId}`)?.scrollIntoView({ block: 'center' }));
   }, [findRequestId, loading, error, facts, now, onFindDone]);

   const rows = useMemo(() => facts.map((f) => pipelineRow(f, now)), [facts, now]);
   const counts = useMemo(() => stageCounts(rows), [rows]);
   const groups = useMemo(() => groupRows(stage ? rows.filter((r) => r.stage === stage) : rows), [rows, stage]);
   const indonesian = useMemo(() => new Set(facts.filter((f) => f.market === 'ID').map((f) => f.user_id)), [facts]);
   const ourMove = rows.filter((r) => groupOf(r) === 'us').length;
   // Known counts only: a failed first read must not look like nobody is waiting.
   const loaded = rows.length > 0 || (!loading && !error);

   const finished = async (message: string) => {
      setOpen(null);
      await load();
      setNotice(message);
   };

   const toggle = (r: PipelineRow) => {
      setNotice(null);
      const next = open === r.userId ? null : r.userId;
      setOpen(next);
      if (next && r.requestId) onOpenRequest?.(r.requestId);
   };
   const toggleFold = (key: GroupKey) => setUnfolded((u) => (u.includes(key) ? u.filter((k) => k !== key) : [...u, key]));

   return (
      <section className="space-y-6">
         <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
               <h2 className="break-words text-2xl font-black sm:text-3xl">Loan requests</h2>
               {rows.length && !error && !ourMove ? <p className="mt-1 text-base text-[#a89bb8]">Nothing needs you right now.</p> : null}
            </div>
            {given ? null : (
               <button type="button" disabled={loading} onClick={() => void load()} className={`${BUTTON} !min-h-11 shrink-0 sm:!min-h-9`}>
                  {loading ? 'Loading…' : 'Refresh'}
               </button>
            )}
         </div>

         {/* The pipeline: the steps in order, how many at each. */}
         <div
            role="group"
            aria-label="Show one step"
            className="grid grid-cols-3 overflow-hidden rounded-2xl border border-[#2a1453] bg-[#1c0a3a] sm:grid-cols-6"
         >
            {STAGES.filter((s) => s.key !== 'removed' && s.key !== 'blocked').map((s, i) => {
               const selected = stage === s.key;
               return (
                  <button
                     key={s.key}
                     type="button"
                     title={s.hint}
                     aria-pressed={selected}
                     onClick={() => setStage(selected ? null : s.key)}
                     className={`relative flex min-w-0 flex-col justify-start px-4 py-3 text-left ${FOCUS} ${selected ? 'bg-[#3d1f6e]' : 'hover:bg-[#241044]'}`}
                  >
                     <span
                        className={`block text-2xl font-black leading-none tabular-nums ${selected || counts[s.key] ? 'text-white' : 'text-[#6f6385]'}`}
                     >
                        {loaded ? counts[s.key] : '–'}
                     </span>
                     <span className={`mt-1.5 block text-xs font-semibold leading-tight ${selected ? 'text-white' : 'text-[#a89bb8]'}`}>
                        {s.label}
                     </span>
                     {i < 5 ? (
                        <ChevronRight aria-hidden className="absolute right-1 top-3.5 hidden h-5 w-5 text-[#6f6385] sm:block" />
                     ) : null}
                  </button>
               );
            })}
         </div>

         {stage ? (
            <p className="text-sm text-[#a89bb8]">
               Only “{STAGES.find((s) => s.key === stage)?.label}”.{' '}
               <button
                  type="button"
                  onClick={() => setStage(null)}
                  className="inline-flex min-h-11 items-center font-bold text-[#b99cff] underline underline-offset-2 sm:min-h-0"
               >
                  Show all
               </button>
            </p>
         ) : null}
         {notice ? (
            <p
               ref={noticeRef}
               role="status"
               tabIndex={-1}
               className="rounded-xl bg-emerald-950 px-4 py-3 text-sm font-bold text-emerald-300 outline-none"
            >
               {notice}
            </p>
         ) : null}
         {error ? (
            <p role="alert" className="text-sm text-red-300">
               <b>{rows.length ? 'Couldn’t refresh, so this may be old.' : 'Couldn’t load the requests.'}</b> Tap Refresh to try again. (
               {error})
            </p>
         ) : null}
         {loading && !rows.length ? (
            <div aria-busy="true" aria-label="Loading requests" className="space-y-2">
               {[0, 1, 2].map((i) => (
                  <div key={i} className="h-[68px] animate-pulse rounded-2xl bg-[#1c0a3a] motion-reduce:animate-none" />
               ))}
            </div>
         ) : null}
         {loaded && !groups.length && !error ? (
            <p className="text-base text-[#a89bb8]">
               {stage ? 'Nobody is at this step.' : 'No loan requests right now. They show up here as soon as someone starts the form.'}
            </p>
         ) : null}

         {groups.map((g) => {
            const shown = !g.folded || stage !== null || unfolded.includes(g.key);
            const title = (
               <>
                  {g.title} <span className="font-bold text-[#a89bb8]">{g.rows.length}</span>
               </>
            );
            return (
               <div key={g.key} className={g.folded && !stage ? '!mt-1' : ''}>
                  {g.folded && !stage ? (
                     <h3>
                        <button
                           type="button"
                           aria-expanded={shown}
                           onClick={() => toggleFold(g.key)}
                           className="flex min-h-11 w-full items-center gap-2 rounded-lg text-left text-base font-bold text-[#cfc6dd] hover:text-white"
                        >
                           <Chevron open={shown} />
                           <span>{title}</span>
                        </button>
                     </h3>
                  ) : (
                     <h3 className="text-lg font-black">{title}</h3>
                  )}
                  {shown ? (
                     <>
                        {g.hint ? <p className="mt-0.5 text-sm text-[#a89bb8]">{g.hint}</p> : null}
                        <ul className="mt-2 overflow-hidden rounded-2xl border border-[#2a1453] bg-[#1c0a3a]">
                           {g.rows.map((r) => (
                              <li key={r.userId} id={`request-${r.userId}`} className="border-b border-[#2a1453] last:border-b-0">
                                 <RowButton row={r} now={now} open={open === r.userId} onToggle={() => toggle(r)} />
                                 {open === r.userId ? (
                                    <OpenRow
                                       row={r}
                                       renderRequest={renderRequest}
                                       showRequest={indonesian.has(r.userId)}
                                       onDone={finished}
                                    />
                                 ) : null}
                              </li>
                           ))}
                        </ul>
                     </>
                  ) : null}
               </div>
            );
         })}
      </section>
   );
}

function Chevron({ open }: { open: boolean }) {
   return (
      <ChevronRight
         aria-hidden
         className={`h-4 w-4 shrink-0 text-[#a89bb8] transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
      />
   );
}

/** One line per person: who and how much, what it is stuck on, how long. */
function RowButton({ row, now, open, onToggle }: { row: PipelineRow; now: number; open: boolean; onToggle: () => void }) {
   const waiting = isActive(row);
   return (
      <button
         type="button"
         onClick={onToggle}
         aria-expanded={open}
         className={`grid w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-[#241044] sm:grid-cols-[11rem_minmax(0,1fr)_4.5rem_1rem] lg:grid-cols-[13rem_minmax(0,1fr)_5.5rem_1rem] ${FOCUS}`}
      >
         <span className="min-w-0">
            <span className="block truncate text-base font-bold text-white">{row.name}</span>
            <span className="block text-sm text-[#a89bb8]">{money(row.amount)}</span>
         </span>
         <span className="order-last col-span-3 min-w-0 sm:order-none sm:col-span-1">
            <span className={`break-words text-sm leading-snug text-[#e8e0f2] ${open ? 'block' : 'line-clamp-2'}`}>{rowWords(row)}</span>
         </span>
         <span
            className={`text-right text-sm tabular-nums ${waiting && isStale(row.since, now) ? 'font-bold text-amber-300' : 'text-[#a89bb8]'}`}
            title={row.since ? `Since ${bkk(row.since)}, Bangkok` : undefined}
         >
            {row.since ? howLong(row.since, now) : ''}
         </span>
         <Chevron open={open} />
      </button>
   );
}

function OpenRow({
   row,
   renderRequest,
   showRequest,
   onDone
}: {
   row: PipelineRow;
   renderRequest?: (loanId: string) => ReactNode;
   /** Open the request's own panel at once: Indonesian loans are paid from there. */
   showRequest: boolean;
   /** It worked: say so above the lists (this row moves or folds away) and read the list again. */
   onDone: (message: string) => Promise<void>;
}) {
   const [approving, setApproving] = useState(false);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   const [panel, setPanel] = useState(showRequest);
   // The row above already says what it is stuck on: don't say it again here.
   const said = rowWords(row);
   const stuck = currentStep(row);

   const approve = async () => {
      if (!row.approve || note.trim().length < 3) return;
      setBusy(true);
      setFailed(null);
      try {
         const r = await adminRequestApprove(row.userId, note.trim());
         const held = r.request?.hold;
         await onDone(
            row.requestId
               ? held
                  ? `${row.name}: approved, but the request is still off the board (${held.replace(/_/g, ' ')}).`
                  : `${row.name}: approved. On the board now, fund it from there.`
               : `${row.name}: approved. ${row.approve.after}`
         );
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
         if (r.ok) await onDone(`${row.name}: ${r.summary}`);
         else setFailed(r.summary);
      } catch (err) {
         setFailed(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };

   return (
      <div className="space-y-5 border-t border-[#2a1453] px-4 pb-2 pt-4">
         <div>
            {row.headline.includes(said) ? null : <p className="mb-1 max-w-3xl text-sm font-bold text-[#e8e0f2]">{row.headline}</p>}
            <p className="text-sm text-[#a89bb8]">
               {money(row.amount)}
               {row.repay ? `, pays back ${money(row.repay)}` : ''}
               {row.reason ? `. “${row.reason}”` : ''}
            </p>
         </div>

         {/* Their own pipeline: each step, what happened there. Amber = stuck here. Times are Bangkok. */}
         <ol className="grid gap-x-2 gap-y-2 sm:grid-cols-6">
            {row.steps.map((s) => (
               <li key={s.key} className="flex items-baseline gap-2 text-xs leading-snug sm:block">
                  <span
                     className={`mt-1 h-1.5 w-6 shrink-0 self-start rounded-full sm:mt-0 sm:block sm:w-full ${TRACK[s.state]}`}
                     aria-hidden
                  />
                  <span className="sr-only">{STEP_SAID[s.state]}: </span>
                  <span className="w-20 shrink-0 font-bold text-[#e8e0f2] sm:mt-1.5 sm:block sm:w-auto">{STEP_LABELS[s.key]}</span>
                  <span className={`min-w-0 break-words sm:block ${STEP_TEXT[s.state]}`}>
                     {s === stuck && s.words === said ? 'Here now' : s.words}
                  </span>
               </li>
            ))}
         </ol>

         <div className="grid gap-4 md:grid-cols-2">
            {row.papers.length ? (
               <div>
                  <p className="text-sm font-bold text-[#a89bb8]">Papers the form wants</p>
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
                  <p className="text-sm font-bold text-[#a89bb8]">What our checks found</p>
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
                  <p className="text-sm font-bold text-[#a89bb8]">Our proof link</p>
                  <ul className="mt-1.5 space-y-1 text-sm text-[#cfc6dd]">
                     {row.linkLines.map((l) => (
                        <li key={l}>{l}</li>
                     ))}
                  </ul>
               </div>
            ) : null}
         </div>

         {failed ? (
            <p role="alert" className="text-sm font-bold text-red-300">
               {failed}
            </p>
         ) : null}

         {approving && row.approve ? (
            <div className="space-y-2">
               <label className="grid gap-1.5 text-sm font-semibold text-[#a89bb8]">
                  Why it can go ahead (saved with your name; marks their proof link as looked at)
                  <input
                     autoFocus
                     value={note}
                     onChange={(e) => setNote(e.target.value)}
                     maxLength={300}
                     placeholder="e.g. payslip checked by hand, paid in cash"
                     className="rounded-lg border border-[#3d1f6e] bg-[#241044] p-2.5 text-sm font-medium text-white placeholder:text-[#a89bb8]"
                  />
               </label>
               <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || note.trim().length < 3} onClick={() => void approve()} className={APPROVE}>
                     {busy ? 'Approving…' : row.approve.label}
                  </button>
                  <button type="button" onClick={() => setApproving(false)} className={`${BUTTON} !min-h-11 sm:!min-h-9`}>
                     Cancel
                  </button>
               </div>
            </div>
         ) : (
            <div className="flex flex-wrap items-center gap-2">
               {row.approve ? (
                  <button type="button" onClick={() => setApproving(true)} className={APPROVE}>
                     {row.approve.label}
                  </button>
               ) : null}
               <Link to={`/admin/user/${row.userId}`} className={`${BUTTON} !min-h-11 sm:!min-h-9`}>
                  Open their page
               </Link>
               {row.canClose ? (
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => void close()}
                     className="inline-flex min-h-11 items-center justify-center rounded-lg border border-red-800 sm:ml-auto sm:min-h-9 px-3 text-[13px] font-semibold text-red-300 disabled:opacity-50"
                  >
                     Close their account (kind message)
                  </button>
               ) : null}
            </div>
         )}

         {row.requestId && renderRequest ? (
            <div className="border-t border-[#2a1453] pt-1">
               <button
                  type="button"
                  aria-expanded={panel}
                  onClick={() => setPanel((v) => !v)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg text-left text-sm font-bold text-[#cfc6dd] hover:text-white"
               >
                  <Chevron open={panel} />
                  Request details, review note and Remove
               </button>
               {panel ? <div className="mt-4">{renderRequest(row.requestId)}</div> : null}
            </div>
         ) : null}
      </div>
   );
}
