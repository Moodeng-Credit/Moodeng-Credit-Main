import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

import type { Note } from '@/app/admin/agencies/agenciesModel';

// One action at a time for the whole Agencies tab, and one line of answer per place (a company, a person, a list).
// Plain state on purpose, not a query-cache mutation: one of the answers is a private link that is shown once.

/** The look of every input on the tab. */
export const FIELD =
   'mt-1 block min-h-[44px] w-full min-w-0 rounded-xl border border-[#3d1f6e] bg-[#120429] px-3 py-2 text-base text-white disabled:opacity-60';

export const PREVIEW_NOTE: Note = { tone: 'warn', text: 'Preview: nothing is saved.' };

type RunResult<T> = { ok: true; reply: T } | { ok: false };
export type AgencyActions = {
   preview: boolean;
   /** An action is running: every button waits. */
   busy: boolean;
   notes: Record<string, Note>;
   run: <T>(place: string, call: () => Promise<T>, answer: (reply: T) => Note | null) => Promise<RunResult<T>>;
   clearNotes: () => void;
};

export const useAgencyActionsState = (preview: boolean, onSaved: () => void): AgencyActions => {
   const [busy, setBusy] = useState(false);
   const [notes, setNotes] = useState<Record<string, Note>>({});
   const running = useRef(false);

   const run = useCallback<AgencyActions['run']>(
      async (place, call, answer) => {
         const say = (note: Note | null) =>
            setNotes((all) => {
               const next = { ...all };
               if (note) next[place] = note;
               else delete next[place];
               return next;
            });
         if (preview) {
            say(PREVIEW_NOTE);
            return { ok: false };
         }
         if (running.current) return { ok: false };
         running.current = true;
         setBusy(true);
         say(null);
         try {
            const reply = await call();
            say(answer(reply));
            onSaved();
            return { ok: true, reply };
         } catch (error) {
            say({ tone: 'bad', text: error instanceof Error ? error.message : 'That did not work. Try again.' });
            return { ok: false };
         } finally {
            running.current = false;
            setBusy(false);
         }
      },
      [preview, onSaved]
   );
   const clearNotes = useCallback(() => setNotes({}), []);

   return useMemo(() => ({ preview, busy, notes, run, clearNotes }), [preview, busy, notes, run, clearNotes]);
};

export const AgencyActionsContext = createContext<AgencyActions | null>(null);

export const useAgencyActions = (): AgencyActions => {
   const actions = useContext(AgencyActionsContext);
   if (!actions) throw new Error('useAgencyActions needs AgencyActionsContext');
   return actions;
};
