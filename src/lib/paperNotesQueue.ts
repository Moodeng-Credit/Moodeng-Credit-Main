import { savePaperNote, sessionUserId } from '@/lib/papersApi';
import type { PaperId } from '@/lib/papersStep';

// Saving the notes next to the papers, kept outside the screen: the step can be closed and opened again while a save is
// still on its way. Saves of one paper go one after the other, so an older text never lands on a newer one. A note that
// could not be saved after they left is kept here (this tab only) and put back in its box when they return.

type Pending = { text: string; done: Promise<boolean> };
const pending = new Map<PaperId, Pending>();
const unsent = new Map<PaperId, { who: string | null; text: string }>();

/** The words being saved for this paper right now (the last ones), if any. */
export const pendingNote = (id: PaperId): string | undefined => pending.get(id)?.text;

export function queueNote(id: PaperId, text: string): Promise<boolean> {
   const before = pending.get(id);
   if (before?.text === text) return before.done;
   // Whose words these are: never saved to, or shown on, another account signed in on this phone meanwhile.
   const who = sessionUserId();
   unsent.delete(id);
   const done: Promise<boolean> = (before?.done ?? Promise.resolve(true))
      .then(async () => savePaperNote(id, text, await who))
      .then(async (ok) => {
         const last = pending.get(id)?.done === done;
         if (last) {
            pending.delete(id);
            if (!ok) unsent.set(id, { who: await who, text });
         }
         return ok;
      });
   pending.set(id, { text, done });
   return done;
}

/** Everything on its way has landed or failed. */
export const notesSettled = async (): Promise<void> => {
   await Promise.all([...pending.values()].map((p) => p.done));
};

/** The notes of this person that could not be saved, by paper. */
export async function unsentNotes(): Promise<Array<[PaperId, string]>> {
   if (!unsent.size) return [];
   const me = await sessionUserId();
   return [...unsent].filter(([, n]) => me != null && n.who === me).map(([id, n]) => [id, n.text]);
}
export const dropUnsent = (id: PaperId): void => void unsent.delete(id);

/** Tests only: start clean. */
export const resetNotesQueue = (): void => {
   pending.clear();
   unsent.clear();
};
