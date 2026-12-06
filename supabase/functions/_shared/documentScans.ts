// The stored copy of a document read (George 2026-12-07: "scanned first, everything taken in as a copy, then
// analysed"). With telegram_bot_settings.document_scans = 'on', each sign-up read (intake card, statement step,
// pre-screening grade) keeps the reader's FULL output in public.document_scans (migration 20261207110000), with the
// facts worked out from it (scanFacts.ts). Off (the default) = nothing saved and the read is exactly as before.
// Saving runs after the read and can never fail or slow the borrower's read: errors are logged (message only)
// and the function is kept alive until the row is written (EdgeRuntime.waitUntil, as aiUsage.ts does).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type Extracted, READER_MODEL } from './incomeDocs.ts';
import { scanFacts } from './scanFacts.ts';

/** telegram_bot_settings key: 'on' = keep a full copy of every sign-up read. Anything else = off. */
export const DOCUMENT_SCANS_KEY = 'document_scans';
/** Bumped when the reader's prompt or the facts change shape, so old copies can be told apart. */
export const SCAN_READER_VERSION = 'scan-1';

export type ScanOrigin = 'intake_card' | 'statement' | 'prescreen_grade' | 'income_doc' | 'proof_request';
export type ScanInput = {
   userId: string | null;
   preScreeningId: string | null;
   origin: ScanOrigin;
   slot?: string | null;
   paths: string[];
   doc: Extracted;
   /** The account's real name, for telling their own cash-ins apart (scanFacts). */
   holderName?: string | null;
   /** The files read, for a hash of each (same file sent twice). */
   bytes?: Uint8Array[];
};

/** Is the setting on? Exactly 'on'. Pure. */
export const scansOnValue = (value: unknown): boolean => value === 'on';

/**
 * The row to save. Government ID numbers (id_numbers) are never stored (incomeDocs: hashed, then emptied), so the
 * copy has them emptied; everything else the reader returned is kept as it came. Pure.
 */
export const scanRow = (s: ScanInput, hashes: string[] | null) => {
   const extracted: Extracted = { ...s.doc, ...(s.doc.id_numbers !== undefined ? { id_numbers: [] } : {}) };
   return {
      p_user_id: s.userId,
      p_pre_screening_id: s.preScreeningId,
      p_origin: s.origin,
      p_slot: s.slot ?? null,
      p_paths: s.paths,
      p_doc_type: s.doc.doc_type ?? null,
      p_readable: typeof s.doc.readable === 'boolean' ? s.doc.readable : null,
      p_extracted: extracted,
      p_facts: scanFacts(extracted, { holderName: s.holderName ?? null }),
      p_model: READER_MODEL,
      p_reader_version: SCAN_READER_VERSION,
      p_file_hashes: hashes
   };
};

const sha256 = async (bytes: Uint8Array) => {
   const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
   return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/**
 * Save one copy, in the background. Never throws; the caller does not wait for it (the promise is returned for
 * tests). The function stays alive until it is written.
 */
export const keepDocumentScan = (svc: Pick<SupabaseClient, 'rpc'>, s: ScanInput): Promise<void> => {
   const work = (async () => {
      try {
         await Promise.resolve();
         const hashes = s.bytes?.length ? await Promise.all(s.bytes.map(sha256)).catch(() => null) : null;
         const { error } = await svc.rpc('document_scan_save', scanRow(s, hashes));
         if (error) console.warn('document scan: not saved', error.message);
      } catch (err) {
         console.warn('document scan: not saved', err instanceof Error ? err.message : String(err));
      }
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   return work;
};

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
