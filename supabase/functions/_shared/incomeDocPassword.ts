// A locked proof-of-income PDF: the password is asked on the website, not in chat (George, 2026-12-13: "why
// don't we ask these things within the website itself"). /documents shows a password box on the "locked PDF" card
// (whether the file was uploaded there or sent in the Messenger chat); it calls check-loan-input
// {kind: 'income_doc_password', doc_id, password}. The password is tried on the stored file here, in memory:
// never stored, never logged, never sent to the AI. When it opens the file, the document is read again as a fresh
// send (analyseIncomeDocument with the typed password) and /documents shows "checking" (income_documents.password_at).
// A wrong one uses up a try (income_documents.password_tries, MAX_TRIES per document); after the last one the card
// falls back to "send screenshots".
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { ackUnaskedProof, analyseIncomeDocument, readPdfInfo } from './incomeDocs.ts';
import { refreshPayLandingAfterRead } from './payLanding.ts';
import { loadPasswordAccount, opensWith } from './pdfUnlock.ts';
import { typedMobile, typedTries } from './statementPasswords.ts';

export const INCOME_DOC_PASSWORD_KINDS = new Set(['income_doc_password']);
/** Wrong passwords allowed per document. */
export const MAX_TRIES = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PasswordDoc = {
   id: string;
   files: Array<{ path: string; name?: string; mime?: string }>;
   verdict: string | null;
   resend_reason: string | null;
   decision: string | null;
   password_tries: number;
};

export type PasswordReply =
   | { ok: true; opened: true }
   | { ok: true; opened: false; left: number }
   | { ok: false; error: 'bad_request' | 'not_waiting' | 'failed' };

export type PasswordDeps = {
   /** The caller's own document, or null. */
   load: (userId: string, docId: string) => Promise<PasswordDoc | null>;
   download: (path: string) => Promise<Uint8Array | null>;
   isLocked: (bytes: Uint8Array) => boolean;
   opens: (bytes: Uint8Array, password: string) => Promise<boolean>;
   /** Their real names: a mobile number they typed is turned into GCash's password for that number (typedTries). */
   names: (userId: string) => Promise<string[]>;
   /** One more wrong try, counted in the database. */
   countTry: (docId: string, tries: number) => Promise<void>;
   /** Back to "being read" (only while it still waits for the password). False when someone else already did. */
   reopen: (docId: string) => Promise<boolean>;
   /** The fresh read with the typed password, in the background. */
   read: (docId: string, password: string) => void;
};

/** Is this document waiting for its PDF's password? Pure. */
export const waitsForPassword = (doc: PasswordDoc | null): doc is PasswordDoc =>
   !!doc && !doc.decision && doc.verdict === 'resend' && doc.resend_reason === 'password_protected';

/**
 * Try what they typed on the locked PDF(s) of their own document. Never throws; the password is in no reply,
 * no log and no stored value.
 */
export async function tryIncomeDocPassword(deps: PasswordDeps, userId: string, body: Record<string, unknown>): Promise<PasswordReply> {
   const docId = typeof body.doc_id === 'string' ? body.doc_id : '';
   const password = typeof body.password === 'string' ? body.password.trim() : '';
   if (!UUID_RE.test(docId) || !password || password.length > 64) return { ok: false, error: 'bad_request' };
   try {
      const doc = await deps.load(userId, docId);
      if (!waitsForPassword(doc)) return { ok: false, error: 'not_waiting' };
      if (doc.password_tries >= MAX_TRIES) return { ok: true, opened: false, left: 0 };
      const tries = typedTries(password, typedMobile(password) ? await deps.names(userId) : []);
      let opened: string | null = null;
      let sawLocked = false;
      for (const f of doc.files) {
         const bytes = await deps.download(f.path);
         if (!bytes || !deps.isLocked(bytes)) continue;
         sawLocked = true;
         for (const pw of tries) {
            if (!(await deps.opens(bytes, pw))) continue;
            opened = pw;
            break;
         }
         if (opened) break;
      }
      // Nothing locked could be fetched: not a wrong password, no try used up.
      if (!sawLocked) return { ok: false, error: 'failed' };
      if (!opened) {
         const tries = doc.password_tries + 1;
         await deps.countTry(doc.id, tries);
         return { ok: true, opened: false, left: Math.max(0, MAX_TRIES - tries) };
      }
      if (await deps.reopen(doc.id)) deps.read(doc.id, opened);
      return { ok: true, opened: true };
   } catch (err) {
      console.error('income doc password: try failed', err instanceof Error ? err.name : 'error');
      return { ok: false, error: 'failed' };
   }
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/** The real thing: the income-docs bucket, income_documents, and the reader. */
export const incomeDocPasswordDeps = (svc: SupabaseClient, apiKey: string | null | undefined): PasswordDeps => ({
   load: async (userId, docId) => {
      const { data } = await svc
         .from('income_documents')
         .select('id, files, verdict, resend_reason, decision, password_tries')
         .eq('id', docId)
         .eq('user_id', userId)
         .maybeSingle();
      const row = data as (Omit<PasswordDoc, 'files' | 'password_tries'> & { files: PasswordDoc['files'] | null; password_tries: number | null }) | null;
      return row ? { ...row, files: Array.isArray(row.files) ? row.files : [], password_tries: row.password_tries ?? 0 } : null;
   },
   download: async (path) => {
      const { data, error } = await svc.storage.from('income-docs').download(path);
      return error || !data ? null : new Uint8Array(await data.arrayBuffer());
   },
   isLocked: (bytes) => String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-' && readPdfInfo(bytes).encrypted,
   opens: opensWith,
   names: async (userId) => [...((await loadPasswordAccount(svc, userId))?.names ?? [])].filter((n): n is string => !!n),
   countTry: async (docId, tries) => {
      await svc.from('income_documents').update({ password_tries: tries }).eq('id', docId);
   },
   reopen: async (docId) => {
      const { data } = await svc
         .from('income_documents')
         .update({ status: 'pending', verdict: null, resend_reason: null, error: null, notified_at: null, password_at: new Date().toISOString() })
         .eq('id', docId)
         .eq('verdict', 'resend')
         .eq('resend_reason', 'password_protected')
         .is('decision', null)
         .select('id');
      return Array.isArray(data) && data.length > 0;
   },
   read: (docId, password) => {
      // The same steps kyc-cross-check {"income_doc"} runs; the last one looks for their pay in the history that just
      // opened (without it the papers rule went on asking for the history they had sent, found 2026-12-16). A read that
      // dies must not leave the row "pending" (nothing sweeps those): it goes to the team as "couldn't read it".
      const run = analyseIncomeDocument(svc, docId, apiKey, { typedPassword: password })
         .then(() => ackUnaskedProof(svc, docId))
         .then(() => undefined)
         .catch(async (err) => {
            console.error('income doc password: read failed', err instanceof Error ? err.name : 'error');
            await svc
               .from('income_documents')
               .update({ status: 'failed', verdict: 'needs_review', error: 'read failed after the borrower typed the PDF password', analyzed_at: new Date().toISOString() })
               .eq('id', docId)
               .eq('status', 'pending');
         })
         .then(() => refreshPayLandingAfterRead(svc, 'income_documents', docId))
         .then(() => undefined);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
   }
});
