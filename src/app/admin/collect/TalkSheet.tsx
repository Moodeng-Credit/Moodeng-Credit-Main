'use client';

import { useState } from 'react';

import { shortDay } from '@/app/admin/charts/chartModel';
import type { Talk } from '@/app/admin/collect/collectData';
import { TALK_OUTCOMES, type TalkOutcome } from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import { addDays, type CallRow, type PromiseChoice, promiseDay } from '@/lib/callQueue';

// Admin → Collect → "Talked to them": what happened, the day they will pay, a short note. Nothing here messages the
// borrower or moves the due date.

const CHIP = 'min-h-[44px] rounded-full px-4 text-sm font-black';
const chipClass = (on: boolean) =>
   `${CHIP} ${on ? 'bg-[#8336f0] text-white' : 'border border-[#3d1f6e] text-[#c9bde0] hover:bg-[#2a1453]'}`;
const DAYS: Array<{ id: PromiseChoice; label: string }> = [
   { id: 'today', label: 'Today' },
   { id: 'tomorrow', label: 'Tomorrow' },
   { id: 'in3', label: 'In 3 days' },
   { id: 'pick', label: 'Pick a date' }
];

/** What saving also does on today's call list, so nobody is surprised. Null when it does nothing there. */
function listWords(outcome: TalkOutcome | null, day: string | null, call: CallRow | undefined): string | null {
   if (!call) return null;
   if (outcome === 'will_pay' && day) return `Also off today’s call list until ${shortDay(day)}.`;
   if (outcome === 'no_answer') return 'Also marked on today’s call list. Back tomorrow.';
   if (outcome === 'wrong_number' && call.phone) return 'Also marks the number wrong on the call list and tells the team chat.';
   return null;
}

export default function TalkSheet({
   row,
   name,
   today,
   call,
   onSave,
   onClose
}: {
   row: BookRow;
   name: string;
   today: string;
   call: CallRow | undefined;
   /** Rejects with the words to show when it could not be saved. */
   onSave: (row: BookRow, talk: Talk) => Promise<void>;
   onClose: () => void;
}) {
   const [outcome, setOutcome] = useState<TalkOutcome | null>(null);
   const [choice, setChoice] = useState<PromiseChoice | null>(null);
   const [picked, setPicked] = useState<string | null>(null);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   const day = outcome === 'will_pay' ? promiseDay(choice, today, picked) : null;
   const extra = listWords(outcome, day, call);

   const close = () => {
      if (note.trim() && !window.confirm('Close without saving your note?')) return;
      onClose();
   };
   const save = async () => {
      if (!outcome || busy) return;
      setBusy(true);
      setFailed(null);
      try {
         await onSave(row, { outcome, promisedOn: day, note });
      } catch (error) {
         setFailed(error instanceof Error ? error.message : 'Could not save it. Try again.');
         setBusy(false);
      }
   };

   return (
      <div
         aria-labelledby="talk-title"
         aria-modal="true"
         className="fixed inset-0 z-50 !mt-0 flex items-end justify-center bg-black/60 min-[900px]:items-center"
         onKeyDown={(event) => {
            if (event.key === 'Escape' && !busy) close();
         }}
         role="dialog"
      >
         <div className="max-h-full w-full max-w-[480px] overflow-y-auto rounded-t-3xl border border-[#2a1453] bg-[#1c0a3a] p-5 pb-8 min-[900px]:rounded-3xl min-[900px]:pb-5">
            <h3 className="text-xl font-black text-white" id="talk-title">
               Talked to {name}
            </h3>
            <p className="mt-4 text-sm font-black text-[#c9bde0]">What happened?</p>
            <div className="mt-2 flex flex-wrap gap-2">
               {TALK_OUTCOMES.map((option, i) => (
                  <button
                     aria-pressed={outcome === option.id}
                     autoFocus={i === 0}
                     className={chipClass(outcome === option.id)}
                     key={option.id}
                     onClick={() => setOutcome(option.id)}
                     type="button"
                  >
                     {option.label}
                  </button>
               ))}
            </div>
            {outcome === 'will_pay' ? (
               <>
                  <p className="mt-4 text-sm font-black text-[#c9bde0]">Will pay on</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                     {DAYS.map((option) => (
                        <button
                           aria-pressed={choice === option.id}
                           className={chipClass(choice === option.id)}
                           key={option.id}
                           onClick={() => setChoice(option.id)}
                           type="button"
                        >
                           {option.label}
                        </button>
                     ))}
                  </div>
                  {choice === 'pick' ? (
                     <input
                        aria-label="Pick a date"
                        className="mt-3 min-h-[44px] w-full rounded-xl border border-[#3d1f6e] bg-[#120429] px-3 text-base text-white"
                        max={addDays(today, 60)}
                        min={today}
                        onChange={(event) => setPicked(event.target.value || null)}
                        type="date"
                        value={picked ?? ''}
                     />
                  ) : null}
               </>
            ) : null}
            <label className="mt-4 block text-sm font-black text-[#c9bde0]" htmlFor="talk-note">
               Note
            </label>
            <textarea
               className="mt-2 w-full rounded-xl border border-[#3d1f6e] bg-[#120429] p-3 text-base text-white"
               id="talk-note"
               maxLength={300}
               onChange={(event) => setNote(event.target.value)}
               placeholder="What did they say?"
               rows={2}
               value={note}
            />
            <p className="mt-2 text-sm text-[#a89bb8]">{extra ?? 'Only saved for the team.'} The due date stays the same.</p>
            {failed ? (
               <p className="mt-2 text-sm font-bold text-red-300" role="alert">
                  {failed}
               </p>
            ) : null}
            <button
               className="mt-4 flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#8336f0] px-4 text-lg font-black text-white hover:opacity-90 disabled:opacity-50"
               disabled={busy || !outcome || (outcome === 'will_pay' && !day)}
               onClick={() => void save()}
               type="button"
            >
               {busy ? 'Saving…' : 'Save'}
            </button>
            <button
               className="mt-2 min-h-[44px] w-full rounded-xl text-sm font-black text-[#a89bb8]"
               disabled={busy}
               onClick={close}
               type="button"
            >
               Cancel
            </button>
         </div>
      </div>
   );
}
