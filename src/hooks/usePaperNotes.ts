import { useCallback, useEffect, useRef, useState } from 'react';

import { dropUnsent, notesSettled, pendingNote, queueNote, unsentNotes } from '@/lib/paperNotesQueue';
import { fetchPaperNotes } from '@/lib/papersApi';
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
 * way. The saving itself is in paperNotesQueue.ts. None of it holds the request back.
 */
export function usePaperNotes(preview: boolean, onSaved: (id: PaperId, removed: boolean) => void) {
   const told = useRef(onSaved);
   told.current = onSaved;
   const [words, setWords] = useState<Words>({});
   /** The saved notes are in (or took too long): until then "Add a note" would open an empty box over a saved one. */
   const [ready, setReady] = useState(preview);
   const now = useRef<Words>({});
   const alive = useRef(true);

   const put = useCallback((id: PaperId, change: (n: NoteState) => NoteState) => {
      now.current = { ...now.current, [id]: change(now.current[id] ?? NO_NOTE) };
      if (alive.current) setWords(now.current);
   }, []);

   const send = useCallback(
      async (id: PaperId, text: string): Promise<boolean> => {
         const fresh = pendingNote(id) !== text;
         const ok = preview || (await queueNote(id, text));
         if (ok) {
            if (fresh) told.current(id, !text);
            put(id, (n) => ({ ...n, saved: text }));
         }
         return ok;
      },
      [preview, put]
   );

   /** Save what is typed without closing the box. */
   const keep = useCallback(
      (id: PaperId) => {
         const n = now.current[id];
         if (!n || n.draft === null) return;
         const text = n.draft.trim();
         if (text === (pendingNote(id) ?? n.saved)) return;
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
         let ok = text === n.saved && pendingNote(id) === undefined ? true : await send(id, text);
         // Changed and changed back while it saved: other words are on their way, so these go once more, last.
         while (ok && (now.current[id]?.draft ?? '').trim() === text && (pendingNote(id) ?? text) !== text) ok = await send(id, text);
         put(id, (x) => {
            if (!ok) return { ...x, busy: false, failed: true };
            return (x.draft ?? '').trim() === text ? { saved: text, draft: null } : { ...x, busy: false };
         });
      },
      [put, send]
   );

   const type = useCallback(
      (id: PaperId, draft: string) => {
         dropUnsent(id);
         put(id, (n) => ({ ...n, draft, failed: false }));
      },
      [put]
   );

   // What they wrote here earlier today, after a reload or "Change my request".
   useEffect(() => {
      if (preview) return undefined;
      let here = true;
      const timer = window.setTimeout(() => here && setReady(true), READY_MS);
      const load = async () => {
         // A save still on its way from before goes first, so what comes back is the newest.
         await notesSettled();
         const [saved, unsent] = [await fetchPaperNotes(), await unsentNotes()];
         if (!here) return;
         for (const id of Object.keys(saved) as PaperId[])
            put(id, (n) => {
               // Saved here meanwhile: that is the newer one. Typed but not saved: what they type stays.
               if (n.saved || pendingNote(id) !== undefined) return n;
               return { ...n, saved: saved[id] ?? '', draft: n.draft === '' ? (saved[id] ?? '') : n.draft };
            });
         // Could not be saved when they left: back in its box, saying so.
         for (const [id, text] of unsent) put(id, (n) => (n.draft === null ? { ...n, draft: text, failed: true } : n));
         setReady(true);
      };
      void load();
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

   /** Saved by something else than this box ("I don't have one" on the electric bill row): show it as their note. */
   const said = useCallback(
      (id: PaperId, text: string) => {
         dropUnsent(id);
         put(id, (n) => ({ ...n, saved: text, draft: null, failed: false }));
      },
      [put]
   );

   /**
    * Before something else writes on this paper's note: words that are not saved yet, or failed to, go (once more) first, so
    * they stay in what the team reads. False = they are still not saved.
    */
   const settle = useCallback(
      async (id: PaperId): Promise<boolean> => {
         await notesSettled();
         for (;;) {
            const n = now.current[id];
            const text = n?.draft?.trim();
            if (!n || text === undefined || text === n.saved) return true;
            const ok = await send(id, text);
            put(id, (x) => ({ ...x, failed: !ok && x.draft !== null }));
            if (!ok) return false;
         }
      },
      [put, send]
   );

   /** What this paper's note says now, saved or not. */
   const current = useCallback((id: PaperId): string => (now.current[id]?.draft ?? now.current[id]?.saved ?? '').trim(), []);

   return { words, ready, type, save, keep, said, settle, current };
}
