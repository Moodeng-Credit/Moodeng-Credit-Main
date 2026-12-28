import { useState } from 'react';

import { useSearchParams } from 'react-router-dom';

import { useLiveSeries } from '@/app/admin/charts/chartKit';
import { secondaryButton } from '@/app/admin/creditLineUi';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import NoteReminder from '@/app/admin/NoteReminder';
import { PageIcon } from '@/app/admin/PageIcon';
import {
   finishTeamNote,
   isNoteDue,
   loadOpenTeamNotes,
   noteTitle,
   noteToday,
   type OpenTeamNote,
   remindTeamNote
} from '@/app/admin/teamNotesApi';
import PersonLink from '@/app/admin/trail/PersonLink';

// Admin → Team notes: every note the team still has open, on every account, in one list. Notes whose day came are
// first (?kind=today, also on Home), then what a person typed: the promises and the "ask about this" lines.
// "Sorted" takes a note off, here and on their page.
// Never recorded: names and notes (ph-no-capture: PostHog, data-clarity-mask: Clarity).

type Kind = 'today' | OpenTeamNote['source'];
const KINDS: Array<{ id: Kind; label: string; what: string }> = [
   { id: 'today', label: 'For today', what: 'You asked to be reminded of these. They stay here until sorted or moved to another day.' },
   { id: 'person', label: 'Written by us', what: 'What was agreed, and what still has to be asked or done.' },
   { id: 'approved', label: 'Open when approved', what: 'Saved by itself when somebody was approved with something still missing.' },
   { id: 'old_loan', label: 'Old loan to pay back', what: 'Mahjid program: the old loan is closed and still has to be repaid.' },
   { id: 'chat', label: 'Answers on Messenger', what: 'Saved by itself: what we asked in the chat and what they answered, in their words.' }
];
const nameOf = (note: OpenTeamNote) => note.name || (note.username ? `@${note.username}` : 'No name');

export default function TeamNotesSection() {
   const notes = useLiveSeries([], loadOpenTeamNotes);
   const [params, setParams] = useSearchParams();
   const picked = params.get('kind');
   const [search, setSearch] = useState('');
   const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
   const [busy, setBusy] = useState<string | null>(null);
   const [failed, setFailed] = useState<string | null>(null);

   const open = (notes.data ?? []).filter((note) => !gone.has(note.id));
   const today = noteToday();
   const of = (kind: Kind) => open.filter((note) => (kind === 'today' ? isNoteDue(note, today) : note.source === kind));
   const kind = KINDS.find((k) => k.id === picked) ?? KINDS.find((k) => of(k.id).length) ?? KINDS[0];
   const words = search.trim().toLowerCase().replace(/^@/, '');
   // A search looks through every kind.
   const shown = words
      ? open.filter((note) =>
           [note.name, note.username, note.reason, ...note.lines.map((line) => line.text)].some((text) =>
              (text ?? '').toLowerCase().includes(words)
           )
        )
      : of(kind.id);
   const trail = { label: 'Team notes', ids: shown.map((note) => note.userId) };

   const save = async (note: OpenTeamNote, work: () => Promise<unknown>, after: () => void) => {
      setBusy(note.id);
      setFailed(null);
      try {
         await work();
         after();
         homeWorkDone('notes');
      } catch {
         setFailed(`Could not save that for ${nameOf(note)}. Try again.`);
      } finally {
         setBusy(null);
      }
   };

   return (
      <section className="ph-no-capture space-y-5" data-clarity-mask="true" data-testid="team-notes-list">
         <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
               <h2 className="text-3xl font-black text-white">
                  <PageIcon tab="team-notes" />
                  Team notes
               </h2>
               <p className="mt-1 text-sm text-[#a89bb8]">Every open note, on every account. The borrower never sees them.</p>
            </div>
            <input
               aria-label="Find a person or a word"
               className="w-full rounded-xl border border-[#3d1f6e] bg-[#241044] px-4 py-3 text-base font-bold text-white placeholder:text-[#6f6385] min-[700px]:w-80"
               onChange={(event) => setSearch(event.target.value)}
               placeholder="Find a person or a word"
               type="search"
               value={search}
            />
         </div>

         {notes.state === 'failed' ? (
            <div role="alert">
               <p className="text-lg font-black text-red-300">Could not load the notes.</p>
               <button className={`${secondaryButton} mt-3`} onClick={notes.reload} type="button">
                  Try again
               </button>
            </div>
         ) : !notes.data ? (
            <p className="text-lg text-[#a89bb8]">Loading…</p>
         ) : (
            <>
               <div aria-label="Kind of note" className="flex flex-wrap gap-2" role="group">
                  {KINDS.filter((k) => k.id !== 'today' || k.id === kind.id || of('today').length).map((k) => (
                     <button
                        aria-pressed={!words && k.id === kind.id}
                        className={`rounded-full px-4 py-1.5 text-sm font-black ${!words && k.id === kind.id ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                        key={k.id}
                        onClick={() => {
                           setSearch('');
                           setParams({ kind: k.id }, { replace: true });
                        }}
                        type="button"
                     >
                        {k.label} {of(k.id).length}
                     </button>
                  ))}
               </div>
               {words ? null : <p className="text-sm text-[#a89bb8]">{kind.what}</p>}
               {failed ? (
                  <p className="font-bold text-red-300" role="alert">
                     {failed}
                  </p>
               ) : null}
               {shown.length ? (
                  <ul className="space-y-3">
                     {shown.map((note) => (
                        <li className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4" key={note.id}>
                           <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0">
                                 <p className="text-lg font-black text-white">
                                    <PersonLink className="break-words hover:underline" trail={trail} userId={note.userId}>
                                       {nameOf(note)}
                                    </PersonLink>
                                 </p>
                                 <p className="text-sm text-[#a89bb8]">{noteTitle(note)}</p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                 <NoteReminder
                                    button={secondaryButton}
                                    disabled={busy !== null}
                                    field="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white"
                                    note={note}
                                    onPick={(on) => void save(note, () => remindTeamNote(note.id, on), notes.reload)}
                                 />
                                 <button
                                    className={secondaryButton}
                                    disabled={busy !== null}
                                    onClick={() =>
                                       void save(
                                          note,
                                          () => finishTeamNote(note.id),
                                          () => setGone((prev) => new Set(prev).add(note.id))
                                       )
                                    }
                                    type="button"
                                 >
                                    {busy === note.id ? 'Saving…' : 'Sorted'}
                                 </button>
                              </div>
                           </div>
                           <ul className="mt-2 list-disc space-y-1 pl-5 text-base text-white">
                              {note.lines.map((line, i) => (
                                 <li className="break-words" key={`${line.key}-${i}`}>
                                    {line.text}
                                 </li>
                              ))}
                           </ul>
                           {note.reason ? <p className="mt-1 break-words text-sm text-[#a89bb8]">Why it was OK: {note.reason}</p> : null}
                        </li>
                     ))}
                  </ul>
               ) : (
                  <p className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-lg font-black text-[#a89bb8]">
                     {words ? 'No note matches that.' : 'Nothing open here.'}
                  </p>
               )}
            </>
         )}
      </section>
   );
}
