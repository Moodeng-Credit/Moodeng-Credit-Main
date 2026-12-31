import { notSaved, type SentFile } from '@/app/admin/user/files/filesModel';
import { bkkDate } from '@/app/admin/user/userDossierModel';
import { evidenceBucketOf } from '@/lib/evidence/teamView';

import { CHECK_KINDS, type CheckKind, type CheckState } from '../../../../../supabase/functions/_shared/fileCheckKinds';

// The three lines on every photo and PDF (George, 29 Dec 2026: "when i tap on it, it should have 1) not ai 2) not fake
// address or numbers 3) not fake due dates"): what they say for each answer. Only 'ok' gets a tick, and it says what was not
// found, never "real". Pure.

export type SavedCheck = { state: CheckState; reason: string | null; by: 'code' | 'claude'; at: string };
export type FileChecks = {
   bucket: string;
   path: string;
   /** The same file came through Messenger. */
   chat: boolean;
   checks: Partial<Record<CheckKind, SavedCheck>>;
};
/** none = nobody checked it. */
export type LineState = CheckState | 'none';
export type CheckLine = { kind: CheckKind; state: LineState; says: string; why: string | null };

const SAYS: Record<CheckKind, Record<LineState, string>> = {
   ai: {
      ok: 'No AI stamp found',
      look: 'AI or editing: look at it',
      bad: 'Made with AI',
      cannot: 'AI: can’t tell',
      none: 'AI: not checked yet'
   },
   numbers: {
      ok: 'No fake address or number found',
      look: 'Address or number: look at it',
      bad: 'A name, address or number can’t be real',
      cannot: 'Address and numbers: can’t tell',
      none: 'Address and numbers: not checked yet'
   },
   dates: {
      ok: 'No fake date found',
      look: 'Dates: look at them',
      bad: 'A date can’t be real',
      cannot: 'Dates: can’t tell',
      none: 'Dates: not checked yet'
   }
};
const CHAT_WHY = 'It came through Messenger, which takes an AI stamp out of a photo.';

/** Which stored file it is; null = not a photo or PDF, or no copy of it was saved. */
export function checkFileOf(f: SentFile): { bucket: string; path: string } | null {
   if ((f.kind !== 'photo' && f.kind !== 'heic' && f.kind !== 'pdf') || notSaved(f)) return null;
   return { bucket: f.url ? 'messenger-attachments' : evidenceBucketOf(f.path, f.origin), path: f.path };
}
export const checkKey = (f: { bucket: string; path: string }): string => `${f.bucket}/${f.path}`;

/** The three lines, always all three and in this order. `found` undefined = nothing saved for this file. */
export function checkLines(file: Pick<SentFile, 'kind'>, found: FileChecks | undefined): CheckLine[] {
   return CHECK_KINDS.map((kind) => {
      const c = found?.checks[kind];
      // No stamp in a chat photo says nothing: a stamp would be gone.
      if (kind === 'ai' && found?.chat && file.kind !== 'pdf' && (!c || c.state === 'ok'))
         return { kind, state: 'cannot', says: SAYS.ai.cannot, why: CHAT_WHY };
      return c
         ? { kind, state: c.state, says: SAYS[kind][c.state], why: c.reason }
         : { kind, state: 'none', says: SAYS[kind].none, why: null };
   });
}

/** A file with something to look at: its lines that say look or bad, worst first. */
export type FileToLook = {
   file: SentFile;
   /** Its place in its paper, from 1; null when the paper is one file. */
   page: number | null;
   lines: CheckLine[];
};
/** The files of one paper that have a line to look at (look or bad). Nothing saved, a tick, "can't tell" and "not checked
 *  yet" are not. Pure. */
export function toLookAt(files: readonly SentFile[], of: ReadonlyMap<string, FileChecks>): FileToLook[] {
   return files.flatMap((file, i) => {
      const asked = checkFileOf(file);
      if (!asked) return [];
      const all = checkLines(file, of.get(checkKey(asked)));
      const lines = [...all.filter((l) => l.state === 'bad'), ...all.filter((l) => l.state === 'look')];
      return lines.length ? [{ file, page: files.length > 1 ? i + 1 : null, lines }] : [];
   });
}

/** "Checked by our app, 29 Dec, and by Claude, 30 Dec"; null = nobody checked anything. */
export function checkedBy(found: FileChecks | undefined): string | null {
   const last = new Map<string, string>();
   for (const c of Object.values(found?.checks ?? {})) if ((last.get(c.by) ?? '') < c.at) last.set(c.by, c.at);
   const parts = (['code', 'claude'] as const).flatMap((by) => {
      const at = last.get(by);
      return at ? [`by ${by === 'code' ? 'our app' : 'Claude'}, ${bkkDate(at)}`] : [];
   });
   return parts.length ? `Checked ${parts.join(', and ')}` : null;
}
