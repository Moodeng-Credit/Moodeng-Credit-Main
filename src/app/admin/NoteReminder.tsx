import { useState } from 'react';

import { noteToday, reminderWords, type TeamNote } from '@/app/admin/teamNotesApi';

// The day a team note comes back on Home. Nothing is sent to anyone.

export default function NoteReminder({
   note,
   disabled,
   button,
   field,
   onPick
}: {
   note: TeamNote;
   disabled: boolean;
   /** Classes, so it looks like the page it is on. */
   button: string;
   field: string;
   /** Saves it; null takes the day off. */
   onPick: (on: string | null) => void;
}) {
   const [open, setOpen] = useState(false);
   const [on, setOn] = useState('');
   const today = noteToday();
   const pick = (next: string | null) => {
      setOpen(false);
      onPick(next);
   };

   if (!open)
      return (
         <button
            className={button}
            disabled={disabled}
            onClick={() => {
               setOn(note.remindOn && note.remindOn >= today ? note.remindOn : '');
               setOpen(true);
            }}
            type="button"
         >
            {note.remindOn ? reminderWords(note.remindOn, today) : 'Remind us'}
         </button>
      );
   return (
      <form
         className="flex flex-wrap items-center gap-2"
         onSubmit={(event) => {
            event.preventDefault();
            if (on) pick(on);
         }}
      >
         <input
            aria-label="Show it on Home on this day"
            autoFocus
            className={field}
            min={today}
            onChange={(event) => setOn(event.target.value)}
            required
            style={{ width: 'auto' }}
            type="date"
            value={on}
         />
         <button className={button} disabled={disabled || !on} type="submit">
            Save day
         </button>
         {note.remindOn ? (
            <button className={button} disabled={disabled} onClick={() => pick(null)} type="button">
               No reminder
            </button>
         ) : null}
         <button className={button} onClick={() => setOpen(false)} type="button">
            Cancel
         </button>
      </form>
   );
}
