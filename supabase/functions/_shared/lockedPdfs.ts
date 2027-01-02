// Locked PDFs: the AI types the password by itself (George, 2026-12-15: "i need the ai to type in it on its own
// once they give it... or else it won't work").
//
// Every locked PDF a borrower sends gets a row in public.locked_pdfs, wherever it came in. Three things then open it,
// in this order, with nobody on the team typing anything:
//   1. the provider's published rule from their own account (pdfUnlock.ts)
//   2. a password they already sent us in the Messenger chat in the last days, or told us on the call (the host's notes)
//   3. a password they send in the chat later, asked or not (pdfPasswordReply.ts → {"pdf_password_user"})
// Once open, a copy WITHOUT a password is saved next to the original (open_path), so the team opens it with one tap.
// The original is never changed: the fake-document checks read its own details.
//
// The password lives in memory for one call: never stored, logged, posted, returned or put in an AI prompt.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { readPdfInfo } from './incomeDocs.ts';
import { isLockedPdf, passwordGuesses } from './lockedPdfAsk.ts';
import type { LockedRow, PdfBucket, PdfSource } from './lockedPdfRows.ts';
import { looksLikePasswordReply, passwordsIn } from './pdfPasswordShape.ts';
import { loadPasswordAccount, opensWith, unlockLockedPdfs } from './pdfUnlock.ts';

const DAY = 86_400_000;
/** How far back a password already sent in the chat is looked for. */
export const CHAT_LOOKBACK_MS = 3 * DAY;
export type OpenedHow = 'standard' | 'typed' | 'chat';
export type LockedFile = { bucket: PdfBucket; path: string; userId: string; source: PdfSource; sourceId?: string | null; bytes: Uint8Array };

export const isLocked = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-' && readPdfInfo(bytes).encrypted;

/**
 * The same pages without a password, or null. Pages are copied into a new file: saving the decrypted original
 * leaves a lock marker behind on files with the stronger (AES) locks. Loaded only when a PDF is locked.
 */
export async function withoutPassword(bytes: Uint8Array, password: string): Promise<Uint8Array | null> {
   try {
      const { PDFDocument } = await import('npm:@cantoo/pdf-lib@2.11.1');
      const src = await PDFDocument.load(bytes, { password, updateMetadata: false });
      const out = await PDFDocument.create({ updateMetadata: false });
      for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
      const saved = await out.save();
      return saved.length && !readPdfInfo(saved).encrypted ? saved : null;
   } catch (err) {
      console.error('locked pdf: no open copy', err instanceof Error ? err.name : 'error');
      return null;
   }
}

/**
 * The first `count` pages, each as a PDF of its own without a password, for a reader that looks at one page at a time.
 * A file of one page that anybody can open comes back as it is. Null = it can't be taken apart.
 */
export async function onePagePdfs(bytes: Uint8Array, password: string | undefined, count: number): Promise<Uint8Array[] | null> {
   if (count === 1 && !readPdfInfo(bytes).encrypted) return [bytes];
   try {
      const { PDFDocument } = await import('npm:@cantoo/pdf-lib@2.11.1');
      const src = await PDFDocument.load(bytes, { password: password ?? '', updateMetadata: false });
      const out: Uint8Array[] = [];
      for (const i of src.getPageIndices().slice(0, count)) {
         // No time stamp inside: the same page must come out as the same file every time. Claude's line finds an answer by the file
         // (claudeLine.ts), and with a stamp every try was a new question, so that sign-up never got a score (2027-01-02).
         const one = await PDFDocument.create({ updateMetadata: false });
         one.addPage((await one.copyPages(src, [i]))[0]);
         out.push(await one.save());
      }
      return out.length === count ? out : null;
   } catch (err) {
      console.error('pdf: not taken apart', err instanceof Error ? err.name : 'error');
      return null;
   }
}

const firstThatOpens = async (bytes: Uint8Array, guesses: string[]): Promise<string | null> => {
   for (const g of guesses) if (await opensWith(bytes, g)) return g;
   return null;
};

/** Where the open copy goes: next to the original. Pure. */
export const openPathOf = (path: string) => `${path.replace(/\.pdf$/i, '')}.open.pdf`;

/**
 * A stored file as our AI reads it: the copy without a password when it is locked and something opened it before (typed at
 * sign-up, the published rule, the chat), else the file as it came. The grade only knew the rule, so it called PDFs locked
 * that we had already read, and people were asked for a password they had given (2026-12-28). Never throws: without a
 * copy it stays the locked file, and that is still a hard stop.
 */
export async function asOpened<T extends { name?: string | null; mime?: string | null; bytes: Uint8Array }>(svc: SupabaseClient, bucket: PdfBucket, path: string, file: T): Promise<T> {
   if (!isLockedPdf({ ...file, name: file.name ?? path })) return file;
   try {
      const { data } = await svc.storage.from(bucket).download(openPathOf(path));
      const copy = data ? new Uint8Array(await data.arrayBuffer()) : null;
      return copy && String.fromCharCode(...copy.subarray(0, 5)) === '%PDF-' && !readPdfInfo(copy).encrypted ? { ...file, bytes: copy } : file;
   } catch {
      return file;
   }
}

/** How those files were opened, for the team card: 'typed' = a password of theirs opened at least one. Never throws. */
export async function howOpened(svc: SupabaseClient, bucket: PdfBucket, paths: readonly string[]): Promise<'standard' | 'typed' | null> {
   try {
      const { data } = await svc.from('locked_pdfs').select('opened_how').eq('bucket', bucket).in('path', [...paths]);
      const hows = ((data ?? []) as Array<{ opened_how: OpenedHow | null }>).map((r) => r.opened_how);
      return hows.some((h) => h === 'typed' || h === 'chat') ? 'typed' : hows.includes('standard') ? 'standard' : null;
   } catch {
      return null;
   }
}

/** Remember a locked PDF (password null = nothing opens it yet) and, once opened, save the open copy. Never throws. */
export async function noteLockedPdf(svc: SupabaseClient, f: LockedFile, password: string | null, how: OpenedHow | null): Promise<Uint8Array | null> {
   try {
      const row = { bucket: f.bucket, path: f.path, user_id: f.userId, source: f.source, source_id: f.sourceId ?? null };
      await svc.from('locked_pdfs').upsert(row, { onConflict: 'bucket,path', ignoreDuplicates: true });
      if (password === null) return null;
      const copy = await withoutPassword(f.bytes, password);
      const openPath = copy ? openPathOf(f.path) : null;
      const saved = copy
         ? await svc.storage.from(f.bucket).upload(openPath!, copy, { contentType: 'application/pdf', upsert: true })
         : { error: { message: 'no copy' } };
      if (saved.error && copy) console.error('locked pdf: open copy not saved', saved.error.message);
      await svc
         .from('locked_pdfs')
         .update({ opened_at: new Date().toISOString(), opened_how: how, open_path: saved.error ? null : openPath })
         .eq('bucket', f.bucket)
         .eq('path', f.path);
      return copy;
   } catch (err) {
      console.error('locked pdf: not saved', err instanceof Error ? err.name : 'error');
      return null;
   }
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
/** noteLockedPdf for several files after the reply has gone out: a read never waits for the copies. */
export const noteLockedPdfsLater = (svc: SupabaseClient, files: Array<{ file: LockedFile; password: string | null; how: OpenedHow | null }>) => {
   if (!files.length) return;
   const work = (async () => {
      for (const x of files) await noteLockedPdf(svc, x.file, x.password, x.how);
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
};

/** Passwords they already sent us in the chat in the last days (memory only). Newest first. Never throws. */
export async function chatPasswords(svc: SupabaseClient, userId: string, now = Date.now()): Promise<string[]> {
   try {
      const { data } = await svc
         .from('messenger_contact_events')
         .select('payload, occurred_at')
         .eq('user_id', userId)
         .eq('kind', 'message')
         .gte('occurred_at', new Date(now - CHAT_LOOKBACK_MS).toISOString())
         .order('occurred_at', { ascending: false })
         .limit(60);
      const texts = ((data ?? []) as Array<{ payload: { last_message?: string } | null }>)
         .map((r) => r.payload?.last_message)
         .filter((t): t is string => typeof t === 'string' && looksLikePasswordReply(t));
      return [...new Set(texts.flatMap((t) => passwordGuesses(t)))].slice(0, 16);
   } catch {
      return [];
   }
}

/** Passwords they told us on a call, from the host's notes (memory only). Never throws. */
export async function callNotePasswords(svc: SupabaseClient, userId: string): Promise<string[]> {
   try {
      const { data } = await svc.from('call_screenings').select('notes').eq('user_id', userId).order('updated_at', { ascending: false }).limit(2);
      return [...new Set(((data ?? []) as Array<{ notes: string | null }>).flatMap((r) => passwordsIn(r.notes)))].slice(0, 16);
   } catch {
      return [];
   }
}

/**
 * A locked PDF about to be read: its open copy if there is one, else opened with the published rule, else with a
 * password they sent in the chat or told us on the call. Returns the pages without a password, or null (it is then remembered as waiting).
 */
export async function openedPdf(svc: SupabaseClient, f: LockedFile): Promise<Uint8Array | null> {
   try {
      const { data } = await svc.from('locked_pdfs').select('open_path').eq('bucket', f.bucket).eq('path', f.path).maybeSingle();
      const row = data as { open_path: string | null } | null;
      if (row?.open_path) {
         const got = await svc.storage.from(f.bucket).download(row.open_path);
         if (got.data) return new Uint8Array(await got.data.arrayBuffer());
      }
      // Only printing or copying is locked: it opens with no password at all, so there is none to ask for.
      if (await opensWith(f.bytes, '')) return await noteLockedPdf(svc, f, '', 'standard');
      const file = { name: f.path, bytes: f.bytes };
      const rule = await unlockLockedPdfs([file], () => true, await loadPasswordAccount(svc, f.userId), 'unknown');
      let password: string | null = rule.passwords[f.path] ?? null;
      let how: OpenedHow | null = password ? 'standard' : null;
      if (!password) {
         password = await firstThatOpens(f.bytes, [...(await chatPasswords(svc, f.userId)), ...(await callNotePasswords(svc, f.userId))]);
         if (password) how = 'chat';
      }
      return await noteLockedPdf(svc, f, password, how);
   } catch (err) {
      console.error('locked pdf: open failed', err instanceof Error ? err.name : 'error');
      return null;
   }
}

/** Try what they just typed in the chat on every file that waits. Returns the ones it opened (password: memory only). */
export async function tryOnWaiting(svc: SupabaseClient, rows: LockedRow[], text: string): Promise<Array<{ row: LockedRow; password: string }>> {
   const guesses = passwordGuesses(text);
   const opened: Array<{ row: LockedRow; password: string }> = [];
   for (const row of rows) {
      const { data } = await svc.storage.from(row.bucket).download(row.path);
      if (!data) continue;
      const bytes = new Uint8Array(await data.arrayBuffer());
      const password = await firstThatOpens(bytes, guesses);
      if (!password) {
         await svc.from('locked_pdfs').update({ tries: row.tries + 1 }).eq('bucket', row.bucket).eq('path', row.path);
         continue;
      }
      await noteLockedPdf(svc, { bucket: row.bucket, path: row.path, userId: row.user_id, source: row.source, sourceId: row.source_id, bytes }, password, 'chat');
      opened.push({ row, password });
   }
   return opened;
}

/** Files sent before this existed: every locked PDF of one person, opened if a rule or their chat can. */
export async function openStoredPdfs(svc: SupabaseClient, userId: string): Promise<{ locked: number; opened: number; proofs: string[] }> {
   const [statements, docs, proofs] = await Promise.all([
      svc.from('borrower_statements').select('id, files').eq('user_id', userId).limit(20),
      svc.from('income_documents').select('id, files').eq('user_id', userId).limit(20),
      svc.from('proof_requests').select('id, files').eq('user_id', userId).limit(20)
   ]);
   type Row = { id: string; files: Array<{ path?: string; mime?: string }> | null };
   const files = (
      [
         ['statement', statements.data],
         ['income_doc', docs.data],
         ['proof_request', proofs.data]
      ] as Array<[PdfSource, Row[] | null]>
   ).flatMap(([source, rows]) =>
      (rows ?? []).flatMap((r) =>
         (r.files ?? [])
            .filter((f): f is { path: string } => typeof f.path === 'string' && /\.pdf$/i.test(f.path))
            .map((f) => ({
               path: f.path,
               source,
               sourceId: r.id,
               // A statement sent at sign-up lives in the pre-screening bucket, under its 32-letter token.
               bucket: (source === 'proof_request' ? 'proof-requests' : /^[0-9a-f]{32}\//.test(f.path) ? 'pre-screenings' : 'income-docs') as PdfBucket
            }))
      )
   );
   const out = { locked: 0, opened: 0, proofs: [] as string[] };
   for (const f of files) {
      const { data } = await svc.storage.from(f.bucket).download(f.path);
      if (!data) continue;
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (!isLocked(bytes)) continue;
      out.locked++;
      const { data: had } = await svc.from('locked_pdfs').select('open_path').eq('bucket', f.bucket).eq('path', f.path).maybeSingle();
      if ((had as { open_path: string | null } | null)?.open_path) continue;
      if (!(await openedPdf(svc, { ...f, userId, bytes }))) continue;
      out.opened++;
      if (f.source === 'proof_request' && !out.proofs.includes(f.sourceId)) out.proofs.push(f.sourceId);
   }
   return out;
}
