'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Moon, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';

import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import {
   addDays,
   type CallOutcome,
   type CallQueueState,
   type CallRow,
   lineText,
   loadCallQueue,
   manilaToday,
   markCall,
   markNumberRight,
   messageTarget,
   over30Text,
   phoneText,
   type PromiseChoice,
   promiseDay,
   rowTag,
   shortDay,
   triedText,
   usd,
   whenText
} from '@/lib/callQueue';
import { mahjidLabel, missedCallComesBack } from '@/lib/followUpBoard';

// Money → Call today (/admin/call-today; switch call_queue). Phone-first: the person calling holds the phone. One row
// per borrower: the number is the row's one big button (tap to call); after the call one tap says what happened.
// Cards on a phone, a table from 900 px. Dark classes only: the light admin look remaps them.
// Never recorded: numbers, names and call notes (ph-no-capture: PostHog, data-clarity-mask: Clarity; the RPC bodies are
// dropped from replays in src/lib/analytics/replayMasking.ts).

/** undoFor: user_id of a row just marked "wrong number" (the screenshot of the Undo state). */
export type CallTodayPreview = { state: CallQueueState | null; reachedFor?: string; undoFor?: string; now?: Date };

const TAG_TONE: Record<CallRow['kind'], string> = {
   asked: 'bg-[#8336f0] text-white',
   promised: 'border border-amber-800 bg-amber-950 text-amber-300',
   due: 'border border-sky-800 bg-sky-950 text-sky-300',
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

function Facts({ row, today }: { row: CallRow; today: string }) {
   const line = lineText(row);
   return (
      <>
         <p className={`text-sm font-bold ${row.days_late >= 3 ? 'text-amber-300' : 'text-[#c9bde0]'}`}>
            {whenText(row, today)}
            {line ? <span className="font-semibold text-[#a89bb8]"> · {line}</span> : null}
         </p>
         {row.night ? (
            <p className="flex items-center gap-1.5 text-sm font-black text-amber-300">
               <Moon aria-hidden className="size-4 shrink-0" strokeWidth={2.6} />
               Night shift: call after 5 pm
            </p>
         ) : null}
         <p className="text-sm text-[#a89bb8]">{triedText(row.tried)}</p>
         {row.by_mahjid !== undefined ? (
            <p className={`text-sm font-bold ${row.by_mahjid ? 'text-amber-300' : 'text-[#a89bb8]'}`} data-testid="call-mahjid">
               {mahjidLabel(row.by_mahjid)}
            </p>
         ) : null}
      </>
   );
}

/** "No number" / "Number is wrong", and right after the tap "Marked wrong · Undo". Nothing for a row with a number. */
function NumberNote({
   row,
   undo,
   busy,
   onUndo,
   className = ''
}: {
   row: CallRow;
   undo: boolean;
   busy: boolean;
   onUndo: (row: CallRow) => void;
   className?: string;
}) {
   if (row.phone) return null;
   if (row.phone_wrong && undo) {
      return (
         <p className={`text-sm font-black text-[#c9bde0] ${className}`} data-testid="call-undo">
            Marked wrong ·{' '}
            <button
               className="min-h-[44px] px-1 font-black text-[#b794f6] underline disabled:opacity-50"
               disabled={busy}
               onClick={() => onUndo(row)}
               type="button"
            >
               Undo
            </button>
         </p>
      );
   }
   return (
      <p
         className={`text-sm font-black ${row.phone_wrong ? 'text-amber-300' : 'text-[#c9bde0]'} ${className}`}
         data-testid="call-no-number"
      >
         {row.phone_wrong ? 'Number is wrong' : 'No number'}
      </p>
   );
}

/** The row's one main action: call, else message on their line, else open their account. */
function MainAction({
   row,
   trail,
   compact = false,
   helper = false
}: {
   row: CallRow;
   trail: PersonLinkTrail;
   compact?: boolean;
   helper?: boolean;
}) {
   const cls = compact ? `${MAIN_BTN} !min-h-[44px] whitespace-nowrap !text-base` : MAIN_BTN;
   if (row.phone) {
      return (
         <a className={cls} href={`tel:${row.phone}`} data-testid="call-tel">
            <Phone aria-hidden className="size-5 shrink-0" strokeWidth={2.6} /> {phoneText(row.phone)}
         </a>
      );
   }
   // The follow-up helper has no admin pages and no Page inbox: her own lists carry the message buttons.
   if (helper) {
      return (
         <p className="text-base font-bold text-[#c9bde0]" data-testid="call-helper-no-number">
            Message them from your Overdue or Soon list.
         </p>
      );
   }
   const target = messageTarget(row);
   if (!target) {
      return (
         <PersonLink className={cls} trail={trail} userId={row.user_id}>
            Open account
         </PersonLink>
      );
   }
   return target.line === 'messenger' ? (
      <a className={cls} href={target.href} target="_blank" rel="noreferrer" data-testid="call-message">
         {target.label}
      </a>
   ) : (
      <Link className={cls} to={target.href} data-testid="call-message">
         {target.label}
      </Link>
   );
}

/** Opens their page for the team. Plain text for the follow-up helper, who has no admin pages. */
function Name({ row, trail, helper }: { row: CallRow; trail: PersonLinkTrail; helper: boolean }) {
   if (helper) return <>{row.name}</>;
   return (
      <PersonLink className="hover:underline" trail={trail} userId={row.user_id}>
         {row.name}
      </PersonLink>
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
         {row.phone ? (
            <button className={btn} disabled={busy} onClick={() => onTap(row, 'wrong_number')} type="button">
               Wrong number
            </button>
         ) : null}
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

/** helper: mounted on the follow-up helper's own page (/follow-up, "Calls" tab): no links into the admin pages. */
export default function CallTodaySection({
   preview,
   helper = false,
   onSaved
}: {
   preview?: CallTodayPreview;
   helper?: boolean;
   /** A tap was saved: the follow-up page shows its little film. */
   onSaved?: (outcome: CallOutcome, day: string | null) => void;
}) {
   const [state, setState] = useState<CallQueueState | null>(preview ? preview.state : null);
   const [failed, setFailed] = useState(false);
   const [busy, setBusy] = useState<string | null>(null);
   const [rowError, setRowError] = useState<string | null>(null);
   const [reached, setReached] = useState<CallRow | null>(
      preview?.reachedFor ? (preview.state?.rows.find((r) => r.loan_id === preview.reachedFor) ?? null) : null
   );
   const [sheetFailed, setSheetFailed] = useState(false);
   const [done, setDone] = useState<string | null>(null);
   /** Rows marked wrong on this visit: they show "Marked wrong · Undo" (until reload), with the number to put back. */
   const [undo, setUndo] = useState<Record<string, string | null>>(preview?.undoFor ? { [preview.undoFor]: null } : {});
   const today = manilaToday(preview?.now ?? new Date());

   /** The newest read while it is under way: an older one that comes in after it is left out. */
   const reading = useRef<symbol | null>(null);
   const load = useCallback(async () => {
      if (preview) return;
      const mine = Symbol('read');
      reading.current = mine;
      const s = await loadCallQueue(helper);
      if (reading.current !== mine) return;
      reading.current = null;
      setFailed(s == null);
      if (s) setState(s);
   }, [preview, helper]);
   useEffect(() => {
      void load();
   }, [load]);
   // Somebody who just paid, or whose loan was marked "not counted" (that only writes to the log), leaves the list by
   // itself. Only inside the admin: the follow-up helper's page has no live updates.
   useAdminLiveReload(['loans', 'admin_audit_logs'], load);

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
      // A list read before this tap would put the person back: read it again instead.
      if (reading.current) void load();
      if (status === 'saved') onSaved?.(outcome, day ?? null);
      if (status === 'saved' && outcome === 'wrong_number') {
         // The row stays: no number now, their chat line instead; "Undo" right here.
         setUndo((u) => ({ ...u, [row.user_id]: row.phone }));
         setState((s) =>
            s ? { ...s, rows: s.rows.map((r) => (r.user_id === row.user_id ? { ...r, phone: null, phone_wrong: true } : r)) } : s
         );
         setDone(`${row.name}: number marked wrong. The team chat was told.`);
      } else if (status === 'saved' || status === 'closed') {
         setReached(null);
         drop(
            row,
            status === 'closed'
               ? `${row.name}: already paid.`
               : outcome === 'reached'
                 ? `${row.name}: off the list until ${shortDay(day ?? today)}.`
                 : helper && missedCallComesBack()
                   ? `${row.name}: call again this evening, from your Overdue or Soon list.`
                   : `${row.name}: back tomorrow.`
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
   const undoWrong = async (row: CallRow) => {
      setBusy(row.loan_id);
      setRowError(null);
      const status = preview ? 'saved' : await markNumberRight(row.user_id);
      setBusy(null);
      if (status === 'error') return setRowError(row.loan_id);
      const phone = undo[row.user_id] ?? null;
      setUndo((u) => {
         const next = { ...u };
         delete next[row.user_id];
         return next;
      });
      setDone(`${row.name}: number back.`);
      if (preview) {
         setState((s) =>
            s ? { ...s, rows: s.rows.map((r) => (r.user_id === row.user_id ? { ...r, phone, phone_wrong: false } : r)) } : s
         );
      } else void load();
   };
   const onTap = (row: CallRow, outcome: CallOutcome) => {
      if (outcome === 'reached') {
         setSheetFailed(false);
         setReached(row);
      } else void save(row, outcome);
   };

   const rows = state?.rows ?? [];
   const trail: PersonLinkTrail = { label: 'Call today', ids: rows.map((r) => r.user_id) };
   return (
      <section className="ph-no-capture mx-auto max-w-[1100px] space-y-4" data-clarity-mask="true" data-testid="call-today">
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
               {/* Phone: cards. The helper's page is one narrow column on a computer too, so there it is always cards. */}
               <ul className={helper ? 'space-y-3' : 'space-y-3 min-[900px]:hidden'}>
                  {rows.map((row) => (
                     <li
                        className="space-y-3 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4"
                        data-testid="call-row"
                        key={row.loan_id}
                     >
                        <div className="flex items-start justify-between gap-3">
                           <div className="min-w-0 space-y-1">
                              <Tag row={row} />
                              <p className="break-words text-xl font-black text-white">
                                 <Name helper={helper} row={row} trail={trail} />
                              </p>
                           </div>
                           <p className="shrink-0 text-xl font-black text-white">{usd(row.owed)}</p>
                        </div>
                        <div className="space-y-0.5">
                           <Facts row={row} today={today} />
                           <NumberNote busy={busy === row.loan_id} onUndo={undoWrong} row={row} undo={row.user_id in undo} />
                        </div>
                        <MainAction helper={helper} row={row} trail={trail} />
                        <Outcomes busy={busy === row.loan_id} onTap={onTap} row={row} />
                        {rowError === row.loan_id ? <p className="text-sm font-bold text-red-300">Could not save. Try again.</p> : null}
                     </li>
                  ))}
               </ul>
               {/* From 900 px: a table */}
               {helper ? null : (
                  <table className="hidden w-full border-separate border-spacing-y-2 min-[900px]:table">
                     <thead>
                        <tr className="text-left text-xs font-black uppercase tracking-wide text-[#a89bb8]">
                           <th className="px-4 py-1">Who</th>
                           <th className="px-4 py-1">Due now</th>
                           <th className="px-4 py-1">When</th>
                           <th className="w-[230px] px-4 py-1">Call</th>
                           <th className="w-[370px] px-4 py-1">After the call</th>
                        </tr>
                     </thead>
                     <tbody>
                        {rows.map((row) => (
                           <tr className="bg-[#1c0a3a] align-top" data-testid="call-table-row" key={row.loan_id}>
                              <td className="rounded-l-2xl border-y border-l border-[#2a1453] px-4 py-3">
                                 <p className="text-lg font-black text-white">
                                    <Name helper={helper} row={row} trail={trail} />
                                 </p>
                                 <Tag row={row} />
                              </td>
                              <td className="border-y border-[#2a1453] px-4 py-3 text-lg font-black text-white">{usd(row.owed)}</td>
                              <td className="border-y border-[#2a1453] px-4 py-3">
                                 <Facts row={row} today={today} />
                              </td>
                              <td className="border-y border-[#2a1453] px-4 py-3">
                                 <NumberNote
                                    busy={busy === row.loan_id}
                                    className="mb-1"
                                    onUndo={undoWrong}
                                    row={row}
                                    undo={row.user_id in undo}
                                 />
                                 <MainAction compact helper={helper} row={row} trail={trail} />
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
               )}
            </>
         ) : null}
         {state?.on && over30Text(state.over30) ? (
            <p className="text-sm text-[#a89bb8]" data-testid="call-over-30">
               {over30Text(state.over30)}
            </p>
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
