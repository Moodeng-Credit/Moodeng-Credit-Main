import { noteTitle, type TeamNote } from '@/app/admin/teamNotesApi';

// What the team wrote about this person, on their row: a deal already made ("due Dec 25, no fee") has to be seen
// before anyone writes or calls. The first lines show; the rest opens.

const FIRST = 2;

export default function RowNotes({ notes }: { notes: TeamNote[] }) {
   if (!notes.length) return null;
   // What a person typed comes before what the system wrote by itself.
   const lines = [...notes]
      .sort((a, b) => Number(b.source === 'person') - Number(a.source === 'person'))
      .flatMap((note) => note.lines.map((line, i) => ({ key: `${note.id}-${i}`, text: line.text, title: noteTitle(note) })));
   const rest = lines.slice(FIRST);
   const item = (line: (typeof lines)[number]) => (
      <li className="break-words" key={line.key} title={line.title}>
         {line.text}
      </li>
   );
   return (
      <div className="mt-3 rounded-xl bg-amber-950 px-3 py-2 text-sm text-amber-300" data-testid="row-notes">
         <p className="font-black">Team notes</p>
         <ul className="mt-0.5 list-disc space-y-0.5 pl-5">{lines.slice(0, FIRST).map(item)}</ul>
         {rest.length ? (
            <details>
               <summary className="mt-1 cursor-pointer font-bold underline underline-offset-4">
                  {rest.length} more {rest.length === 1 ? 'line' : 'lines'}
               </summary>
               <ul className="mt-1 list-disc space-y-0.5 pl-5">{rest.map(item)}</ul>
            </details>
         ) : null}
      </div>
   );
}
