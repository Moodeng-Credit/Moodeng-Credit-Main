'use client';

import { useCallback, useEffect, useState } from 'react';

import {
   addDays,
   type CallOutcome,
   type CallQueueState,
   type CallRow,
   lateText,
   lineText,
   loadCallQueue,
   manilaToday,
   markCall,
   messageTarget,
   phoneText,
   type PromiseChoice,
   promiseDay,
   rowTag,
   shortDay,
   triedText,
   usd
} from '@/lib/callQueue';

// Money → Call today (/admin/call-today; switch call_queue). Phone-first: the person calling holds the phone. One row
// per borrower: the number is the row's one big button (tap to call); after the call one tap says what happened.
// Cards on a phone, a table from 900 px. Dark classes only: the light admin look remaps them.

export type CallTodayPreview = { state: CallQueueState | null; reachedFor?: string; now?: Date };

const TAG_TONE: Record<CallRow['kind'], string> = {
   asked: 'bg-[#8336f0] text-white',
   promised: 'border border-amber-800 bg-amber-950 text-amber-300',
   silent: 'border border-[#3d1f6e] bg-[#2a1453] text-[#c9bde0]'
};
const OUTCOME_BTN =
   'min-h-[44px] flex-1 rounded-xl border border-[#3d1f6e] px-2 text-sm font-black text-[#c9bde0] hover:bg-[#2a1453] disabled:opacity-50';
const MAIN_BTN =
   'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#8336f0] px-4 text-lg font-black text-white hover:opacity-90';

function Tag({ row }: { row: CallRow }) {
   return (
      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-black ${TAG_TONE[row.kind]}`}>
         {rowTag(row)}
      </span>
   );
}

function Facts({ row }: { row: CallRow }) {
   const line = lineText(row);
   return (
      <>
         <p className={`text-sm font-bold ${row.days_late >= 3 ? 'text-amber-300' : 'text-[#c9bde0]'}`}>
            {lateText(row.days_late)}
            {line ? <span className="font-semibold text-[#a89bb8]"> · {line}</span> : null}
         </p>
         {row.night ? <p className="text-sm font-black text-amber-300">🌙 Night shift: call after 5 pm</p> : null}
         <p className="text-sm text-[#a89bb8]">{triedText(row.tried)}</p>
      </>
   );
}

/** The row's one main action: call, else message on their line, else open their account. */
function MainAction({ row, compact = false }: { row: CallRow; compact?: boolean }) {
   const cls = compact ? `${MAIN_BTN} !min-h-[44px] whitespace-nowrap !text-base` : MAIN_BTN;
   if (row.phone) {
      return (
         <a className={cls} href={`tel:${row.phone}`} data-testid="call-tel">
            <span aria-hidden="true">📞</span> {phoneText(row.phone)}
         </a>
      );
   }
   const target = messageTarget(row);
   return target ? (
      <a
         className={cls}
         href={target.href}
         {...(target.line === 'messenger' ? { target: '_blank', rel: 'noreferrer' } : {})}
         data-testid="call-message"
      >
         {target.label}
      </a>
   ) : (
      <a className={cls} href={`/admin/user/${row.user_id}`}>
         Open account
      </a>
   );
}

function Outcomes({
   row,
   busy,
   onTap,
   compact = false
}: {
   row: CallRow;
   busy: boolean;
   onTap: (row: CallRow, outcome: CallOutcome) => void;
   compact?: boolean;
}) {
   const btn = compact ? `${OUTCOME_BTN} whitespace-nowrap` : OUTCOME_BTN;
   return (
      <div className="flex gap-2">
         <button className={btn} disabled={busy} onClick={() => onTap(row, 'reached')} type="button">
            Reached
         </button>
         <button className={btn} disabled={busy} onClick={() => onTap(row, 'no_answer')} type="button">
            No answer
         </button>
         <button className={btn} disabled={busy} onClick={() => onTap(row, 'wrong_number')} type="button">
            Wrong number
         </button>
      </div>
   );
}

function ReachedSheet({
   row,
   today,
   busy,
   failed,
   onSave,
   onClose
}: {
   row: CallRow;
   today: string;
   busy: boolean;
   failed: boolean;
   onSave: (day: string, note: string) => void;
   onClose: () => void;
}) {
   const [choice, setChoice] = useState<PromiseChoice | null>(null);
   const [picked, setPicked] = useState<string | null>(null);
   const [note, setNote] = useState('');
   const day = promiseDay(choice, today, picked);
   const chip = (id: PromiseChoice, label: string) => (
      <button
         aria-pressed={choice === id}
         className={`min-h-[44px] rounded-full px-4 text-sm font-black ${choice === id ? 'bg-[#8336f0] text-white' : 'border border-[#3d1f6e] text-[#c9bde0] hover:bg-[#2a1453]'}`}
         onClick={() => setChoice(id)}
         type="button"
      >
         {label}
      </button>
   );
   return (
      <div
         className="fixed inset-0 z-50 !mt-0 flex items-end justify-center bg-black/60 min-[900px]:items-center"
         role="dialog"
         aria-modal="true"
         aria-labelledby="reached-title"
      >
         <div className="w-full max-w-[480px] rounded-t-3xl border border-[#2a1453] bg-[#1c0a3a] p-5 pb-8 min-[900px]:rounded-3xl min-[900px]:pb-5">
            <h3 className="text-xl font-black text-white" id="reached-title">
               Reached {row.name}
            </h3>
            <p className="mt-4 text-sm font-black text-[#c9bde0]">Will pay on</p>
            <div className="mt-2 flex flex-wrap gap-2">
               {chip('today', 'Today')}
               {chip('tomorrow', 'Tomorrow')}
               {chip('in3', 'In 3 days')}
               {chip('pick', 'Pick a date')}
            </div>
            {choice === 'pick' ? (
               <input
                  aria-label="Pick a date"
                  className="mt-3 min-h-[44px] w-full rounded-xl border border-[#3d1f6e] bg-[#120429] px-3 text-base text-white"
                  max={addDays(today, 60)}
                  min={today}
                  onChange={(e) => setPicked(e.target.value || null)}
                  type="date"
                  value={picked ?? ''}
               />
            ) : null}
            {day ? <p className="mt-2 text-sm text-[#a89bb8]">Off the list until {shortDay(day)}. Back if not paid by then.</p> : null}
            <label className="mt-4 block text-sm font-black text-[#c9bde0]" htmlFor="reached-note">
               Note
            </label>
            <textarea
               className="mt-2 w-full rounded-xl border border-[#3d1f6e] bg-[#120429] p-3 text-base text-white"
               id="reached-note"
               maxLength={300}
               onChange={(e) => setNote(e.target.value)}
               placeholder="What did they say?"
               rows={2}
               value={note}
            />
            {failed ? <p className="mt-2 text-sm font-bold text-red-300">Could not save. Try again.</p> : null}
            <button
               className={`${MAIN_BTN} mt-4 disabled:opacity-50`}
               disabled={!day || busy}
               onClick={() => day && onSave(day, note)}
               type="button"
            >
               {busy ? 'Saving…' : 'Save'}
            </button>
            <button className="mt-2 min-h-[44px] w-full rounded-xl text-sm font-black text-[#a89bb8]" onClick={onClose} type="button">
               Cancel
            </button>
         </div>
      </div>
   );
}

export default function CallTodaySection({ preview }: { preview?: CallTodayPreview }) {
   const [state, setState] = useState<CallQueueState | null>(preview ? preview.state : null);
   const [failed, setFailed] = useState(false);
   const [busy, setBusy] = useState<string | null>(null);
   const [rowError, setRowError] = useState<string | null>(null);
   const [reached, setReached] = useState<CallRow | null>(
      preview?.reachedFor ? (preview.state?.rows.find((r) => r.loan_id === preview.reachedFor) ?? null) : null
   );
   const [sheetFailed, setSheetFailed] = useState(false);
   const [done, setDone] = useState<string | null>(null);
   const today = manilaToday(preview?.now ?? new Date());

   const load = useCallback(async () => {
      if (preview) return;
      const s = await loadCallQueue();
      setFailed(s == null);
      if (s) setState(s);
   }, [preview]);
   useEffect(() => {
      void load();
   }, [load]);

   const drop = (row: CallRow, said: string) => {
      setState((s) => (s ? { ...s, rows: s.rows.filter((r) => r.loan_id !== row.loan_id) } : s));
      setDone(said);
   };
   const save = async (row: CallRow, outcome: CallOutcome, day?: string, note?: string) => {
      setBusy(row.loan_id);
      setRowError(null);
      setSheetFailed(false);
      const status = preview ? 'saved' : await markCall(row.loan_id, outcome, day ?? null, note ?? null);
      setBusy(null);
      if (status === 'saved' || status === 'closed') {
         setReached(null);
         drop(
            row,
            status === 'closed'
               ? `${row.name}: already paid.`
               : outcome === 'reached'
                 ? `${row.name}: off the list until ${shortDay(day ?? today)}.`
                 : outcome === 'no_answer'
                   ? `${row.name}: back tomorrow.`
                   : `${row.name}: number marked wrong. The team chat was told.`
         );
      } else if (status === 'off') {
         setReached(null);
         setState((s) => (s ? { ...s, on: false, rows: [] } : s));
      } else if (outcome === 'reached') {
         setSheetFailed(true);
      } else {
         setRowError(row.loan_id);
      }
   };
   const onTap = (row: CallRow, outcome: CallOutcome) => {
      if (outcome === 'reached') {
         setSheetFailed(false);
         setReached(row);
      } else void save(row, outcome);
   };

   const rows = state?.rows ?? [];
   return (
      <section className="mx-auto max-w-[1100px] space-y-4" data-testid="call-today">
         <div>
            <h2 className="text-2xl font-black text-white sm:text-3xl">
               Call today {state?.on && rows.length ? <span className="text-[#a89bb8]">{rows.length}</span> : null}
            </h2>
            {state?.on ? (
               <p className="mt-1 max-w-2xl text-base text-[#a89bb8]">
                  Call, then tap what happened. Nobody gets a message from this page.
               </p>
            ) : null}
         </div>
         {failed ? (
            <div className="rounded-2xl border border-red-900 bg-red-950 p-4">
               <p className="text-base font-bold text-red-300">Could not load the calls.</p>
               <button
                  className="mt-2 min-h-[44px] rounded-xl border border-[#3d1f6e] px-4 text-sm font-black text-[#c9bde0]"
                  onClick={() => void load()}
                  type="button"
               >
                  Try again
               </button>
            </div>
         ) : null}
         {!state && !failed ? <p className="text-lg text-[#a89bb8]">Loading…</p> : null}
         {state && !state.allowed ? <p className="text-lg text-[#a89bb8]">This page is for the team.</p> : null}
         {state?.allowed && !state.on ? (
            <p className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-lg font-black text-white" data-testid="call-off">
               The call page is off.
            </p>
         ) : null}
         {done ? (
            <p className="rounded-xl border border-[#2a1453] bg-[#1c0a3a] px-4 py-2 text-sm font-bold text-emerald-300" role="status">
               {done}
            </p>
         ) : null}
         {state?.on && !rows.length ? (
            <p className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-lg font-black text-white" data-testid="call-empty">
               No calls today.
            </p>
         ) : null}
         {state?.on && rows.length ? (
            <>
               {/* Phone: cards */}
               <ul className="space-y-3 min-[900px]:hidden">
                  {rows.map((row) => (
                     <li
                        className="space-y-3 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4"
                        data-testid="call-row"
                        key={row.loan_id}
                     >
                        <div className="flex items-start justify-between gap-3">
                           <div className="min-w-0 space-y-1">
                              <Tag row={row} />
                              <p className="break-words text-xl font-black text-white">{row.name}</p>
                           </div>
                           <p className="shrink-0 text-xl font-black text-white">{usd(row.owed)}</p>
                        </div>
                        <div className="space-y-0.5">
                           <Facts row={row} />
                           {!row.phone ? <p className="text-sm font-black text-[#c9bde0]">No number</p> : null}
                        </div>
                        <MainAction row={row} />
                        <Outcomes busy={busy === row.loan_id} onTap={onTap} row={row} />
                        {rowError === row.loan_id ? <p className="text-sm font-bold text-red-300">Could not save. Try again.</p> : null}
                     </li>
                  ))}
               </ul>
               {/* From 900 px: a table */}
               <table className="hidden w-full border-separate border-spacing-y-2 min-[900px]:table">
                  <thead>
                     <tr className="text-left text-xs font-black uppercase tracking-wide text-[#a89bb8]">
                        <th className="px-4 py-1">Who</th>
                        <th className="px-4 py-1">Owes</th>
                        <th className="px-4 py-1">When</th>
                        <th className="w-[230px] px-4 py-1">Call</th>
                        <th className="w-[370px] px-4 py-1">After the call</th>
                     </tr>
                  </thead>
                  <tbody>
                     {rows.map((row) => (
                        <tr className="bg-[#1c0a3a] align-top" data-testid="call-table-row" key={row.loan_id}>
                           <td className="rounded-l-2xl border-y border-l border-[#2a1453] px-4 py-3">
                              <p className="text-lg font-black text-white">{row.name}</p>
                              <Tag row={row} />
                           </td>
                           <td className="border-y border-[#2a1453] px-4 py-3 text-lg font-black text-white">{usd(row.owed)}</td>
                           <td className="border-y border-[#2a1453] px-4 py-3">
                              <Facts row={row} />
                           </td>
                           <td className="border-y border-[#2a1453] px-4 py-3">
                              {!row.phone ? <p className="mb-1 text-sm font-black text-[#c9bde0]">No number</p> : null}
                              <MainAction compact row={row} />
                           </td>
                           <td className="rounded-r-2xl border-y border-r border-[#2a1453] px-4 py-3">
                              <Outcomes busy={busy === row.loan_id} compact onTap={onTap} row={row} />
                              {rowError === row.loan_id ? (
                                 <p className="mt-1 text-sm font-bold text-red-300">Could not save. Try again.</p>
                              ) : null}
                           </td>
                        </tr>
                     ))}
                  </tbody>
               </table>
            </>
         ) : null}
         {reached ? (
            <ReachedSheet
               busy={busy === reached.loan_id}
               failed={sheetFailed}
               onClose={() => setReached(null)}
               onSave={(day, note) => void save(reached, 'reached', day, note)}
               row={reached}
               today={today}
            />
         ) : null}
      </section>
   );
}
