import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchPaperNotes, savePaperNote } from '@/lib/papersApi';
import { PAPER_IDS, type PaperId } from '@/lib/papersStep';

/** The note next to a paper: what is saved, and what is being typed (null = the box is closed). */
export type NoteState = { saved: string; draft: string | null; busy?: boolean; failed?: boolean };
export const NO_NOTE: NoteState = { saved: '', draft: null };
/** Waiting this long for the saved notes is enough: the link shows anyway, and a late answer is put in. */
const READY_MS = 6000;

type Words = Partial<Record<PaperId, NoteState>>;

/**
 * The notes next to the papers (PapersStep). What they type is never lost quietly: it is saved by "Save", and also when
 * the box loses the keyboard, when the page is hidden (picking a photo can reload it) and when the step closes in any
 * way. Saves of one paper go one after the other, so an older text can never land on a newer one. None of it holds the
 * request back.
 */
export function usePaperNotes(preview: boolean, onSaved: (id: PaperId, removed: boolean) => void) {
   const told = useRef(onSaved);
   told.current = onSaved;
   const [words, setWords] = useState<Words>({});
   /** The saved notes are in (or took too long): until then "Add a note" would open an empty box over a saved one. */
   const [ready, setReady] = useState(preview);
   const now = useRef<Words>({});
   const alive = useRef(true);
   const sending = useRef<Partial<Record<PaperId, { text: string; done: Promise<boolean> }>>>({});

   const put = useCallback((id: PaperId, change: (n: NoteState) => NoteState) => {
      now.current = { ...now.current, [id]: change(now.current[id] ?? NO_NOTE) };
      if (alive.current) setWords(now.current);
   }, []);

   const send = useCallback(
      (id: PaperId, text: string): Promise<boolean> => {
         const before = sending.current[id];
         if (before?.text === text) return before.done;
         const done: Promise<boolean> = (before?.done ?? Promise.resolve(true))
            .then(() => preview || savePaperNote(id, text))
            .then((ok) => {
               if (sending.current[id]?.done === done) delete sending.current[id];
               if (ok) {
                  told.current(id, !text);
                  put(id, (n) => ({ ...n, saved: text }));
               }
               return ok;
            });
         sending.current[id] = { text, done };
         return done;
      },
      [preview, put]
   );

   /** Save what is typed without closing the box. */
   const keep = useCallback(
      (id: PaperId) => {
         const n = now.current[id];
         if (!n || n.draft === null) return;
         const text = n.draft.trim();
         if (text === (sending.current[id]?.text ?? n.saved)) return;
         void send(id, text).then((ok) => put(id, (x) => ({ ...x, failed: !ok && x.draft !== null })));
      },
      [put, send]
   );
   const keepAll = useCallback(() => PAPER_IDS.forEach(keep), [keep]);

   /** "Save": save and close. Anything typed while it was saving stays in the open box. */
   const save = useCallback(
      async (id: PaperId) => {
         const n = now.current[id];
         if (!n || n.draft === null || n.busy) return;
         const text = n.draft.trim();
         put(id, (x) => ({ ...x, busy: true, failed: false }));
         const ok = text === n.saved && !sending.current[id] ? true : await send(id, text);
         put(id, (x) => {
            if (!ok) return { ...x, busy: false, failed: true };
            return (x.draft ?? '').trim() === text ? { saved: text, draft: null } : { ...x, busy: false };
         });
      },
      [put, send]
   );

   const type = useCallback((id: PaperId, draft: string) => put(id, (n) => ({ ...n, draft, failed: false })), [put]);

   // What they wrote here earlier today, after a reload or "Change my request".
   useEffect(() => {
      if (preview) return undefined;
      let here = true;
      const timer = window.setTimeout(() => here && setReady(true), READY_MS);
      void fetchPaperNotes().then((saved) => {
         if (!here) return;
         for (const id of Object.keys(saved) as PaperId[])
            put(id, (n) => {
               // Saved here meanwhile: that is the newer one. Typed but not saved: what they type stays.
               if (n.saved || sending.current[id]) return n;
               return { ...n, saved: saved[id] ?? '', draft: n.draft === '' ? (saved[id] ?? '') : n.draft };
            });
         setReady(true);
      });
      return () => {
         here = false;
         window.clearTimeout(timer);
      };
   }, [preview, put]);

   // Leaving the step in any way (Send, back, the X, a swipe), or the page going out of view.
   useEffect(() => {
      alive.current = true;
      const hidden = () => document.visibilityState === 'hidden' && keepAll();
      document.addEventListener('visibilitychange', hidden);
      return () => {
         document.removeEventListener('visibilitychange', hidden);
         alive.current = false;
         keepAll();
      };
   }, [keepAll]);

   return { words, ready, type, save, keep };
}
