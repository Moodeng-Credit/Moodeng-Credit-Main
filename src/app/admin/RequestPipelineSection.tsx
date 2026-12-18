'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ArrowLeft, RotateCw, X } from 'lucide-react';
import { Link } from 'react-router-dom';

import { adminRequestApprove, listRequestPipeline, turnDownRequest } from '@/app/admin/adminSupabase';
import {
   bkk,
   currentStep,
   type GroupKey,
   groupOf,
   groupRows,
   howLong,
   isStale,
   money,
   type PipelineFacts,
   pipelineRow,
   type PipelineRow,
   rowWords,
   STEP_LABELS,
   type StepState
} from '@/app/admin/requestPipeline';
import { BUTTON, LINK } from '@/app/admin/user/pageParts';

// Dark classes only: the light admin look remaps them (scripts/gen-admin-figma-look.py).
const BAR: Record<StepState, string> = {
   done: 'bg-[#8336f0]',
   now: 'bg-amber-500',
   todo: 'bg-[#3d1f6e]',
   skip: 'bg-[#3d1f6e]',
   bad: 'bg-red-500'
};
const STEP_TEXT: Record<StepState, string> = {
   done: 'text-[#cfc6dd]',
   now: 'text-amber-300 font-semibold',
   todo: 'text-[#a89bb8]',
   skip: 'text-[#a89bb8]',
   bad: 'text-red-300 font-semibold'
};
const TONE_TEXT = { bad: 'text-red-300', warn: 'text-amber-300', wait: 'text-amber-300', good: 'text-emerald-300' } as const;
// Said out loud by a screen reader; on screen the bar's colour says it.
const STEP_SAID: Record<StepState, string> = {
   done: 'done',
   now: 'waiting here',
   todo: 'not yet',
   skip: 'not needed',
   bad: 'stopped here'
};
const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!-outline-offset-2 focus-visible:!outline-[#6b55f7]';
const LINES = 'border-[#2a1453]';
const TAP = '!min-h-11 sm:!min-h-9';
const APPROVE = `inline-flex items-center justify-center rounded-lg bg-emerald-700 px-3 text-[13px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 ${TAP}`;
const STOP = `inline-flex items-center justify-center rounded-lg border border-red-800 px-3 text-[13px] font-semibold text-red-300 hover:bg-red-950 disabled:opacity-50 ${TAP}`;
/** One tap fills the reason; it can still be changed before it is saved. */
const REASONS = ['Papers checked by hand', 'Paid in cash, no payslip', 'Always paid us back on time'];

const TABS = [
   { key: 'open', label: 'Open', groups: ['us', 'borrower', 'board'] },
   { key: 'us', label: 'Needs you', groups: ['us'] },
   { key: 'borrower', label: 'Waiting on them', groups: ['borrower'] },
   { key: 'board', label: 'On the board', groups: ['board'] },
   { key: 'closed', label: 'Closed', groups: ['blocked', 'funded', 'removed'] }
] as const satisfies ReadonlyArray<{ key: string; label: string; groups: readonly GroupKey[] }>;
type TabKey = (typeof TABS)[number]['key'];
const inTab = (tab: TabKey, r: PipelineRow) =>
   (TABS.find((t) => t.key === tab)?.groups as readonly GroupKey[] | undefined)?.includes(groupOf(r)) ?? false;

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

type Props = {
   /** For tests and the look check: skip the database. */
   facts?: PipelineFacts[];
   now?: number;
   /** Everything about a sent request (scorecard, files, review note, pay an Indonesian loan), on the whole page. */
   renderRequest?: (loanId: string) => ReactNode;
   /** Tell the page which sent request is open, so its buttons act on that one. */
   onOpenRequest?: (loanId: string) => void;
   /** Ask to remove a sent request. false = the page hasn't loaded it yet. */
   onRemoveRequest?: (loanId: string) => boolean;
   /** Goes up when something outside changed a request (Remove): read the list again. */
   version?: number;
   /** A request picked in the admin search: open it. */
   findRequestId?: string | null;
   /** The search is used up. here = false: it isn't in these lists (a test account), the page shows it in the full list. */
   onFindDone?: (loanId: string, here: boolean) => void;
};

/**
 * Every loan request in motion, as a work table (George, 2026-12-18: "make it into a true dashboard look, easy to use").
 * Tabs by whose move it is; one line per person: who, how much, which of the six steps, what it needs, how long. Ours
 * first, longest waiting on top. A row opens on the right, next to the table (instead of it on a small screen): the
 * evidence on top, the decision always in reach at the bottom.
 */
export default function RequestPipelineSection({
   facts: given,
   now: givenNow,
   renderRequest,
   onOpenRequest,
   onRemoveRequest,
   version = 0,
   findRequestId,
   onFindDone
}: Props) {
   const [facts, setFacts] = useState<PipelineFacts[]>(given ?? []);
   const [loading, setLoading] = useState(!given);
   const [error, setError] = useState<string | null>(null);
   const [tab, setTab] = useState<TabKey>('open');
   const [open, setOpen] = useState<string | null>(null);
   const [whole, setWhole] = useState(false);
   const [now, setNow] = useState(givenNow ?? Date.now());
   // What the last button did. Up here, not in the panel: the panel closes when it is done.
   const [notice, setNotice] = useState<string | null>(null);
   const noticeRef = useRef<HTMLParagraphElement>(null);
   const backRef = useRef<HTMLButtonElement>(null);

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
      setWhole(false);
      setOpen(null);
      void load();
   }, [load, version]);

   // The button that was pressed is gone with its panel: put the reader on the answer.
   useEffect(() => {
      if (notice) noticeRef.current?.focus();
   }, [notice]);

   // The whole-page view starts at its top, also when the panel was scrolled down.
   useEffect(() => {
      if (!whole) return;
      backRef.current?.focus({ preventScroll: true });
      backRef.current?.scrollIntoView({ block: 'start' });
   }, [whole]);

   const rows = useMemo(() => facts.map((f) => pipelineRow(f, now)), [facts, now]);
   const groups = useMemo(() => groupRows(rows.filter((r) => inTab(tab, r))), [rows, tab]);
   const row = open ? (rows.find((r) => r.userId === open) ?? null) : null;
   const indonesian = facts.some((f) => f.user_id === open && f.market === 'ID');
   // Known counts only: a failed first read must not look like nobody is waiting.
   const loaded = rows.length > 0 || (!loading && !error);

   useEffect(() => {
      if (!findRequestId || loading || error) return;
      const hit = rows.find((r) => r.requestId === findRequestId);
      onFindDone?.(findRequestId, Boolean(hit));
      if (!hit) return;
      setTab(inTab('closed', hit) ? 'closed' : 'open');
      setWhole(false);
      setOpen(hit.userId);
   }, [findRequestId, loading, error, rows, onFindDone]);

   const select = (r: PipelineRow) => {
      setNotice(null);
      setOpen(r.userId);
      if (r.requestId) onOpenRequest?.(r.requestId);
   };
   const close = () => {
      const id = open;
      setOpen(null);
      // Back to the line it was opened from.
      requestAnimationFrame(() => document.getElementById(`request-${id}`)?.focus());
   };
   const finished = async (message: string) => {
      setOpen(null);
      await load();
      setNotice(message);
   };

   if (whole && row?.requestId && renderRequest) {
      return (
         <section>
            <button ref={backRef} type="button" onClick={() => setWhole(false)} className={`${BUTTON} ${TAP} scroll-mt-32`}>
               <ArrowLeft aria-hidden className="size-4" /> Back to requests
            </button>
            <h2 className="mb-4 mt-5 break-words text-xl font-semibold">{row.name}</h2>
            {renderRequest(row.requestId)}
         </section>
      );
   }

   return (
      <section>
         <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Loan requests</h2>
            {given ? null : (
               <div className="flex items-center gap-3">
                  {loaded && !error ? (
                     <span className="hidden text-[13px] text-[#a89bb8] sm:inline">
                        Updated{' '}
                        {new Date(now).toLocaleTimeString('en-US', { timeZone: 'Asia/Bangkok', hour: 'numeric', minute: '2-digit' })}{' '}
                        Bangkok
                     </span>
                  ) : null}
                  <button type="button" disabled={loading} onClick={() => void load()} className={`${BUTTON} ${TAP}`}>
                     <RotateCw aria-hidden className={`size-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
                     {loading ? 'Loading' : 'Refresh'}
                  </button>
               </div>
            )}
         </div>

         <div role="group" aria-label="Which requests" className={`mt-4 flex gap-5 overflow-x-auto border-b ${LINES}`}>
            {TABS.map((t) => {
               const selected = tab === t.key;
               const n = rows.filter((r) => inTab(t.key, r)).length;
               return (
                  <button
                     key={t.key}
                     type="button"
                     aria-pressed={selected}
                     onClick={() => {
                        setTab(t.key);
                        setOpen(null);
                     }}
                     className={`-mb-px flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 text-sm ${FOCUS} ${
                        selected
                           ? 'border-[#8336f0] font-semibold text-white'
                           : 'border-transparent font-medium text-[#a89bb8] hover:text-white'
                     }`}
                  >
                     {t.label}
                     <span
                        className={`tabular-nums ${t.key === 'us' && n ? 'font-semibold text-amber-300' : 'font-normal text-[#a89bb8]'}`}
                     >
                        {loaded ? n : '–'}
                     </span>
                  </button>
               );
            })}
         </div>

         {notice ? (
            <p
               ref={noticeRef}
               role="status"
               tabIndex={-1}
               className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-emerald-950 py-1 pl-3 pr-1 text-sm font-medium text-emerald-300 outline-none"
            >
               <span>{notice}</span>
               <button
                  type="button"
                  aria-label="Hide this message"
                  onClick={() => setNotice(null)}
                  className="grid size-11 shrink-0 place-items-center sm:size-9"
               >
                  <X aria-hidden className="size-4" />
               </button>
            </p>
         ) : null}
         {error ? (
            <p role="alert" className="mt-4 text-sm text-red-300">
               <b className="font-semibold">{rows.length ? 'Couldn’t refresh, so this may be old.' : 'Couldn’t load the requests.'}</b> Tap
               Refresh to try again. ({error})
            </p>
         ) : null}
         {loading && !rows.length ? (
            <div aria-busy="true" aria-label="Loading requests" className="mt-4 space-y-3">
               {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-8 animate-pulse rounded bg-[#241044] motion-reduce:animate-none" />
               ))}
            </div>
         ) : null}
         {loaded && !groups.length && !error ? (
            <p className="py-10 text-sm text-[#a89bb8]">
               {rows.length && tab === 'us'
                  ? 'Nothing needs you right now.'
                  : rows.length && tab !== 'open'
                    ? 'Nobody here right now.'
                    : 'No open requests. They show up here as soon as someone starts the form.'}
            </p>
         ) : null}

         <div className={row ? 'xl:grid xl:grid-cols-[minmax(0,1fr)_26rem] xl:items-start xl:gap-6' : ''}>
            {groups.length ? (
               <table className={`w-full border-collapse text-left text-sm ${row ? 'hidden xl:table' : ''}`}>
                  <thead>
                     <tr className={`border-b ${LINES} text-[13px] text-[#a89bb8] max-sm:sr-only`}>
                        <th scope="col" className="py-2 pl-2 pr-4 font-medium">
                           Borrower
                        </th>
                        <th scope="col" className="py-2 pr-6 text-right font-medium">
                           Amount
                        </th>
                        {row ? null : (
                           <th scope="col" className="hidden py-2 pr-6 font-medium md:table-cell">
                              Step
                           </th>
                        )}
                        <th scope="col" className="w-full py-2 pr-4 font-medium">
                           {tab === 'closed' ? 'What happened' : 'What it needs'}
                        </th>
                        <th scope="col" className="whitespace-nowrap py-2 pr-4 text-right font-medium">
                           {tab === 'closed' ? 'Ago' : 'Waiting'}
                        </th>
                        {row ? null : (
                           <th scope="col" className="py-2">
                              <span className="sr-only">Open</span>
                           </th>
                        )}
                     </tr>
                  </thead>
                  {groups.map((g) => (
                     <tbody key={g.key}>
                        {tab === 'open' || tab === 'closed' ? (
                           <tr>
                              <th
                                 scope="rowgroup"
                                 colSpan={6}
                                 className={`border-b ${LINES} pb-2 pl-2 pt-5 text-[13px] font-semibold text-white`}
                              >
                                 {g.title} <span className="font-normal tabular-nums text-[#a89bb8]">{g.rows.length}</span>
                                 {g.hint ? <span className="ml-2 font-normal text-[#a89bb8]">{g.hint}</span> : null}
                              </th>
                           </tr>
                        ) : null}
                        {g.rows.map((r) => (
                           <Line
                              key={r.userId}
                              row={r}
                              now={now}
                              selected={open === r.userId}
                              narrow={Boolean(row)}
                              onSelect={() => select(r)}
                           />
                        ))}
                     </tbody>
                  ))}
               </table>
            ) : null}
            {row ? (
               <Panel
                  key={row.userId}
                  row={row}
                  now={now}
                  indonesian={indonesian}
                  onClose={close}
                  onDone={finished}
                  onRemove={onRemoveRequest}
                  onWhole={renderRequest ? () => setWhole(true) : undefined}
               />
            ) : null}
         </div>
      </section>
   );
}

/** The six steps as one small bar, and the name of the one it stands on. */
function StepBar({ row }: { row: PipelineRow }) {
   const step = currentStep(row);
   return (
      <span className="flex items-center gap-2 whitespace-nowrap">
         <span className="flex gap-0.5" aria-hidden>
            {row.steps.map((s) => (
               <span key={s.key} className={`h-1.5 w-3 rounded-[2px] ${BAR[s.state]}`} />
            ))}
         </span>
         <span className="text-[#cfc6dd]">{step ? STEP_LABELS[step.key] : 'Funded'}</span>
      </span>
   );
}

/** One person, one line. The whole line opens; the button is there for the keyboard and to say so. */
function Line({
   row,
   now,
   selected,
   narrow,
   onSelect
}: {
   row: PipelineRow;
   now: number;
   selected: boolean;
   narrow: boolean;
   onSelect: () => void;
}) {
   const late = !inTab('closed', row) && isStale(row.since, now);
   const cell = 'py-3 align-top sm:py-2.5';
   return (
      <tr onClick={onSelect} className={`cursor-pointer border-b ${LINES} ${selected ? 'bg-[#3d1f6e]' : 'hover:bg-[#241044]'}`}>
         <td className={`${cell} max-w-[12rem] pl-2 pr-4 max-sm:w-full max-sm:max-w-0`}>
            <button
               type="button"
               id={`request-${row.userId}`}
               aria-expanded={selected}
               onClick={(e) => {
                  e.stopPropagation();
                  onSelect();
               }}
               className={`block max-w-full truncate rounded text-left font-semibold text-white ${FOCUS}`}
            >
               {row.name}
            </button>
            {/* Phones: the other columns, under the name. */}
            <span className="mt-0.5 block break-words text-[#cfc6dd] sm:hidden">{rowWords(row)}</span>
         </td>
         <td className={`${cell} pr-6 text-right tabular-nums text-[#e8e0f2] max-sm:pr-4`}>{money(row.amount)}</td>
         {narrow ? null : (
            <td className={`${cell} hidden pr-6 md:table-cell`}>
               <StepBar row={row} />
            </td>
         )}
         <td className={`${cell} hidden pr-4 text-[#e8e0f2] sm:table-cell`}>
            <span className={narrow ? 'line-clamp-2' : ''}>{rowWords(row)}</span>
         </td>
         <td
            className={`${cell} whitespace-nowrap pr-4 text-right tabular-nums max-sm:pr-2 ${late ? 'font-semibold text-amber-300' : 'text-[#a89bb8]'}`}
            title={row.since ? `Since ${bkk(row.since)}, Bangkok` : undefined}
         >
            {row.since ? howLong(row.since, now) : ''}
         </td>
         {narrow ? null : (
            <td className={`${cell} hidden pr-2 text-right sm:table-cell`} aria-hidden>
               <span className="text-[13px] font-semibold text-[#c9a7ff]">{groupOf(row) === 'us' ? 'Review' : 'View'}</span>
            </td>
         )}
      </tr>
   );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
   return (
      <div className={`border-t ${LINES} py-4`}>
         <h4 className="mb-2 text-[13px] font-semibold text-white">{title}</h4>
         {children}
      </div>
   );
}

/** One request, opened: why it waits, the evidence, and at the bottom, always in reach, the decision. */
function Panel({
   row,
   now,
   indonesian,
   onClose,
   onDone,
   onRemove,
   onWhole
}: {
   row: PipelineRow;
   now: number;
   /** Indonesian loans are paid from the whole-page view. */
   indonesian: boolean;
   onClose: () => void;
   /** It worked: say so above the table (this person moves to another tab) and read the list again. */
   onDone: (message: string) => Promise<void>;
   onRemove?: (loanId: string) => boolean;
   onWhole?: () => void;
}) {
   const [approving, setApproving] = useState(false);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   // On a phone the keyboard would cover the one-tap reasons.
   const touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
   const head = useRef<HTMLHeadingElement>(null);
   const box = useRef<HTMLElement>(null);

   useEffect(() => {
      head.current?.focus({ preventScroll: true });
      // On a small screen the panel takes the table's place: start at its top.
      if (!window.matchMedia?.('(min-width: 1280px)').matches) box.current?.scrollIntoView({ block: 'start' });
   }, []);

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

   const closeAccount = async () => {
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

   const remove = () => {
      setFailed(null);
      if (row.requestId && !onRemove?.(row.requestId)) setFailed('This request is still loading. Try again in a few seconds.');
   };

   const { requestId } = row;
   const closed = inTab('closed', row);
   // Only once lenders could fund it too: before that, our check comes first.
   const pay = indonesian && groupOf(row) === 'board';
   const decides = Boolean(row.approve || row.canClose || (requestId && (onRemove || (pay && onWhole))));
   return (
      <aside
         ref={box}
         aria-label={`Request from ${row.name}`}
         onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            if (approving) setApproving(false);
            else onClose();
         }}
         className={`mt-4 flex scroll-mt-32 flex-col border ${LINES} rounded-lg xl:sticky xl:top-32 xl:max-h-[calc(100vh-9rem)]`}
      >
         <div className="flex items-start justify-between gap-3 px-4 pt-3">
            <div className="min-w-0 pt-1">
               <h3 ref={head} tabIndex={-1} className="break-words text-base font-semibold outline-none">
                  {row.name}
               </h3>
               <Link to={`/admin/user/${row.userId}`} className={`${LINK} inline-flex min-h-11 items-center sm:min-h-0`}>
                  Open their page
               </Link>
            </div>
            <button
               type="button"
               aria-label="Close this request"
               onClick={onClose}
               className={`-mr-2 grid size-11 shrink-0 place-items-center rounded-lg text-[#a89bb8] hover:bg-[#241044] hover:text-white sm:size-9 ${FOCUS}`}
            >
               <X aria-hidden className="size-4" />
            </button>
         </div>

         <div className="min-h-0 flex-1 overflow-y-auto px-4">
            <p className="pb-4 pt-3 text-sm leading-relaxed text-[#e8e0f2]">{row.headline}</p>

            <dl className={`grid grid-cols-[5.5rem_minmax(0,1fr)] gap-y-1.5 border-t ${LINES} py-4 text-sm`}>
               <dt className="text-[#a89bb8]">Asks for</dt>
               <dd className="tabular-nums text-white">
                  {money(row.amount)}
                  {row.repay ? <span className="text-[#a89bb8]">, pays back {money(row.repay)}</span> : null}
               </dd>
               {row.reason ? (
                  <>
                     <dt className="text-[#a89bb8]">For</dt>
                     <dd className="break-words text-white">{row.reason}</dd>
                  </>
               ) : null}
               {row.since ? (
                  <>
                     <dt className="text-[#a89bb8]">{closed ? 'When' : 'Waiting'}</dt>
                     <dd className="text-white">{closed ? bkk(row.since) : `${howLong(row.since, now)}, since ${bkk(row.since)}`}</dd>
                  </>
               ) : null}
            </dl>

            <Part title="Steps">
               <ol className="text-sm">
                  {row.steps.map((s) => (
                     <li key={s.key} className="grid grid-cols-[0.5rem_6.5rem_minmax(0,1fr)] items-baseline gap-x-2.5 py-1">
                        <span className={`size-2 rounded-full ${BAR[s.state]}`} aria-hidden />
                        <span className={s.state === 'todo' || s.state === 'skip' ? 'text-[#a89bb8]' : 'text-white'}>
                           {STEP_LABELS[s.key]}
                           <span className="sr-only"> ({STEP_SAID[s.state]})</span>
                        </span>
                        <span className={`min-w-0 break-words ${STEP_TEXT[s.state]}`}>{s.words}</span>
                     </li>
                  ))}
               </ol>
            </Part>

            {row.papers.length ? (
               <Part title="Papers">
                  <ul className="space-y-2 text-sm">
                     {row.papers.map((p) => (
                        <li key={p.label}>
                           <span className="text-white">{p.label}</span>
                           <span className={`block ${TONE_TEXT[p.tone]}`}>{p.words}</span>
                        </li>
                     ))}
                  </ul>
               </Part>
            ) : null}
            {row.checks.length ? (
               <Part title="What our checks found">
                  <ul className="space-y-2 text-sm">
                     {row.checks.map((c) => (
                        <li key={`${c.label}|${c.words}`}>
                           <span className="text-white">{c.label}</span>
                           <span className={`block ${c.tone === 'wait' ? 'text-amber-300' : 'text-[#cfc6dd]'}`}>{c.words}</span>
                        </li>
                     ))}
                  </ul>
               </Part>
            ) : null}
            {row.linkLines.length ? (
               <Part title="Our proof link">
                  <ul className="space-y-1 text-sm text-[#cfc6dd]">
                     {row.linkLines.map((l) => (
                        <li key={l}>{l}</li>
                     ))}
                  </ul>
               </Part>
            ) : null}
            {requestId && onWhole ? (
               <div className={`border-t ${LINES} py-3`}>
                  <button type="button" onClick={onWhole} className={`${LINK} ${TAP}`}>
                     {indonesian ? 'Payment, contact, scorecard and files' : 'Scorecard, files and review note'}
                  </button>
               </div>
            ) : null}
         </div>

         {decides || failed ? (
            <div className={`sticky bottom-0 rounded-b-lg border-t ${LINES} bg-[#1c0a3a] px-4 py-3`}>
               {failed ? (
                  <p role="alert" className="mb-2 text-sm text-red-300">
                     {failed}
                  </p>
               ) : null}
               {approving && row.approve ? (
                  <form
                     onSubmit={(e) => {
                        e.preventDefault();
                        void approve();
                     }}
                  >
                     <p className="text-[13px] font-medium text-white">Why is it OK?</p>
                     <div className="mt-2 flex flex-wrap gap-1.5">
                        {REASONS.map((r, i) => (
                           <button
                              key={r}
                              type="button"
                              autoFocus={touch && i === 0}
                              onClick={() => setNote(r)}
                              className={`min-h-9 rounded-md bg-[#241044] px-2.5 text-[13px] text-[#e8e0f2] hover:bg-[#3d1f6e] sm:min-h-7 ${FOCUS}`}
                           >
                              {r}
                           </button>
                        ))}
                     </div>
                     <label className="block text-[13px] font-medium text-white">
                        <span className="sr-only">Or write why</span>
                        <input
                           autoFocus={!touch}
                           placeholder="Or write why"
                           value={note}
                           onChange={(e) => setNote(e.target.value)}
                           maxLength={300}
                           className={`mt-2 block w-full rounded-lg border border-[#3d1f6e] bg-[#1c0a3a] px-3 py-2 text-base font-normal text-white sm:text-sm ${FOCUS}`}
                        />
                     </label>
                     <p className="mt-2 text-[13px] text-[#a89bb8]">Saved with your name. Their proof link is marked as looked at.</p>
                     <div className="mt-3 flex flex-wrap gap-2">
                        <button type="submit" disabled={busy || note.trim().length < 3} className={APPROVE}>
                           {busy ? 'Approving…' : row.approve.label}
                        </button>
                        <button type="button" onClick={() => setApproving(false)} className={`${BUTTON} ${TAP}`}>
                           Cancel
                        </button>
                     </div>
                  </form>
               ) : (
                  <div className="flex flex-wrap gap-2">
                     {pay && requestId && onWhole ? (
                        <button type="button" onClick={onWhole} className={APPROVE}>
                           Pay this loan
                        </button>
                     ) : null}
                     {row.approve ? (
                        <button type="button" onClick={() => setApproving(true)} className={APPROVE}>
                           {row.approve.label}
                        </button>
                     ) : null}
                     {requestId && onRemove ? (
                        <button type="button" disabled={busy} onClick={remove} className={STOP}>
                           Remove request
                        </button>
                     ) : null}
                     {row.canClose ? (
                        <button type="button" disabled={busy} onClick={() => void closeAccount()} className={STOP}>
                           Close account
                        </button>
                     ) : null}
                  </div>
               )}
            </div>
         ) : null}
      </aside>
   );
}
