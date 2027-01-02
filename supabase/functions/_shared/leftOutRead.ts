// The gambling read of photos sent during the sign-up questions and then left out of the final send. What it is for, and
// what a find does: leftOutPhotos.ts. Runs next to the grade (preScreening.ts). The same read for papers they sent after
// the pre-screening was sent: latePapers.ts.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type LeftOut, type LeftOutFile, leftOutOf, mergeLeftOut, type StoredFile } from './leftOutPhotos.ts';
import { type PaperFile } from './latePapers.ts';
import { isLockedPdf } from './lockedPdfAsk.ts';
import { asOpened, openPathOf } from './lockedPdfs.ts';
import { loadPasswordAccount, unlockLockedPdfs } from './pdfUnlock.ts';
import { PHOTO_CHECK_TIMEOUT_MS, scanForGambling } from './statementGambling.ts';

const BUCKET = 'pre-screenings';

export const mimeOf = (f: StoredFile, type: string) =>
   type || f.metadata?.mimetype || (/\.pdf$/i.test(f.name) ? 'application/pdf' : /\.png$/i.test(f.name) ? 'image/png' : /\.webp$/i.test(f.name) ? 'image/webp' : 'image/jpeg');

type MarkOpts = {
   geminiKey: string | null;
   merchants: readonly string[];
   ownNames: ReadonlyArray<string | null | undefined>;
   /** Counted under this name in ai_usage. */
   feature: string;
   /** Claude may read it (claudeLine.ts): only the grade of a sign-up says so. */
   line?: boolean;
   /** Opens a PDF with a password (its password, or null). Not given = it stays locked. */
   unlock?: (file: { name: string; mime: string; bytes: Uint8Array }) => Promise<string | null>;
};
/** One stored file read line by line for gambling → its mark. What was found before stays found. Never throws. */
export async function gamblingMark(
   svc: SupabaseClient,
   f: { path: string; name: string; mime: (type: string) => string },
   o: MarkOpts,
   earlier?: LeftOutFile
): Promise<LeftOutFile> {
   const path = f.path;
   try {
      const got = await svc.storage.from(BUCKET).download(path);
      if (got.error || !got.data) throw new Error('download failed');
      const file = await asOpened(svc, BUCKET, path, { name: f.name, mime: f.mime(got.data.type), bytes: new Uint8Array(await got.data.arrayBuffer()) });
      const password = isLockedPdf(file) ? ((await o.unlock?.(file)) ?? null) : null;
      if (isLockedPdf(file) && !password) return mergeLeftOut({ path, ok: false, locked: true }, earlier);
      const g = await scanForGambling({
         files: [file],
         ...(password ? { passwords: { [file.name]: password } } : {}),
         geminiKey: o.geminiKey,
         merchants: o.merchants,
         ownNames: o.ownNames.filter((n): n is string => typeof n === 'string' && n.trim().length > 0),
         timeoutMs: PHOTO_CHECK_TIMEOUT_MS,
         feature: o.feature,
         ...(o.line ? { line: true } : {})
      });
      const ai = new Set(g?.ai_names ?? []);
      const names = (g?.names ?? []).map((n) => n.name);
      const listedNames = names.filter((n) => !ai.has(n)).slice(0, 5);
      const aiNames = names.filter((n) => ai.has(n)).slice(0, 3);
      const now: LeftOutFile = {
         path,
         ok: Boolean(g) && !g?.error && !g?.checked.skipped && !g?.checked.unread_scans,
         ...(listedNames.length ? { names: listedNames } : {}),
         ...(aiNames.length ? { ai: aiNames } : {}),
         ...(g?.waits ? { waits: true as const } : {})
      };
      return mergeLeftOut(now, earlier);
   } catch (err) {
      console.warn('gambling on one file: not checked', o.feature, err instanceof Error ? err.message : err);
      return mergeLeftOut({ path, ok: false }, earlier);
   }
}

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
      line?: boolean;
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
      const sent = [...o.sent, ...stepFiles.map((f) => f?.path ?? '')];
      const known = new Set([...sent, ...sent.map(openPathOf)]);
      const { read, unread } = leftOutOf((listed.data ?? []) as StoredFile[], token, known);
      const before = new Map((o.before?.files ?? []).map((f) => [f.path, f]));
      // Found by an earlier grade and no longer in the folder (files are deleted after a while): the find stays.
      const here = new Set(read.map((f) => `${token}/${f.name}`));
      const gone = [...before.values()].filter((f) => (f.names?.length || f.ai?.length) && !here.has(f.path) && !known.has(f.path));
      if (!read.length && !unread && !gone.length) return null;
      const one = async (f: StoredFile): Promise<LeftOutFile> => {
         const path = `${token}/${f.name}`;
         const earlier = before.get(path);
         // One that was locked is tried again: something may have opened it since.
         if (earlier?.ok) return earlier;
         return await gamblingMark(svc, { path, name: f.name, mime: (type) => mimeOf(f, type) }, { ...o, feature: 'leftout_gambling' }, earlier);
      };
      return { files: [...(await Promise.all(read.map(one))), ...gone], unread };
   } catch (err) {
      console.warn('left-out photos: the folder could not be read', err instanceof Error ? err.message : err);
      return o.before ?? { files: [], unread: 0, no_list: true };
   }
}

/**
 * The gambling mark of every paper sent after Send (latePapers.ts). One that was read in full keeps its mark; one that
 * was not read gets a second try at once. A PDF with a password is opened by the published rules, or by `passwords` (file
 * name → what they typed on Messenger, memory only). Never throws.
 */
export async function checkLatePapers(
   svc: SupabaseClient,
   o: {
      files: readonly PaperFile[];
      userId: string | null | undefined;
      geminiKey: string | null;
      merchants: readonly string[];
      ownNames: ReadonlyArray<string | null | undefined>;
      before?: readonly LeftOutFile[] | null;
      passwords?: Record<string, string>;
      line?: boolean;
   }
): Promise<LeftOutFile[]> {
   if (!o.files.length) return [];
   const before = new Map((o.before ?? []).map((f) => [f.path, f]));
   let account: ReturnType<typeof loadPasswordAccount> | null = null;
   const unlock = async (file: { name: string; mime: string; bytes: Uint8Array }) => {
      if (o.passwords?.[file.name]) return o.passwords[file.name];
      account ??= loadPasswordAccount(svc, o.userId);
      return (await unlockLockedPdfs([file], isLockedPdf, await account, 'unknown')).passwords[file.name] ?? null;
   };
   const one = async (f: PaperFile): Promise<LeftOutFile> => {
      const earlier = before.get(f.path);
      if (earlier?.ok) return earlier;
      const name = f.name || f.path.split('/').pop() || 'file';
      const read = (last?: LeftOutFile) =>
         gamblingMark(svc, { path: f.path, name, mime: (type) => f.mime || mimeOf({ name }, type) }, { ...o, unlock, feature: 'late_gambling' }, last);
      const first = await read(earlier);
      return first.ok || first.locked || first.waits ? first : await read(first);
   };
   return await Promise.all(o.files.map(one));
}
