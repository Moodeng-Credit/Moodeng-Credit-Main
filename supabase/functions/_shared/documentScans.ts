// The stored copy of a document read (George 2026-12-07: "scanned first, everything taken in as a copy, then
// analysed"). With telegram_bot_settings.document_scans = 'on', each sign-up read (intake card, statement step,
// pre-screening grade) keeps the reader's FULL output in public.document_scans (migration 20261207110000), with the
// facts worked out from it (scanFacts.ts). So do the Documents page / Messenger proof of income (incomeDocs.ts
// analyseIncomeDocument, origin income_doc) and after-call proof links (proofRequests.ts, origin proof_request).
// The same files saved twice (same account, origin and file hashes) keep one copy (migration 20261207140000).
// Off (the default) = nothing saved and the read is exactly as before.
// Saving runs after the read and can never fail or slow the borrower's read: errors are logged (message only)
// and the function is kept alive until the row is written (EdgeRuntime.waitUntil, as aiUsage.ts does).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type Extracted, READER_MODEL } from './incomeDocs.ts';
import type { PhotoReader } from './photoReader.ts';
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
   /** Told which copy these files have, as soon as it is saved and before our looks at it. The same files sent before = the copy of then. */
   saved?: (id: string) => Promise<unknown>;
   /** Made by a later run (lateLinkFiles.ts): what our looks find waits for a person, nothing is decided. */
   late?: true;
};

/** Is the setting on? Exactly 'on'. Pure. */
export const scansOnValue = (value: unknown): boolean => value === 'on';

/** The setting from the rows of a telegram_bot_settings query the path already makes (key folded in). Pure. */
export const scansFromRows = (rows: unknown): boolean =>
   scansOnValue(
      (Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : []).find((r) => r?.key === DOCUMENT_SCANS_KEY)?.value
   );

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
      p_model: s.doc.read_by ?? READER_MODEL,
      p_reader_version: SCAN_READER_VERSION,
      p_file_hashes: hashes
   };
};

const sha256 = async (bytes: Uint8Array) => {
   const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
   return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/**
 * A history or payslip read on a team proof link: "where your pay arrives" is worked out again with it (papers review
 * item 2, 2026-12-15). Until then app_private.paper_states (20261215250000) shows that row as waiting for the team.
 * Pure.
 */
export const landingAfterScan = (s: Pick<ScanInput, 'origin' | 'userId' | 'doc'>): boolean =>
   s.origin === 'proof_request' &&
   !!s.userId &&
   s.doc.readable !== false &&
   ['payslip', 'gcash_history', 'maya_history', 'bank_statement'].includes(String(s.doc.doc_type ?? ''));

/** payLanding.refreshPayLanding, loaded when needed (payLanding → incomeDocs → this file: no import loop). Never throws. */
const refreshLandingAfterScan = async (svc: Pick<SupabaseClient, 'rpc'>, userId: string) => {
   try {
      if (typeof (svc as Partial<Pick<SupabaseClient, 'from'>>).from !== 'function') return;
      const { refreshPayLanding } = await import('./payLanding.ts');
      await refreshPayLanding(svc as unknown as Pick<SupabaseClient, 'from'>, userId);
   } catch (err) {
      console.warn('document scan: pay landing not worked out again', err instanceof Error ? err.message : String(err));
   }
};

/**
 * Save one copy, in the background. Never throws; the caller does not wait for it (the promise is returned for
 * tests). The function stays alive until it is written.
 */
export const keepDocumentScan = (
   svc: Pick<SupabaseClient, 'rpc'>,
   s: Omit<ScanInput, 'holderName'> & { holderName?: string | null | PromiseLike<string | null> }
): Promise<void> => {
   const work = (async () => {
      try {
         await Promise.resolve();
         // The real name may still be on its way (loadHolderName): waited for here, in the background, never by the read.
         const holderName = await Promise.resolve(s.holderName ?? null).catch(() => null);
         const hashes = s.bytes?.length ? await Promise.all(s.bytes.map(sha256)).catch(() => null) : null;
         const { data: id, error } = await svc.rpc('document_scan_save', scanRow({ ...s, holderName }, hashes));
         if (error) console.warn('document scan: not saved', error.message);
         else {
            if (typeof id === 'string') await s.saved?.(id)?.catch((err) => console.warn('document scan: not noted', err instanceof Error ? err.message : String(err)));
            // The checks every paper gets (paperChecks.ts), also a second look at a name that is not theirs.
            // Loaded when needed: paperChecksRun → incomeDocs → this file.
            if (typeof id === 'string') await import('./paperChecksRun.ts').then((m) => m.checkSavedScan(svc, id, s, hashes));
            if (landingAfterScan(s)) await refreshLandingAfterScan(svc, s.userId as string);
         }
      } catch (err) {
         console.warn('document scan: not saved', err instanceof Error ? err.message : String(err));
      }
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   return work;
};

/**
 * The account's real name for the copy, by statementRead.ts account()'s rule: the ID check's name, else the name typed
 * on the pre-screening when it has 2+ words; never a username. Null when neither. Pure.
 */
export const realHolderName = (kycName: unknown, typedName: unknown): string | null => {
   const typed = typeof typedName === 'string' && typedName.trim().split(/\s+/).length >= 2 ? typedName : null;
   return [kycName, typed].find((n): n is string => typeof n === 'string' && n.trim().length > 1) ?? null;
};

/**
 * realHolderName from the database: the newest ID check's name and this pre-screening's typed name, in parallel.
 * Only called with the setting on (the off path makes no extra query). Never throws: anything unreadable = null.
 */
export const loadHolderName = async (svc: Pick<SupabaseClient, 'from'>, userId: string, preScreeningId: string): Promise<string | null> => {
   try {
      const [{ data: kyc }, { data: ps }] = await Promise.all([
         svc
            .from('kyc_identities')
            .select('full_name')
            .eq('user_id', userId)
            .not('full_name', 'is', null)
            .order('session_created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
         svc.from('pre_screenings').select('name').eq('id', preScreeningId).maybeSingle()
      ]);
      return realHolderName((kyc as { full_name?: unknown } | null)?.full_name, (ps as { name?: unknown } | null)?.name);
   } catch (err) {
      console.warn('document scan: holder name not read', err instanceof Error ? err.message : String(err));
      return null;
   }
};

/**
 * realHolderName for an account with no known pre-screening (the Documents page, Messenger, proof links): the ID
 * check's name when the caller has it, else the newest ID check's name and the newest pre-screening's typed name.
 * Only called with the setting on, in the background (keepDocumentScan waits for it). Never throws.
 */
export const loadAccountHolderName = async (
   svc: Pick<SupabaseClient, 'from'>,
   userId: string,
   kycName?: string | null
): Promise<string | null> => {
   const known = realHolderName(kycName, null);
   if (known) return known;
   try {
      const [{ data: kyc }, { data: ps }] = await Promise.all([
         kycName === undefined
            ? svc
                 .from('kyc_identities')
                 .select('full_name')
                 .eq('user_id', userId)
                 .not('full_name', 'is', null)
                 .order('session_created_at', { ascending: false })
                 .limit(1)
                 .maybeSingle()
            : Promise.resolve({ data: null }),
         svc.from('pre_screenings').select('name').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle()
      ]);
      return realHolderName((kyc as { full_name?: unknown } | null)?.full_name, (ps as { name?: unknown } | null)?.name);
   } catch (err) {
      console.warn('document scan: holder name not read', err instanceof Error ? err.message : String(err));
      return null;
   }
};

/** ai_usage label for the extra read below, so its cost is told apart from the ordinary reads (income_read). */
export const GEMINI_COPY_FEATURE = 'income_read_scan_copy';

type ReaderFile = { name: string; mime: string; bytes: Uint8Array<ArrayBuffer>; password?: string };
type CopyReader = (apiKey: string, files: ReaderFile[], opts: { scan: true; feature: string; photoReader?: PhotoReader }) => Promise<{ doc: Extracted | null }>;

/**
 * The pre-screening files Gemini grades come back only as its summary, so no full copy exists. With the setting on,
 * a DeepSeek key and at least one open file, ONE extra read of those files is started whose only use is the copy
 * (keep). It runs in the background: the grade never waits for it, its result is used for nothing else, every error
 * is swallowed (logged by message only), and the function is kept alive until it is done. Off, no key or no files =
 * no call at all (null). The promise is returned for tests only.
 */
export const copyGeminiGraded = (
   go: {
      scans: boolean;
      apiKey: string | null | undefined;
      files: ReaderFile[];
      /** The photo reader for this read (photoReader.ts): each photo alone, so two payslips are never read as one. Made when the read starts. */
      photos?: () => { photoReader?: PhotoReader } | Promise<{ photoReader?: PhotoReader }>;
   },
   read: CopyReader,
   keep: (doc: Extracted) => void
): Promise<void> | null => {
   const apiKey = go.apiKey;
   if (!go.scans || !apiKey || !go.files.length) return null;
   const files = go.files;
   const work = (async () => {
      try {
         // Off the grade's turn: nothing of this read runs before the grade goes on.
         await new Promise((r) => setTimeout(r, 0));
         const out = await read(apiKey, files, { scan: true, feature: GEMINI_COPY_FEATURE, ...(await go.photos?.()) });
         if (out?.doc) keep(out.doc);
      } catch (err) {
         console.warn('document scan: Gemini-graded copy not read', err instanceof Error ? err.message : String(err));
      }
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   return work;
};

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
