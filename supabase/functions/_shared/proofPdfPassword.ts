// A locked PDF sent through a proof link (moodeng.app/proof/<token>): its password is typed on the website (George,
// 2026-12-15: "we need it absolutely to be in the website"). Before, only the Messenger chat asked for it.
// check-loan-input {kind: 'proof_pdf_password', token, password}. The link's token is the key, as for the files
// themselves, so it works without signing in. Same promises as incomeDocPassword.ts: the password is tried in memory,
// never stored, logged, posted, returned or sent to the AI. Once open, a copy without a password is saved and the whole
// request is read again for the team (rereadProof). A wrong one uses up a try on each file that still waits; the count is
// shared with passwords sent in the chat (locked_pdfs.tries).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type LockedRow, MAX_CHAT_TRIES, WAIT_MS } from './lockedPdfRows.ts';
import { noteLockedPdf } from './lockedPdfs.ts';
import { loadPasswordAccount, opensWith } from './pdfUnlock.ts';
import { rereadProof } from './proofRequests.ts';
import { typedMobile, typedTries } from './statementPasswords.ts';

export const PROOF_PDF_PASSWORD_KINDS = new Set(['proof_pdf_password']);

export type ProofPasswordReply =
   | { ok: true; opened: true }
   | { ok: true; opened: false; left: number }
   | { ok: false; error: 'bad_request' | 'not_waiting' | 'failed' };

export type ProofPasswordDeps = {
   /** This link's PDFs nothing opened yet (nobody turned down, link not closed by the team). */
   waiting: (token: string) => Promise<LockedRow[]>;
   download: (row: LockedRow) => Promise<Uint8Array | null>;
   opens: (bytes: Uint8Array, password: string) => Promise<boolean>;
   /** Their real names: a mobile number they typed is turned into GCash's password for that number (typedTries). */
   names: (userId: string) => Promise<string[]>;
   /** Use up one try. False = another call just did, or it is open by now. */
   claimTry: (row: LockedRow) => Promise<boolean>;
   giveBack: (row: LockedRow) => Promise<void>;
   /** Save the copy without a password. 'no_copy' = the file opens but can't be copied; 'failed' = try again. */
   saveOpen: (row: LockedRow, bytes: Uint8Array, password: string) => Promise<'saved' | 'no_copy' | 'failed'>;
   /** Read the request again for the team, in the background. */
   reread: (requestId: string) => void;
};

/** Never throws. The password is in no reply, log or stored value. */
export async function tryProofPdfPassword(deps: ProofPasswordDeps, body: Record<string, unknown>): Promise<ProofPasswordReply> {
   const token = typeof body.token === 'string' ? body.token : '';
   const password = typeof body.password === 'string' ? body.password.trim() : '';
   if (!/^[0-9a-f-]{20,64}$/i.test(token) || !password || password.length > 64) return { ok: false, error: 'bad_request' };
   try {
      const rows = await deps.waiting(token);
      if (!rows.length) return { ok: false, error: 'not_waiting' };
      const open = rows.filter((r) => r.tries < MAX_CHAT_TRIES);
      const tries = typedTries(password, typedMobile(password) ? await deps.names(rows[0].user_id) : []);
      let opened: string | null = null;
      let tried = 0;
      let left = 0;
      const wrong: LockedRow[] = [];
      for (const row of open) {
         const bytes = await deps.download(row);
         // The try is taken before the password is tested, so many calls at once can't get more than the 10.
         if (!bytes || !(await deps.claimTry(row))) continue;
         let right: string | null = null;
         for (const pw of tries) {
            if (!(await deps.opens(bytes, pw))) continue;
            right = pw;
            break;
         }
         if (right === null) {
            tried++;
            left = Math.max(left, MAX_CHAT_TRIES - row.tries - 1);
            wrong.push(row);
            continue;
         }
         const saved = await deps.saveOpen(row, bytes, right);
         if (saved === 'saved') opened = row.source_id;
         if (saved === 'failed') await deps.giveBack(row);
         // 'no_copy': the right password, but the pages can't be copied out. Screenshots, now; the try stays used.
         else tried++;
      }
      // It opened another file of theirs: not a wrong password for these.
      if (opened) for (const row of wrong) await deps.giveBack(row);
      if (opened) {
         deps.reread(opened);
         return { ok: true, opened: true };
      }
      if (open.length && !tried) return { ok: false, error: 'failed' };
      return { ok: true, opened: false, left };
   } catch (err) {
      console.error('proof pdf password: try failed', err instanceof Error ? err.name : 'error');
      return { ok: false, error: 'failed' };
   }
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

export const proofPasswordDeps = (svc: SupabaseClient): ProofPasswordDeps => ({
   waiting: async (token) => {
      const { data: link, error } = await svc.from('proof_requests').select('id, user_id, status').eq('token', token).maybeSingle();
      if (error) throw error;
      const row = link as { id: string; user_id: string; status: string } | null;
      if (!row || !['open', 'submitted'].includes(row.status)) return [];
      const { data: user } = await svc.from('users').select('loan_access_status').eq('id', row.user_id).maybeSingle();
      if (!user || (user as { loan_access_status: string | null }).loan_access_status === 'rejected') return [];
      const { data, error: rowsError } = await svc
         .from('locked_pdfs')
         .select('bucket, path, user_id, source, source_id, asked_at, tries')
         .eq('bucket', 'proof-requests')
         .eq('source_id', row.id)
         .is('opened_at', null)
         .gte('found_at', new Date(Date.now() - WAIT_MS).toISOString())
         .order('found_at', { ascending: true })
         .limit(10);
      if (rowsError) throw rowsError;
      return (data ?? []) as LockedRow[];
   },
   download: async (row) => {
      const { data } = await svc.storage.from(row.bucket).download(row.path);
      return data ? new Uint8Array(await data.arrayBuffer()) : null;
   },
   opens: opensWith,
   names: async (userId) => [...((await loadPasswordAccount(svc, userId))?.names ?? [])].filter((n): n is string => !!n),
   claimTry: async (row) => {
      const { data } = await svc
         .from('locked_pdfs')
         .update({ tries: row.tries + 1 })
         .eq('bucket', row.bucket)
         .eq('path', row.path)
         .eq('tries', row.tries)
         .is('opened_at', null)
         .select('path');
      return Array.isArray(data) && data.length > 0;
   },
   giveBack: async (row) => {
      await svc.from('locked_pdfs').update({ tries: row.tries }).eq('bucket', row.bucket).eq('path', row.path).eq('tries', row.tries + 1);
   },
   saveOpen: async (row, bytes, password) => {
      const copy = await noteLockedPdf(
         svc,
         { bucket: row.bucket, path: row.path, userId: row.user_id, source: row.source, sourceId: row.source_id, bytes },
         password,
         'typed'
      );
      const { data } = await svc.from('locked_pdfs').select('open_path').eq('bucket', row.bucket).eq('path', row.path).maybeSingle();
      if ((data as { open_path: string | null } | null)?.open_path) return 'saved';
      // Marked open without a copy the team or the AI can read: it still waits.
      await svc.from('locked_pdfs').update({ opened_at: null, opened_how: null }).eq('bucket', row.bucket).eq('path', row.path);
      return copy ? 'failed' : 'no_copy';
   },
   reread: (id) => {
      const run = rereadProof(svc, id).catch((err) => console.error('proof pdf password: read failed', err instanceof Error ? err.name : 'error'));
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
   }
});
