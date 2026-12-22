'use client';

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ArrowLeft, ChevronDown, RotateCw, X } from 'lucide-react';

import { listRequestPipeline } from '@/app/admin/adminSupabase';
import { BAR, errorMessage, FOCUS, LINES, TAP } from '@/app/admin/requestLook';
import RequestPanel from '@/app/admin/RequestPanel';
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
   STEP_LABELS
} from '@/app/admin/requestPipeline';
import RulesMap from '@/app/admin/rulesMap/RulesMap';
import { BUTTON } from '@/app/admin/user/pageParts';

// What stands next to a name in the rules map's list.
const MAP_NOTE: Record<PipelineRow['stage'], string> = {
   our_check: 'waits for you',
   papers: 'waits for papers',
   not_sent: 'not sent yet',
   call: 'waits for the call',
   board: 'lenders can see it',
   blocked: 'cannot borrow now',
   funded: 'funded',
   removed: 'removed'
};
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
 * first, longest waiting on top. A click on a person drops their request down under their line: the documents first
 * (what we need, if theirs fits, how good it is, the files to open), the decision always in reach at the bottom.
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
   // What the last button did. Up here, not in the drop-down: that closes when it is done.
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
   // The rules map: whoever still has something open first, then the finished ones.
   const mapPeople = useMemo(
      () =>
         groupRows(rows)
            .flatMap((g) => g.rows)
            .flatMap((r) => {
               const f = facts.find((x) => x.user_id === r.userId);
               return f ? [{ id: r.userId, name: r.name, note: MAP_NOTE[r.stage], facts: f }] : [];
            }),
      [rows, facts]
   );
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

   // The line opened before closes above it, which can push this one off the screen: bring it back under the header.
   useEffect(() => {
      const line = open ? document.getElementById(`line-${open}`) : null;
      if (!line) return;
      const { top } = line.getBoundingClientRect();
      if (top < 110 || top > window.innerHeight * 0.6) line.scrollIntoView({ block: 'start' });
   }, [open]);

   const select = (r: PipelineRow) => {
      setNotice(null);
      if (open === r.userId) {
         setOpen(null);
         return;
      }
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
         <RulesMap side="loan" people={mapPeople} />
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

         {groups.length ? (
            <table className="w-full border-collapse text-left text-sm">
               <thead>
                  <tr className={`border-b ${LINES} text-[13px] text-[#a89bb8] max-sm:sr-only`}>
                     <th scope="col" className="py-2 pl-2 pr-4 font-medium">
                        Borrower
                     </th>
                     <th scope="col" className="py-2 pr-6 text-right font-medium">
                        Amount
                     </th>
                     <th scope="col" className="hidden py-2 pr-6 font-medium md:table-cell">
                        Step
                     </th>
                     <th scope="col" className="w-full py-2 pr-4 font-medium">
                        {tab === 'closed' ? 'What happened' : 'What it needs'}
                     </th>
                     <th scope="col" className="whitespace-nowrap py-2 pr-4 text-right font-medium">
                        {tab === 'closed' ? 'Ago' : 'Waiting'}
                     </th>
                     <th scope="col" className="py-2">
                        <span className="sr-only">Open</span>
                     </th>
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
                        <Fragment key={r.userId}>
                           <Line row={r} now={now} selected={open === r.userId} onSelect={() => select(r)} />
                           {open === r.userId ? (
                              <tr>
                                 <td colSpan={6} className={`border-b ${LINES} p-0`}>
                                    <RequestPanel
                                       row={r}
                                       now={now}
                                       closed={inTab('closed', r)}
                                       indonesian={indonesian}
                                       onClose={close}
                                       onDone={finished}
                                       onRemove={onRemoveRequest}
                                       onWhole={renderRequest ? () => setWhole(true) : undefined}
                                    />
                                 </td>
                              </tr>
                           ) : null}
                        </Fragment>
                     ))}
                  </tbody>
               ))}
            </table>
         ) : null}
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
function Line({ row, now, selected, onSelect }: { row: PipelineRow; now: number; selected: boolean; onSelect: () => void }) {
   const late = !inTab('closed', row) && isStale(row.since, now);
   const cell = 'py-3 align-top sm:py-2.5';
   return (
      <tr
         id={`line-${row.userId}`}
         onClick={onSelect}
         className={`cursor-pointer scroll-mt-28 border-b ${LINES} ${selected ? 'bg-[#3d1f6e]' : 'hover:bg-[#241044]'}`}
      >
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
         <td className={`${cell} hidden pr-6 md:table-cell`}>
            <StepBar row={row} />
         </td>
         <td className={`${cell} hidden pr-4 text-[#e8e0f2] sm:table-cell`}>{rowWords(row)}</td>
         <td
            className={`${cell} whitespace-nowrap pr-4 text-right tabular-nums max-sm:pr-2 ${late ? 'font-semibold text-amber-300' : 'text-[#a89bb8]'}`}
            title={row.since ? `Since ${bkk(row.since)}, Bangkok` : undefined}
         >
            {row.since ? howLong(row.since, now) : ''}
         </td>
         <td className={`${cell} pr-2 text-right`} aria-hidden>
            <span className="flex items-center justify-end gap-1 text-[13px] font-semibold text-[#c9a7ff]">
               <span className="hidden sm:inline">{selected ? 'Hide' : groupOf(row) === 'us' ? 'Review' : 'View'}</span>
               <ChevronDown className={`size-4 transition-transform motion-reduce:transition-none ${selected ? 'rotate-180' : ''}`} />
            </span>
         </td>
      </tr>
   );
}
