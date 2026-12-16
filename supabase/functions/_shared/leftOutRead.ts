// The gambling read of photos sent during the sign-up questions and then left out of the final send. What it is for, and
// what a find does: leftOutPhotos.ts. Runs next to the grade (preScreening.ts).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type LeftOut, type LeftOutFile, leftOutOf, mergeLeftOut, type StoredFile } from './leftOutPhotos.ts';
import { isLockedPdf } from './lockedPdfAsk.ts';
import { PHOTO_CHECK_TIMEOUT_MS, scanForGambling } from './statementGambling.ts';

const BUCKET = 'pre-screenings';

const mimeOf = (f: StoredFile, type: string) =>
   type || f.metadata?.mimetype || (/\.pdf$/i.test(f.name) ? 'application/pdf' : /\.png$/i.test(f.name) ? 'image/png' : /\.webp$/i.test(f.name) ? 'image/webp' : 'image/jpeg');

/**
 * Reads the left-out files of one pre-screening. Null = there are none. A file read in full by an earlier grade keeps
 * that mark (a stored file never changes), so a re-grade does not pay for it again. Never throws: what could not be read
 * is said to be unread.
 */
export async function checkLeftOutPhotos(
   svc: SupabaseClient,
   o: {
      id: string;
      token: string | null | undefined;
      /** Paths of the final send (income_files). */
      sent: readonly string[];
      geminiKey: string | null;
      merchants: readonly string[];
      ownNames: ReadonlyArray<string | null | undefined>;
      before?: LeftOut | null;
   }
): Promise<LeftOut | null> {
   const token = o.token;
   if (!token) return null;
   try {
      const [listed, statements] = await Promise.all([
         svc.storage.from(BUCKET).list(token, { limit: 500, sortBy: { column: 'created_at', order: 'desc' } }),
         svc.from('borrower_statements').select('files').eq('pre_screening_id', o.id)
      ]);
      if (listed.error) throw new Error(listed.error.message);
      if (statements.error) throw new Error(statements.error.message);
      const stepFiles = ((statements.data ?? []) as Array<{ files: unknown }>).flatMap((s) => (Array.isArray(s.files) ? (s.files as Array<{ path?: string } | null>) : []));
      const known = new Set([...o.sent, ...stepFiles.map((f) => f?.path ?? '')]);
      const { read, unread } = leftOutOf((listed.data ?? []) as StoredFile[], token, known);
      const before = new Map((o.before?.files ?? []).map((f) => [f.path, f]));
      // Found by an earlier grade and no longer in the folder (files are deleted after a while): the find stays.
      const here = new Set(read.map((f) => `${token}/${f.name}`));
      const gone = [...before.values()].filter((f) => (f.names?.length || f.ai?.length) && !here.has(f.path) && !known.has(f.path));
      if (!read.length && !unread && !gone.length) return null;
      const one = async (f: StoredFile): Promise<LeftOutFile> => {
         const path = `${token}/${f.name}`;
         const earlier = before.get(path);
         if (earlier?.ok || earlier?.locked) return earlier;
         try {
            const got = await svc.storage.from(BUCKET).download(path);
            if (got.error || !got.data) throw new Error('download failed');
            const file = { name: f.name, mime: mimeOf(f, got.data.type), bytes: new Uint8Array(await got.data.arrayBuffer()) };
            if (isLockedPdf(file)) return { path, ok: false, locked: true };
            const g = await scanForGambling({
               files: [file],
               geminiKey: o.geminiKey,
               merchants: o.merchants,
               ownNames: o.ownNames.filter((n): n is string => typeof n === 'string' && n.trim().length > 0),
               timeoutMs: PHOTO_CHECK_TIMEOUT_MS,
               feature: 'leftout_gambling'
            });
            const ai = new Set(g?.ai_names ?? []);
            const names = (g?.names ?? []).map((n) => n.name);
            const listedNames = names.filter((n) => !ai.has(n)).slice(0, 5);
            const aiNames = names.filter((n) => ai.has(n)).slice(0, 3);
            const now: LeftOutFile = {
               path,
               ok: Boolean(g) && !g?.error && !g?.checked.skipped && !g?.checked.unread_scans,
               ...(listedNames.length ? { names: listedNames } : {}),
               ...(aiNames.length ? { ai: aiNames } : {})
            };
            return mergeLeftOut(now, earlier);
         } catch (err) {
            console.warn('left-out photo: not checked', err instanceof Error ? err.message : err);
            return mergeLeftOut({ path, ok: false }, earlier);
         }
      };
      return { files: [...(await Promise.all(read.map(one))), ...gone], unread };
   } catch (err) {
      console.warn('left-out photos: the folder could not be read', err instanceof Error ? err.message : err);
      return o.before ?? { files: [], unread: 0, no_list: true };
   }
}
