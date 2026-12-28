'use client';

import { useId, useState } from 'react';

import { ChevronDown, NotebookPen } from 'lucide-react';

import { noteFlags, noteLines } from '@/app/admin/home/noteWords';
import { noteTitle, type TeamNote } from '@/app/admin/teamNotesApi';

// The team's note on a late person's row: a deal already made ("due Dec 25, no fee") has to be seen before anyone
// writes or calls. One line, with the words that matter in front of it; a tap shows every line.

export default function LateNote({ notes, name }: { notes: readonly TeamNote[]; name: string }) {
   const [open, setOpen] = useState(false);
   const all = useId();
   const lines = noteLines(notes, noteTitle);
   if (!lines.length) return null;
   const flags = noteFlags(lines);
   return (
      <div className="home-note" data-open={open ? '' : undefined} data-testid="row-notes">
         <button
            aria-controls={open ? all : undefined}
            aria-expanded={open}
            aria-label={`Team note about ${name}${open ? ', close' : ', read all'}`}
            className="home-note-line"
            onClick={() => setOpen(!open)}
            type="button"
         >
            <NotebookPen aria-hidden size={18} strokeWidth={2.4} />
            <b>Team note</b>
            {flags.map((flag) => (
               <span className="home-note-flag" key={flag}>
                  {flag}
               </span>
            ))}
            {open ? null : (
               <span className="home-note-text" title={lines[0].title}>
                  {lines[0].text}
               </span>
            )}
            <span className="home-note-more">
               {open ? 'Close' : lines.length > 1 ? `All ${lines.length} lines` : 'Read all'}
               <ChevronDown aria-hidden size={18} strokeWidth={2.6} />
            </span>
         </button>
         {open ? (
            <ul className="home-note-all" id={all}>
               {lines.map((line) => (
                  <li key={line.key} title={line.title}>
                     {line.text}
                  </li>
               ))}
            </ul>
         ) : null}
      </div>
   );
}
