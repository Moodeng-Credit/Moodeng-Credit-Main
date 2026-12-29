'use client';

import { useEffect, useState } from 'react';

import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import NoteReminder from '@/app/admin/NoteReminder';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { addTeamNote, finishTeamNote, loadTeamNotes, noteTitle, remindTeamNote, type TeamNote } from '@/app/admin/teamNotesApi';
import { CARD } from '@/app/admin/user/pageParts';

// The team's notes on an account: on their page, on the call sheet and in an opened loan request, so the next person to
// decide sees what was still open the last time.

const DARK = {
   title: 'text-base font-bold',
   dim: 'text-[13px] text-[#cfc6dd]',
   button:
      'inline-flex min-h-9 items-center rounded-lg border border-[#3d1f6e] px-3 text-[13px] font-semibold text-white hover:bg-[#241044] disabled:opacity-60',
   field: 'w-full rounded-lg border border-[#3d1f6e] bg-transparent px-3 py-2 text-sm text-white'
};
const LOOK = {
   /** Inside the first card of their page. */
   page: { ...DARK, box: 'mb-5 mt-5 border-t border-[#2a1453] pt-4 text-sm text-white' },
   /** On its own, on the call sheet. */
   card: { ...DARK, box: `${CARD} text-sm text-white` },
   /** In an opened loan request. */
   bento: { box: 'bento-box mt-3', title: '', dim: 'bento-dim', button: 'bento-btn', field: 'bento-field !py-2.5' }
};

export default function TeamNotes({ userId, look = 'page' }: { userId: string; look?: keyof typeof LOOK }) {
   const [notes, setNotes] = useState<TeamNote[] | null>(null);
   const [failed, setFailed] = useState<string | null>(null);
   const [text, setText] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   const c = LOOK[look];

   useEffect(() => {
      let live = true;
      setNotes(null);
      setFailed(null);
      setText(null);
      loadTeamNotes(userId).then(
         (n) => live && setNotes(n),
         () => live && setFailed('Could not load the notes.')
      );
      return () => {
         live = false;
      };
   }, [userId]);

   const run = async (work: () => Promise<TeamNote[]>) => {
      setBusy(true);
      setFailed(null);
      try {
         setNotes(await work());
         setText(null);
         homeWorkDone('notes');
      } catch {
         setFailed('Could not save. Try again.');
      } finally {
         setBusy(false);
      }
   };

   if (!notes && !failed) return null;
   /** Nothing to read: one line, with its button. */
   const none = notes?.length === 0 && text === null;
   return (
      <section
         aria-label="Team notes"
         className={`ph-no-capture ${c.box} ${none && look === 'card' ? '!py-2.5' : ''}`}
         data-clarity-mask="true"
         data-testid="team-notes"
      >
         <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={c.title}>
               <BentoIcon inline name="note" size={26} />
               Team notes
               {none ? <span className={`ml-2 font-normal ${c.dim}`}>None.</span> : null}
            </h3>
            {notes && text === null ? (
               <button className={c.button} onClick={() => setText('')} type="button">
                  Add a note
               </button>
            ) : null}
         </div>
         {notes?.map((n) => (
            <div className="mt-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2" data-note={n.source} key={n.id}>
               <div className="min-w-0 flex-1 basis-64">
                  <p className={c.dim}>{noteTitle(n)}</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                     {n.lines.map((l, i) => (
                        <li className="break-words" key={`${l.key}-${i}`}>
                           {l.text}
                        </li>
                     ))}
                  </ul>
                  {n.reason ? <p className={`mt-1 break-words ${c.dim}`}>Why it was OK: {n.reason}</p> : null}
               </div>
               <div className="flex flex-wrap items-center gap-2">
                  <NoteReminder
                     button={c.button}
                     disabled={busy}
                     field={c.field}
                     note={n}
                     onPick={(on) => void run(() => remindTeamNote(n.id, on))}
                  />
                  <button className={c.button} disabled={busy} onClick={() => void run(() => finishTeamNote(n.id))} type="button">
                     Sorted
                  </button>
               </div>
            </div>
         ))}
         {text !== null ? (
            <form
               className="mt-3"
               onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim()) void run(() => addTeamNote(userId, text));
               }}
            >
               <textarea
                  aria-label="Note for the team"
                  autoFocus
                  className={c.field}
                  maxLength={2000}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="One thing per line. The borrower never sees it."
                  rows={4}
                  value={text}
               />
               <div className="mt-2 flex flex-wrap gap-2">
                  <button className={c.button} disabled={busy || !text.trim()} type="submit">
                     Save note
                  </button>
                  <button className={c.button} disabled={busy} onClick={() => setText(null)} type="button">
                     Cancel
                  </button>
               </div>
            </form>
         ) : null}
         {failed ? (
            <p className="mt-2 font-bold" role="alert">
               {failed}
            </p>
         ) : null}
      </section>
   );
}
