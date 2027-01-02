// Statement step (spec 3.11 update): the read of each file a borrower adds to their open statement, for
// check-loan-input kind statement_read (no new edge function: the project is at its function cap).
//   - Only the caller's own OPEN statement; files only from their own folders: income-docs
//     {user id}/statement-… (loan requests) or their open pre-screening's {token}/intake-gcash-… (registration).
//   - Locked PDFs: up to 24 candidates (MAX_TRIES) from the provider's published rule and the borrower's own account data
//     (statementPasswords.ts), or the password they typed for this one read. In memory only: never stored,
//     logged, sent to the AI or put in an event. Opened with unpdf (pdf.js), the reader incomeDocs already uses.
//   - Each file is read on its own (incomeDocs.readIncomeDoc, DeepSeek Flash) so its dates are its own; long
//     PDFs read their first 100 pages (a longer one, or one with pages the AI could not read in time, also has
//     EVERY page's text checked for the listed gambling
//     names, no AI: deps.gamblingNames). The rows go to the statement's draft (service role only), merged with the
//     rows read before, so overlapping screenshots count once; the numbers are worked out in code from the
//     merged rows (intakeHistory.historyFacts: money in, betting, other lenders, gaps).
//   - Pages the AI left out are read once more (betterRead). When some are still missing, the file's days come from the
//     text of every page too (textRowDays.ts), not only from the few rows that were read.
//   - The reply says what she can see and what is still missing (statementCoverage.ts) so the card can say
//     "I can see 12 Nov to 28 Nov. I still need 1 Nov to 11 Nov."
//   - Every photo in it (a screenshot, a photo of a screen, a scanned PDF) is also read line by line for betting, the
//     same Gemini read pre-screening uses (statementGambling.checkPhotosForGambling, next to the read above): the
//     amount reader misses names on photos. What it found, or that it could not check, is kept on the file
//     (files[].gambling, photoGambling.ts). A listed name joins bet_names. The borrower is never told about it, and a
//     check that failed never makes their file "unreadable": the team is told instead.
//   - A photo Gemini could not read goes to the backup reader (gamblingBackupRead.photoBackup). What that one finds is
//     only for the team to look at: it never joins bet_names, and the photo still counts as not checked.
//   - At registration the same read is saved as the income questions' GCash history read (intake_save_read
//     'gcash'), so the interviewer asks its own follow-up once and the server's grading sees it.
//   - EVIDENCE read-then-ask (switch evidence_signup, Philippines only, an open sign-up pre-screening): that saved read
//     also carries the GCash card's follow-up questions (intakeFollowups.ts asksOf('gcash', …): who a big sender is,
//     where cash put in came from), worked out in code from the merged rows of EVERY file sent so far — each call
//     replaces the list, it never adds to it. intake_save_read clears the old answers about the 'gcash' card whenever
//     a new read is saved, as on the GCash card. Switch off: no extra query, the same saved read as before.
// Dependencies are injected (StatementDeps) so the deno tests run without DeepSeek or a database.
import { betDays, type BetSize, sizeOfLines } from './betSize.ts';
import { getDocumentProxy } from 'npm:unpdf@1.8.1';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type DocKind, docKindOf } from './docKind.ts';
import { DOCUMENT_SCANS_KEY, keepDocumentScan, type ScanInput, scansOnValue } from './documentScans.ts';
import { INCOME_DEFINITIONS_KEY, incomeDefinitionsOnValue } from './incomeDefinitions.ts';
import { currencyOf, PER_USD } from './foreignPay.ts';
import { cutOffRefused, type Extracted, type IncomeProofRead, loanRows, namesMatch, readIncomeDoc, readPdfInfo } from './incomeDocs.ts';
import { PAPER_CUT_OFF_KEY, paperCutOffOn } from './paperCutOff.ts';
import { pictureOfNoPaper, UNREAD_PHOTOS_KEY, unreadPhotosOn } from './unreadPhotos.ts';
import { NO_LINE_NO_DATE } from './historyDates.ts';
import { PHOTO_READER_KEY, photoReaderIf, photoReaderOnValue } from './photoReader.ts';
import { geminiKeyOf } from './incomeDocPapers.ts';
import { asksOf, withAsks, withoutAsks } from './intakeFollowups.ts';
import { DEFAULT_LISTS, historyFacts, type Lists, mergeTransactions, toLines } from './intakeHistory.ts';
import { matchGambling } from './intakeInterviewSignals.ts';
import { loadIntakeSettings, paperQuestionsOn, takesPapers, toIntakeRead } from './intakeRead.ts';
import { addDays, coverageOf, type Coverage, fileRange, isIsoDay, isOld, LOOKBACK_DAYS, manilaToday, MIN_DAYS_DEFAULT, monthShown, type Range, type ReadRange, RECENT_DAYS, thinStatement } from './statementCoverage.ts';
import { type GapRow, tailCut } from './photoGaps.ts';
import { photoBackup } from './gamblingBackupRead.ts';
import { fileMarkers } from './fileForensics.ts';
import { biggest, clashesWith, type SeenHistory } from './paperClash.ts';
import { madeUpSigns } from './paperFake.ts';
import { historySeen, loadPersonHistories } from './paperFindings.ts';
import { asideBets, type PhotoMark } from './photoGambling.ts';
import { checkPhotosForGambling, gamblingInLines, pdfLines, type PhotoCheck, photoMark, scannedPdfNames } from './statementGambling.ts';
import { noteLockedPdfsLater } from './lockedPdfs.ts';
import { passwordCandidates, providerOf, typedMatchesSurname, typedTries } from './statementPasswords.ts';
import { scanFacts } from './scanFacts.ts';
import { countedCurrency, moneyInOnce, pesosOf, rowsInPesos, type StatementTx } from './statementMoney.ts';
import { rowDaysInLines } from './textRowDays.ts';

export const STATEMENT_KINDS = new Set(['statement_read']);
export const STATEMENT_MAX_FILES = 20;
export const STATEMENT_FILES_PER_CALL = 6;
// Pages of one PDF the AI reads. Was 12 until 2026-12-13: a one-month statement can run to around 90 pages, and the
// betting total on the card then came from its first days only. Timed on the live function (statementBench, a made-up
// 92-page statement): the whole file read in about 3 s, all 92 pages, so the limit is now a safety net only.
export const STATEMENT_MAX_PAGES = 100;
// The longest one model call of a statement read may take (the borrower's app waits 120 s, src/lib/statement/api.ts).
// Pages that fail or run out of time are left out and the statement is marked like one over the page limit.
/** Page photos of a scanned PDF the reader looks at (incomeDocs.pdfJpegs' default). */
export const STATEMENT_SCAN_PAGES = 6;
export const STATEMENT_BATCH_TIMEOUT_MS = 60_000;
/** The second try, when the first left pages out: 60 s + 40 s stays under the 120 s the borrower's app waits (src/lib/statement/api.ts READ_TIMEOUT_MS). */
export const STATEMENT_RETRY_TIMEOUT_MS = 40_000;
// Rows kept in the statement's draft (was 600: a 92-page month has about 550, and a second file would push rows out).
export const STATEMENT_DRAFT_ROWS = 2500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HISTORY_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement', 'other']);
// The reader's own prompt is shared with /documents; this note is added for statements only.
export const STATEMENT_NOTE = `

THIS UPLOAD IS ONE FILE OF A BANK OR PAY-APP HISTORY covering about the last 30 days (screenshots of the app's history, a statement PDF, or a PHOTO OF A PHONE SCREEN taken with another phone: glare, an angle or moiré lines are normal, read what you can). Read every row with its date. A payslip, a bill, an ID or anything that is not a list of money in and out keeps its own doc_type.
When it is NOT such a list, start unreadable_reason with one of these words and a colon: HOME (an app's home, wallet or balance screen), RECEIPT (one transaction, a receipt or a single "Sent" / transfer screen), QR (a QR code), ID (an ID card or a selfie), PAYSLIP, BILL, OTHER. Then say what it is.
Many bank apps group the rows under a date line ("NOV 23") instead of printing a date on each row: every row takes the date of the date line above it. A screenshot can start in the middle of a day, so its first rows (or all of them) have no date line above them. That is STILL such a list, never OTHER: keep its doc_type, ${NO_LINE_NO_DATE}, and when no row on the page can be dated start unreadable_reason with NODATE and a colon.`;

export type Problem = 'wrong_doc' | 'unreadable' | 'other_name' | 'locked' | 'old' | 'upload_failed';
const PRIORITY: Problem[] = ['locked', 'upload_failed', 'wrong_doc', 'unreadable', 'other_name', 'old'];
/** What a statement's first page prints: its last day and its two balances. They tell when the last pages were not sent. */
export type Printed = { to: string; open: number; close: number };
export type StatementRowLite = { id: string; user_id: string; status: string; context: string; pre_screening_id: string | null; source_app: string | null; files: Array<{ path: string; mime?: string; from?: string | null; to?: string | null; problem?: string | null; gambling?: PhotoMark | null; printed?: Printed | null; clash?: string | null; on?: string | null; pages_failed?: number | null }>; bet_names?: string[] | null; page_capped?: boolean | null };
export type FileOut = {
   path: string;
   mime: string;
   pages: number | null;
   from: string | null;
   to: string | null;
   problem: Problem | null;
   /** A photo's gambling read (photoGambling.ts). Saved for the team; never in the reply to the borrower. */
   gambling?: PhotoMark;
   /** How much was bet, from the photo read or a long PDF's text (betSize.ts). For the team too, never in the reply. */
   bet?: BetSize;
   /** A long PDF: not every page was read, and its text could not be searched for betting names. For the team too. */
   names_unchecked?: boolean;
   /** How many pages the AI could not read, also on the second try: its rows are not complete. For the team too. */
   pages_failed?: number;
   /** The last day and balances printed on it, for the count of days over all files (cutOf). Never in the reply. */
   printed?: Printed;
   /** The day we read it: days we asked for after that stay good for a while (statementCoverage.ASK_GOOD_DAYS). Never in the reply. */
   on?: string;
   /**
    * This history and another one of theirs can't both be true for one account (paperClash.ts, George 2026-12-29): the
    * words for the team. From then on the money in of this statement is not counted. Never in the reply.
    */
   clash?: string;
   /** The file itself says an AI made or redrew it (fileForensics.ts), also a page our reader could not use. For the team. Never in the reply. */
   ai_stamp?: true;
   /** A day or an address on it that can't be real (paperFake.ts), in the team's words. Never in the reply. */
   made_up?: string;
};
export type StatementReadReply =
   | { ok: false; error: string }
   | {
        ok: true;
        files: Array<Omit<FileOut, 'gambling' | 'bet' | 'names_unchecked' | 'printed' | 'on' | 'clash' | 'ai_stamp' | 'made_up' | 'pages_failed'> & { doc_word?: string | null; doc_kind?: DocKind | null }>;
        problem: Problem | null;
        doc_word: string | null;
        /** What a wrong document was (home screen, receipt, QR, ID…); null when not a wrong document. */
        doc_kind: DocKind | null;
        /** The unreadable files have their amounts cut off (the photo is clear): ask for the whole page. */
        cut?: boolean;
        locked_path: string | null;
        coverage: Coverage;
        /**
         * What every file so far shows, last 35 days: money in and the number of rows. The phone uses it to ask for
         * a second account when this one shows little (machine.isQuiet). Left out for a long PDF (not every row read).
         * foreign = every row is in another currency (Wise, PayPal, Payoneer): asked for the account they spend from,
         * however much comes in (2026-12-27: pay lands on Wise, betting and bills are on the account they spend from).
         */
        seen?: { money_in: number; rows: number; foreign?: true };
        intake_read?: unknown;
     };

export type OpenResult = { ok: true; pages: number } | { ok: false; needsPassword: boolean };
export type StatementDeps = {
   today: () => string;
   loadStatement: (id: string) => Promise<StatementRowLite | null>;
   openPreScreening: (userId: string) => Promise<{ id: string; token: string } | null>;
   download: (bucket: 'income-docs' | 'pre-screenings', path: string) => Promise<{ mime: string; bytes: Uint8Array<ArrayBuffer> } | null>;
   /** A locked PDF, opened or not (lockedPdfs.ts): remembered, and a copy without the password saved, in the background. */
   locked?: (f: { userId: string; statementId: string; bucket: 'income-docs' | 'pre-screenings'; path: string; bytes: Uint8Array; password: string | null; typed: boolean }) => void;
   /** Opens a PDF with (or without) a password. Never throws, never logs the password. */
   openPdf: (bytes: Uint8Array<ArrayBuffer>, password?: string) => Promise<OpenResult>;
   /** opts.scan: the document_scans setting is on (the reader also gets incomeDocs.SCAN_NOTE). */
   read: (file: { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> }, password: string | null, opts?: { scan?: boolean }) => Promise<{ read: IncomeProofRead; doc: Extracted | null; failedPages?: number; failed?: true }>;
   account: (userId: string) => Promise<{ names: string[]; phones: string[]; birthdate?: string | null }>;
   lists: () => Promise<Lists>;
   minDays: () => Promise<number>;
   loadDraft: (id: string) => Promise<Extracted['transactions']>;
   saveDraft: (id: string, rows: Extracted['transactions']) => Promise<void>;
   saveRead: (id: string, files: FileOut[], summary: Record<string, unknown>) => Promise<boolean>;
   /** false = the save was refused (an error); true / nothing = saved. */
   saveIntakeRead: (preScreeningId: string, read: unknown) => Promise<boolean | void>;
   /**
    * EVIDENCE read-then-ask: true when this sign-up statement's read carries the follow-up questions — evidence_signup
    * on for this person, not on the Indonesia track, and this pre-screening still open for the income questions. With
    * the switch off it answers from the settings the read already loaded (no query of its own). Absent = never.
    */
   asksOn?: (userId: string, preScreeningId: string) => Promise<boolean>;
   /**
    * A PDF longer than STATEMENT_MAX_PAGES, or with pages the AI could not read: the listed gambling names found in the
    * text of EVERY page (no AI, no page limit; George 2026-12-13: page 1 of a 92-page Maya statement was all betting,
    * the reader stops at 12).
    * `days` = the days its rows print (textRowDays.ts). Null = its text could not be read. Absent = not checked.
    */
   gamblingNames?: (bytes: Uint8Array<ArrayBuffer>, password: string | null, ownNames: string[]) => Promise<{ names: string[]; bet?: BetSize; days?: string[] } | string[] | null>;
   /**
    * A scanned PDF (photos of pages, no text) longer than the reader's STATEMENT_SCAN_PAGES photos: the listed
    * gambling names from an AI read of every page photo (the text check above finds nothing in a scan). Null = not
    * a scan. `unread` = some pages could not be read: the file is then asked for again. Absent = not checked.
    */
   scanNames?: (bytes: Uint8Array<ArrayBuffer>, ownNames: string[]) => Promise<{ names: string[]; ai?: string[]; unread: boolean } | null>;
   /**
    * Any other photo (an image, or a scanned PDF the check above does not take): every line read by Gemini for betting.
    * Null = not a photo (a PDF with text). ok: false = it could not be checked. Absent = not checked.
    */
   photoGambling?: (file: { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> }, password: string | null, ownNames: string[]) => Promise<PhotoCheck | null>;
   /** document_scans setting (documentScans.ts). Absent = off. */
   scansOn?: () => Promise<boolean>;
   /** Keep the reader's full output of one file (background; never throws, never awaited). */
   saveScan?: (scan: ScanInput) => void;
   /** The histories we already have of them, from the saved copies. Absent = only this call's files are compared. */
   earlier?: (userId: string) => Promise<SeenHistory[]>;
};

/** What a non-statement document is, in the borrower's words ("This looks like a payslip"). Pure. */
export const docWordOf = (docType: string | null | undefined, reason: string | null | undefined): string => {
   if (docType === 'payslip') return 'payslip';
   if (docType === 'remittance') return 'receipt';
   if (docType === 'sss_contributions' || docType === 'business_permit') return 'paper';
   const r = String(reason ?? '').toLowerCase();
   if (/\bbill\b|electric|meralco|water|internet|postpaid/.test(r)) return 'bill';
   if (/\bid\b|identity|license|passport|umid|philsys/.test(r)) return 'ID';
   if (/payslip|pay slip|salary slip/.test(r)) return 'payslip';
   if (/receipt/.test(r)) return 'receipt';
   return 'photo';
};
export { type DocKind, docKindOf };
/**
 * A page of the transaction list with no date on it: the bank app prints the date once above each day's rows and
 * that line was scrolled off (one was called "a photo"). The reader's NODATE lead, or its own
 * words for it. Pure.
 */
const NO_DATE = /^\s*nodate\s*:|(transaction|history|list|rows?|entries)[^.]*\b(no|without|missing|lacks?) (visible |any |a )?dates?\b|\bundated\b|cannot be dated|can(no|')?t be dated/i;
export const undatedList = (reason: string | null | undefined) => NO_DATE.test(String(reason ?? ''));
const BLUR = /blur|unclear|can(no|')?t (be )?read|too dark|too small|cut off|illegible|unreadable|scanned|no text|could not read/i;

/**
 * The list of a pay app like Wise, PayPal or Payoneer in their own name (2026-12-27: two of these were refused as "a photo"). The
 * reader calls it freelance_earnings, the type for a freelancer's payouts. Their name, dated rows, and money going out as
 * well as in: an account's history. An earnings page (Upwork) shows no name or nothing going out, and stays refused. Pure.
 */
const ownWalletList = (doc: Extracted | null, accountNames: readonly string[]): boolean => {
   if (doc?.doc_type !== 'freelance_earnings' || !doc.holder_name || !accountNames.some((n) => namesMatch(doc.holder_name, n))) return false;
   const dated = doc.transactions.filter((t) => /^\d{4}-\d{2}-\d{2}/.test(String(t.date ?? '')) && Number.isFinite(t.amount));
   return dated.some((t) => t.amount > 0) && dated.some((t) => t.amount < 0);
};

/**
 * The better of two reads of one file: one that read something, then the one with fewer pages left out, then the one with
 * more rows; else the first. A read with no doc broke before it could count its pages, so its count says nothing. Pure.
 */
export const betterRead = <T extends { failedPages?: number; doc: { transactions: readonly unknown[] } | null }>(a: T, b: T): T => {
   if (!a.doc || !b.doc) return !a.doc && b.doc ? b : a;
   const fewer = (a.failedPages ?? 0) - (b.failedPages ?? 0);
   return fewer > 0 || (fewer === 0 && b.doc.transactions.length > a.doc.transactions.length) ? b : a;
};

/** The days a file shows: what was read of it and the days its own text prints (sorted), together. Pure. */
const withTextDays = (read: Range | null, days: readonly string[]): Range | null => {
   if (!days.length) return read;
   const [first, last] = [days[0], days[days.length - 1]];
   return read ? { from: read.from < first ? read.from : first, to: read.to > last ? read.to : last } : { from: first, to: last };
};

/** One file's read → its problem (if any) and the rows that count. Pure. */
export const classifyRead = (
   r: { read: IncomeProofRead; doc: Extracted | null },
   ctx: { accountNames: string[] }
): { problem: Problem | null; docWord: string | null; docKind?: DocKind; rows: Extracted['transactions']; undated?: boolean; cut?: boolean } => {
   const docType = r.doc?.doc_type ?? r.read.doc_type ?? null;
   // A photo nobody could read (unreadPhotos.ts), whatever kind of paper it looked like: send it again.
   if (r.doc?.photo_unread) return { problem: 'unreadable', docWord: null, rows: [] };
   // A page of the list with no date on it is not a wrong document: it is a page we cannot place on its own
   // (readStatementFiles keeps it without a problem when another page of the same statement has dates).
   const amounts = (r.doc?.transactions ?? []).filter((t) => Number.isFinite(t.amount) && t.amount !== 0);
   const noDates = amounts.length > 0 && !amounts.some((t) => /^\d{4}-\d{2}-\d{2}/.test(String(t.date ?? '')));
   if ((!docType || HISTORY_TYPES.has(docType)) && !(r.read.period_start || r.read.period_end) && (noDates || undatedList(r.read.problem ?? r.doc?.unreadable_reason)))
      return { problem: 'unreadable', docWord: null, rows: [], undated: true };
   if (docType && !HISTORY_TYPES.has(docType) && !ownWalletList(r.doc, ctx.accountNames)) return { problem: 'wrong_doc', docWord: docWordOf(docType, r.read.problem), docKind: docKindOf(docType, r.read.problem ?? r.doc?.unreadable_reason), rows: [] };
   if (!r.read.readable || !r.doc) {
      const reason = r.read.problem ?? r.doc?.unreadable_reason ?? '';
      // Refused for its cut-off amounts (incomeDocs cutOffRefused, never with the switch off): the photo is clear, so the card asks for the whole page, not a clearer one.
      const cut = cutOffRefused(r.doc);
      if (!reason || (BLUR.test(reason) && !pictureOfNoPaper(reason)) || /no file the AI can open/.test(reason)) return { problem: 'unreadable', docWord: null, rows: [], ...(cut ? { cut: true } : {}) };
      return { problem: 'wrong_doc', docWord: docWordOf(docType, reason), docKind: docKindOf(docType, reason), rows: [] };
   }
   const rows = r.doc.transactions.filter((t) => /^\d{4}-\d{2}-\d{2}/.test(t.date) && Number.isFinite(t.amount) && t.amount !== 0);
   if (!rows.length && !(r.read.period_start || r.read.period_end)) return { problem: 'unreadable', docWord: null, rows: [] };
   const holder = r.read.holder_name;
   const other = Boolean(holder) && ctx.accountNames.length > 0 && !ctx.accountNames.some((n) => namesMatch(holder, n));
   return { problem: other ? 'other_name' : null, docWord: null, rows };
};

/** The provider id the howto table uses, from what the reader saw (GCash, Maya, BPI…). Pure. */
export const providerOfInstitution = (inst: string | null | undefined): string | null => {
   const s = String(inst ?? '').toLowerCase();
   const map: Array<[RegExp, string]> = [
      [/gcash|g-xchange|mynt/, 'gcash'],
      [/\bmaya\b|paymaya/, 'maya'],
      [/\bbpi\b|bank of the philippine islands/, 'bpi'],
      [/\bbdo\b|banco de oro/, 'bdo'],
      [/unionbank/, 'unionbank'],
      [/landbank|land bank/, 'landbank'],
      [/gotyme/, 'gotyme'],
      [/\bcimb\b/, 'cimb'],
      [/shopeepay|maribank|seabank/, s.includes('seabank') ? 'seabank' : 'shopeepay'],
      [/tonik/, 'tonik'],
      [/coins\.ph|\bcoins\b/, 'coins'],
      [/metrobank/, 'metrobank'],
      [/security bank/, 'securitybank'],
      [/grabpay|grab/, 'grabpay'],
      [/palawan/, 'palawanpay']
   ];
   return map.find(([re]) => re.test(s))?.[1] ?? null;
};

const pathOk = (path: string, userId: string, token: string | null) => {
   if (path.includes('..') || path.length > 200) return null;
   if (new RegExp(`^${userId}/statement-[A-Za-z0-9._-]+$`).test(path)) return 'income-docs' as const;
   if (token && new RegExp(`^${token}/intake-gcash-[A-Za-z0-9._-]+$`).test(path)) return 'pre-screenings' as const;
   return null;
};
const mimeOf = (path: string, given: string) =>
   given && given !== 'application/octet-stream' ? given : path.endsWith('.pdf') ? 'application/pdf' : path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';

/**
 * Read the files just added to the caller's open statement. Never throws; a password is never part of any
 * error, log line, saved field or reply.
 */
export async function readStatementFiles(deps: StatementDeps, userId: string, body: Record<string, unknown>): Promise<StatementReadReply> {
   const id = typeof body.statement_id === 'string' ? body.statement_id : '';
   const paths = (Array.isArray(body.paths) ? body.paths : []).filter((p): p is string => typeof p === 'string');
   const typed = typeof body.password === 'string' && body.password.length > 0 && body.password.length <= 64 ? body.password : null;
   const attach = body.mode === 'attach';
   if (!UUID.test(id) || !paths.length || paths.length > STATEMENT_FILES_PER_CALL) return { ok: false, error: 'bad_request' };
   const row = await deps.loadStatement(id);
   if (!row || row.user_id !== userId || row.status !== 'open') return { ok: false, error: 'not_found' };
   if (row.files.length + paths.length > STATEMENT_MAX_FILES) return { ok: false, error: 'too_many_files' };
   const ps = paths.some((p) => p.includes('/intake-gcash-')) ? await deps.openPreScreening(userId) : null;
   const buckets = paths.map((p) => pathOk(p, userId, ps?.token ?? null));
   if (buckets.some((b) => !b)) return { ok: false, error: 'bad_path' };
   const today = deps.today();
   const minDays = await deps.minDays();

   // Other proof (passbook photo, receipts…): kept for a person, not read.
   if (attach) {
      const files: FileOut[] = paths.map((p) => ({ path: p, mime: mimeOf(p, ''), pages: null, from: null, to: null, problem: null }));
      await deps.saveRead(id, files, {});
      const shown = shownFiles(row.files, row.files.some((f) => f.printed) ? await deps.loadDraft(id) : []);
      return { ok: true, files, problem: null, doc_word: null, doc_kind: null, locked_path: null, coverage: coverageOf(ranges(shown), today, { minDays, month: monthShown(shown, today) }) };
   }

   const account = await deps.account(userId);
   const scan = (await (deps.scansOn?.() ?? Promise.resolve(false)).catch(() => false)) === true;
   // The provider's published rule first, then (a bank or unknown provider) the birthdate shapes, the weak Maya
   // rules last; at most MAX_TRIES, all local (statementPasswords.ts).
   const provider = providerOf(row.source_app);
   // What they typed: the file's password, or the mobile number their GCash is under.
   const theirs = typedTries(typed, account.names);
   let unlock: 'standard' | 'typed' | 'failed' | null = null;
   let surnameMatch: boolean | null = null;
   let pageCapped = false;
   // Listed gambling names from the full text of long PDFs (past the reader's page limit).
   const longPdfNames: string[] = [];
   const results = await Promise.all(
      paths.map(async (path, i) => {
         const got = await deps.download(buckets[i] as 'income-docs' | 'pre-screenings', path).catch(() => null);
         const base: FileOut = { path, mime: mimeOf(path, got?.mime ?? ''), pages: null, from: null, to: null, problem: null };
         if (!got) return { out: { ...base, problem: 'upload_failed' as Problem }, rows: [], docWord: null, docKind: null, read: null };
         const made = fileMarkers(got.bytes);
         if (made.aiLabel || made.generator) base.ai_stamp = true;
         let password: string | null = null;
         if (base.mime === 'application/pdf') {
            if (readPdfInfo(got.bytes).encrypted) {
               // The typed one first (they were asked for it), then the provider's rule from their own data.
               const tries = [...theirs, ...passwordCandidates(provider, account)];
               for (const pw of tries) {
                  const o = await deps.openPdf(got.bytes, pw);
                  if (o.ok) {
                     password = pw;
                     base.pages = o.pages;
                     break;
                  }
               }
               try {
                  deps.locked?.({ userId, statementId: id, bucket: buckets[i] as 'income-docs' | 'pre-screenings', path, bytes: got.bytes, password, typed: password !== null && theirs.includes(password) });
               } catch {
                  // never fails the read
               }
               if (password === null) {
                  unlock = unlock ?? 'failed';
                  return { out: { ...base, problem: 'locked' as Problem }, rows: [], docWord: null, docKind: null, read: null };
               }
               if (theirs.includes(password)) {
                  unlock = 'typed';
                  surnameMatch = (surnameMatch ?? true) && typedMatchesSurname(password, account.names);
               } else if (unlock !== 'typed') {
                  unlock = 'standard';
                  surnameMatch = surnameMatch ?? true;
               }
            } else {
               const o = await deps.openPdf(got.bytes);
               if (o.ok) base.pages = o.pages;
            }
         }
         const file = { name: `file-${i + 1}${base.mime === 'application/pdf' ? '.pdf' : ''}`, mime: base.mime, bytes: got.bytes };
         // A scan longer than the reader's page photos: every page photo is read for the listed names, next to the read.
         const longScan = base.mime === 'application/pdf' && password === null && (base.pages ?? 0) > STATEMENT_SCAN_PAGES;
         const scanning = longScan ? (deps.scanNames?.(got.bytes, account.names) ?? Promise.resolve(null)).catch(() => null) : Promise.resolve(null);
         // Every other photo, and a PDF of any length whose text layer is broken: the line-by-line betting read, next to the
         // read. It never throws; if it ever did, the photo is one nobody checked.
         const checking: Promise<PhotoCheck | null> = scanning.then((s) =>
            s || !deps.photoGambling
               ? null
               : deps.photoGambling(file, password, account.names).catch(() => ({ files: 1, ok: false, lines: 0, listed: [], ai: [], error: 'failed' }))
         );
         const r = await (scan ? deps.read(file, password, { scan: true }) : deps.read(file, password)).catch(() => null);
         const scanned = await scanning;
         const photo = await checking;
         if (scanned) base.gambling = { ok: !scanned.unread, ...(scanned.names.length ? { names: scanned.names.slice(0, 5) } : {}), ...(scanned.ai?.length ? { ai: scanned.ai.slice(0, 3) } : {}) };
         else if (photo) base.gambling = photoMark(photo, 0);
         if (scanned && (!scanned.unread || scanned.names.length)) {
            pageCapped = true;
            longPdfNames.push(...scanned.names);
         }
         if (r?.failedPages) base.pages_failed = r.failedPages;
         let textDays: string[] = [];
         // Not every page reached the AI (over the page limit, or pages it could not read in time): the amounts
         // are incomplete, so every page's text is checked for the listed gambling names (no AI, no page limit).
         if (base.mime === 'application/pdf' && ((base.pages ?? 0) > STATEMENT_MAX_PAGES || (r?.failedPages ?? 0) > 0)) {
            pageCapped = true;
            const found = await (deps.gamblingNames?.(got.bytes, password, account.names) ?? Promise.resolve(null)).catch(() => null);
            const names = Array.isArray(found) ? found : (found?.names ?? []);
            longPdfNames.push(...names);
            if (found && !Array.isArray(found)) textDays = found.days ?? [];
            // Not searched, and no page photos read either: nobody has seen those pages (app_private.paper_not_checked says so).
            if (!found && !base.gambling) base.names_unchecked = true;
            if (names.length && found && !Array.isArray(found) && found.bet) base.bet = found.bet;
         }
         password = null;
         // document_scans on: keep the reader's full output for this file (background, never fails the read).
         if (scan && r?.doc) {
            try {
               deps.saveScan?.({ userId, preScreeningId: row.pre_screening_id, origin: 'statement', slot: null, paths: [path], doc: r.doc, holderName: account.names[0] ?? null, bytes: [got.bytes] });
            } catch {
               // never fails the read
            }
         }
         // Pages of a long scan nobody could read (and no listed name in the ones read): not passed quietly, asked for again.
         if (!r || (scanned?.unread && !scanned.names.length)) return { out: { ...base, problem: 'unreadable' as Problem }, rows: [], docWord: null, docKind: null, read: null };
         const c = classifyRead(r, { accountNames: account.names });
         // Another currency (Wise in Australian dollars): pesos from here on, never the bare number (statementMoney.ts).
         const cur = r.doc?.currency ?? r.read.currency;
         const rows = rowsInPesos(c.rows, cur);
         // Rows on the photo but not one line in the betting read: that read saw nothing, so it is not a check.
         if (photo) base.gambling = photoMark(photo, c.rows.length);
         if (photo?.bet) base.bet = photo.bet;
         // Every page of the file was read: what it prints can be held against its rows (cutOf).
         const { period_end: end, opening_balance: open, closing_balance: close } = r.doc ?? {};
         if (!c.problem && !longScan && !(r.failedPages ?? 0) && (base.pages ?? 0) <= STATEMENT_MAX_PAGES && isIsoDay(end) && open != null && close != null) base.printed = { to: end, open: pesosOf(open, cur), close: pesosOf(close, cur) };
         const range = c.problem === 'wrong_doc' || c.problem === 'unreadable' ? null : withTextDays(fileRange({ start: r.read.period_start, end: r.read.period_end }, c.rows.map((t) => t.date), today, { photo: base.mime.startsWith('image/') }), textDays);
         const problem: Problem | null = c.problem ?? (isOld(range, today) ? 'old' : null);
         return { out: { ...base, from: range?.from ?? null, to: range?.to ?? null, problem }, rows, docWord: c.docWord, docKind: c.docKind ?? null, read: r, undated: c.undated === true, cut: c.cut === true };
      })
   );
   // Our reader broke (no AI credit, no answer): nothing is known about their file. Never "wrong document" or "can't read
   // this one", and nothing is saved from the other files: the app says the check didn't work and tries again.
   if (results.some((x) => 'read' in x && x.read?.failed)) return { ok: false, error: 'read_failed' };
   // A page of the list with no date on it (the app's date line was scrolled off): with a dated page of the same
   // statement (this call or an earlier one) it is kept as a page, no problem and no days; on its own it stays
   // "I can't read this one" (that card asks for the whole page, with the dates).
   if (results.some((x) => 'undated' in x && x.undated) && (shownFiles(row.files, []).some((f) => f.range) || results.some((x) => x.out.from && x.out.to)))
      for (const x of results) if ('undated' in x && x.undated) x.out.problem = null;

   // All rows read so far (this call + the draft), counted once; the numbers from the last 35 days only.
   const before = await deps.loadDraft(id);
   const merged = mergeTransactions([{ transactions: before }, ...results.map((x) => ({ transactions: x.rows }))]);
   await deps.saveDraft(id, merged);
   // A first page prints the whole month, also when the last pages were not sent (its days
   // then counted as 30). The days after the last row are then not counted, and are asked for.
   for (const x of results) if (x.out.from && x.out.to) x.out.on = today;
   const shown = shownFiles([...row.files, ...results.map((x) => x.out)], merged);
   const counted = ranges(shown);
   // Last month's full statement is enough (monthShown). Its money in, betting and lenders are then read from its first
   // day, not only from the 35 days: else a "complete" month would show a third of the pay and miss earlier betting.
   const month = monthShown(shown, today);
   const coverage = coverageOf(counted, today, { minDays, month });
   // The month that ends on the newest day shown (statementCoverage quietUntil), when that is before the last week: the same.
   const m = coverage.month ?? (coverage.quiet && coverage.quiet.to < addDays(today, -(RECENT_DAYS - 1)) ? coverage.quiet : undefined);
   for (const x of results) if (x.out.problem === 'old' && x.out.to && ((coverage.month && x.out.to >= coverage.month.to) || (coverage.quiet && x.out.to >= coverage.quiet.from))) x.out.problem = null;
   const since = [addDays(today, -(LOOKBACK_DAYS - 1)), ...(m ? [m.from] : [])].sort()[0];
   const recent: StatementTx[] = merged.filter((t) => t.date.slice(0, 10) >= since && t.date.slice(0, 10) <= today);
   const lists = await deps.lists().catch(() => DEFAULT_LISTS);
   const facts = historyFacts({ transactions: recent }, lists, null, today);
   // Two currencies: the money in of one of them only, the pay sent on from Wise to the bank is the same money twice.
   const countedIn = countedCurrency(recent);
   const once = moneyInOnce(recent, countedIn);
   // Money in is one month's: with last month's statement accepted, pages of this month never add to it.
   const inMonth = m ? once.filter((t) => t.date.slice(0, 10) >= m.from && t.date.slice(0, 10) <= m.to) : once;
   const moneyIn = inMonth === recent ? facts.money_in : historyFacts({ transactions: inMonth }, lists, null, today).money_in;
   // Money in a currency we have no rate for: how much came in is not known, so nothing is said about it.
   const noRate = recent.some((t) => t.cur && !PER_USD[t.cur]);
   // Known from the first row on, also for a long PDF and for a currency we have no rate for.
   const foreign = recent.length > 0 && recent.every((t) => t.cur);
   const spans = counted.filter((r): r is Range => Boolean(r));
   const holders = results.map((x) => x.out.problem === 'other_name' ? false : x.read?.read.holder_name ? true : null);
   const anyPdf = results.some((x) => x.out.mime === 'application/pdf');
   const firstRead = results.find((x) => x.read?.read.readable)?.read ?? null;
   // Listed names printed on the photos, this call's and the earlier ones' (a file read again counts as read now). Not the
   // bare name on a file that is not a history at all: that one is for the team to look at (photoGambling.bettingView).
   // Betting PAID on such a file does count (photoGambling.asideBets).
   const allFiles = [...row.files.filter((f) => !paths.includes(f.path)), ...results.map((x) => x.out)];
   const photoNames = allFiles.filter((f) => f.problem !== 'wrong_doc').flatMap((f) => (Array.isArray(f.gambling?.names) ? f.gambling.names : []));
   const betByDay = betDays(
      toLines({ transactions: recent })
         .filter((l) => l.dir === 'out' && matchGambling(l.text, lists.merchants))
         .map((l) => ({ d: l.date, php: l.amount }))
   );
   const aside = asideBets(allFiles, betByDay);
   const summary: Record<string, unknown> = {
      days_covered: coverage.days,
      income_in_php: noRate && !moneyIn ? null : moneyIn,
      date_from: spans.length ? spans.map((r) => r.from).sort()[0] : null,
      date_to: spans.length ? spans.map((r) => r.to).sort().slice(-1)[0] : null,
      gaps: { need: coverage.need, longest_gap_days: facts.longest_gap_days, stops_early: facts.stops_early },
      bet_total_php: Math.round(facts.bet.total + aside.php),
      bet_days: facts.bet.days,
      bet_by_day: betDays([...betByDay, ...aside.days]),
      // A long PDF's names stay through later calls (the rows of its unread pages are not in the draft).
      bet_names: [...new Set([...facts.bet.names, ...longPdfNames, ...photoNames, ...aside.names, ...(pageCapped || row.page_capped ? (row.bet_names ?? []) : [])])].slice(0, 8),
      bet_hold: facts.bet.hold,
      lender_out_php: Math.round(facts.bet.lenderOut),
      lender_names: facts.bet.lenders.slice(0, 8),
      holder_match: holders.includes(false) ? false : holders.includes(true) ? true : null,
      unlock,
      unlock_surname_match: surnameMatch,
      page_capped: pageCapped,
      source_app: providerOfInstitution(firstRead?.read.institution),
      route: anyPdf ? 'file' : 'screenshots',
      problems: [...new Set(results.map((x) => x.out.problem).filter(Boolean))]
   };
   // Two histories of one account that can't both be true (one with ₱4.15 left, one with ₱152,500): added up they looked like
   // one good month. The rows stay (betting and lenders are still read from them), the money in is not counted, and a person
   // decides. The borrower's reply says nothing about it.
   const files = results.map((x) => x.out);
   const mine = results.flatMap((x) => {
      const h = x.out.problem === 'wrong_doc' || !('read' in x) || !x.read?.doc ? null : historySeen(x.read.doc.doc_type, x.read.doc);
      return h ? [{ h, out: x.out }] : [];
   });
   // Not loaded: not compared here. The warnings at sign-up compare them again and say so when they can't (redFlags).
   const others =
      mine.length && deps.earlier
         ? await deps.earlier(userId).catch((err) => {
              console.warn('statement: earlier histories not compared', err instanceof Error ? err.message : err);
              return [];
           })
         : [];
   const found = mine.flatMap(({ h, out }) => clashesWith(h, [...mine.flatMap((x) => (x.h === h ? [] : [x.h])), ...others]).map((c) => ({ c, out })));
   // On one file, the biggest difference: the list of files has a size limit when it is saved.
   const [top] = found.sort((a, b) => biggest(a.c, b.c));
   if (top) top.out.clash = top.c.text;
   // A payment on a day still to come: told, and a person decides. The money in is counted as before.
   for (const x of results) {
      const [sign] = 'read' in x && x.read?.doc ? madeUpSigns({ docType: x.read.doc.doc_type, extracted: x.read.doc, sentDay: today }) : [];
      if (sign && !files.some((f) => f.made_up)) x.out.made_up = sign.slice(0, 300);
   }
   const notCounted = files.some((f) => f.clash) || row.files.some((f) => f.clash && !paths.includes(f.path));
   // 0, not null: the save keeps the last number when it gets none.
   if (notCounted) summary.income_in_php = 0;
   await deps.saveRead(id, files, summary);

   // Registration: the same read is the income questions' GCash history (the interviewer follows up on it).
   let intakeRead: unknown;
   if (row.context === 'registration' && row.pre_screening_id && firstRead && merged.length) {
      // Every row is in pesos by now (rowsInPesos), so the read is too. Its own currency stays only when we have no rate for it.
      const paper = currencyOf(firstRead.read.currency);
      const inPesos = countedIn ? { currency: 'PHP' } : {};
      // Loans paid out to them are in the money in, but never in the income figure (told from every row of every file).
      const loans = loanRows(merged);
      const synth: IncomeProofRead = {
         ...firstRead.read,
         ...(paper === 'PHP' ? {} : inPesos),
         period_start: summary.date_from as string | null,
         period_end: summary.date_to as string | null,
         months_covered: Math.max(1, Math.round(coverage.days / 30)),
         transactions: recent.length,
         monthly_in: moneyIn,
         loans_in: loans.size ? moneyIn - historyFacts({ transactions: inMonth.filter((t) => !loans.has(t)) }, lists, null, today).money_in : 0
      };
      const doc = firstRead.doc
         ? {
              ...firstRead.doc,
              ...(paper === 'PHP' ? {} : { ...inPesos, opening_balance: firstRead.doc.opening_balance && pesosOf(firstRead.doc.opening_balance, paper), closing_balance: firstRead.doc.closing_balance && pesosOf(firstRead.doc.closing_balance, paper) }),
              transactions: once
           }
         : null;
      const firstPath = files.find((f) => f.path.includes('/intake-gcash-'))?.path ?? files[0].path;
      // statement: true — when it shows money coming in it also stands in for the income proof (cards.statementIncomeRead).
      // Pay is worked out from every deposit read and the days every file shows, not from the last 35 days against the
      // first date of all (2026-12-24: each payday before those 35 days then counted as "no pay").
      const base = toIntakeRead('gcash', firstPath, synth, doc, { lists, today, pay: { rows: moneyInOnce(merged, countedIn), seen: spans } });
      // TOO THIN (2026-12-13): a few days, or a history that ended weeks ago, is not a month of income: it stays the
      // history (betting, lenders) but never stands in for the income proof (cards.statementCandidate).
      const thin = base.history ? thinStatement(base.history.span_days, base.history.to, today) : null;
      // The days the files really show, not first date to last (an old photo next to a new one is not a year of history).
      // Two histories that contradict each other: the same, whatever they add up to.
      const set = notCounted ? { why: 'person' as const, days: coverage.days } : thin;
      const read = { ...base, statement: true as const, shown_days: coverage.days, ...(set ? { thin: set } : {}) };
      intakeRead = read;
      // EVIDENCE read-then-ask: the GCash card's questions, from the merged rows of every file so far (built here, once
      // per save of the whole read, never per file): the same ask ids (gcash:s0…) the phone, the answer and the team
      // view already know. Their own money in is not asked about as someone else's (the account's real name).
      // Peso papers and peso rows only: "₱35,000 came in" says nothing to somebody whose screen shows 1,000 dollars.
      if (doc && read.readable && paper === 'PHP' && deps.asksOn) {
         if (await deps.asksOn(userId, row.pre_screening_id).catch(() => false)) {
            const facts = scanFacts({ ...doc, transactions: once.filter((t) => !t.cur) }, { holderName: account.names[0] ?? null });
            const lines = Array.isArray(doc.payslip?.deduction_lines) && doc.payslip.deduction_lines.length > 0;
            intakeRead = withAsks(read, asksOf('gcash', facts, { lines }));
         }
      }
      const saved = await deps.saveIntakeRead(row.pre_screening_id, intakeRead).catch(() => false);
      // EVIDENCE: the asks never fail a save: refused with them, the read is saved again without them.
      if (saved === false && intakeRead !== read) {
         intakeRead = withoutAsks(intakeRead as typeof read);
         await deps.saveIntakeRead(row.pre_screening_id, intakeRead).catch(() => undefined);
      }
   }
   const worst = PRIORITY.find((p) => results.some((x) => x.out.problem === p)) ?? null;
   const worstFile = worst ? results.find((x) => x.out.problem === worst) : null;
   return {
      ok: true,
      // Without the betting marks: the borrower is never told what was looked for.
      files: results.map(({ out: { gambling: _marks, bet: _bet, names_unchecked: _unchecked, printed: _printed, on: _on, clash: _clash, ai_stamp: _stamp, made_up: _madeUp, pages_failed: _pagesFailed, ...out }, docWord, docKind }) => ({ ...out, doc_word: docWord, doc_kind: docKind })),
      problem: worst,
      doc_word: worstFile?.docWord ?? null,
      doc_kind: worst === 'wrong_doc' ? (worstFile?.docKind ?? 'other') : null,
      // Every unreadable file of this send has its amounts cut off: the blur card asks for the whole page instead.
      ...(worst === 'unreadable' && results.filter((x) => x.out.problem === 'unreadable').every((x) => 'cut' in x && x.cut) ? { cut: true } : {}),
      locked_path: results.find((x) => x.out.problem === 'locked')?.out.path ?? null,
      coverage,
      ...((pageCapped || row.page_capped || noRate) && !foreign ? {} : { seen: { money_in: Math.round(Number(moneyIn) || 0), rows: recent.length, ...(foreign ? { foreign: true as const } : {}) } }),
      ...(intakeRead ? { intake_read: intakeRead } : {})
   };
}

const fileOf = (f: { mime?: string | null; from?: string | null; to?: string | null; problem?: string | null }) => ({
   mime: f.mime ?? '',
   range: f.from && f.to && f.problem !== 'wrong_doc' && f.problem !== 'unreadable' ? { from: f.from, to: f.to } : null
});
type SavedFile = { mime?: string | null; from?: string | null; to?: string | null; problem?: string | null; printed?: Printed | null; on?: string | null };
/**
 * The end of a statement whose last pages were not sent (photoGaps.tailCut over the rows of every file so far). Only when a
 * row of the last day shown has its balance: without one, a single misread row would look like missing pages. Pure.
 */
export const cutOf = (files: readonly SavedFile[], rows: readonly GapRow[]): Range | null => {
   const last = rows.map((r) => r.date).filter(isIsoDay).sort().pop();
   if (!rows.some((r) => r.date === last && r.balance != null)) return null;
   for (const { printed: p } of files) {
      const cut = p ? tailCut({ period_end: p.to, opening_balance: p.open, closing_balance: p.close, transactions: rows }) : null;
      if (cut) return cut;
   }
   return null;
};
/** Each file with the days it really shows: a photo, or a file that prints its balances, never counts past the cut. Pure. */
const shownFiles = (files: readonly SavedFile[], rows: readonly GapRow[]) => {
   const cut = cutOf(files, rows);
   return files.map((f) => {
      const { mime, range } = fileOf(f);
      const clip = cut && range && range.to >= cut.from && (f.printed || mime.startsWith('image/'));
      return { mime, on: f.on, ...(clip ? { prints: range.to } : {}), range: clip ? (range.from < cut.from ? { from: range.from, to: addDays(cut.from, -1) } : null) : range };
   });
};
const ranges = (files: ReadonlyArray<{ range: Range | null; on?: string | null; prints?: string }>): Array<ReadRange | null> =>
   files.map((f) => (f.range ? { ...f.range, ...(f.on ? { on: f.on } : {}), ...(f.prints ? { prints: f.prints } : {}) } : null));

/** Opens a PDF with unpdf (pdf.js). A wrong or missing password is a plain "no"; nothing is logged. */
export const openPdfWithUnpdf = async (bytes: Uint8Array<ArrayBuffer>, password?: string): Promise<OpenResult> => {
   try {
      const pdf = await getDocumentProxy(new Uint8Array(bytes), password ? { password } : undefined);
      const pages = pdf.numPages;
      await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.();
      return { ok: true, pages };
   } catch (err) {
      return { ok: false, needsPassword: (err as { name?: string } | null)?.name === 'PasswordException' };
   }
};

// The statement settings (minimum days, document_scans, income_definitions), read once per client (one per call) in one query.
const statementSettings = new WeakMap<SupabaseClient, Promise<Record<string, string | null>>>();
const settingsOf = (svc: SupabaseClient) => {
   let got = statementSettings.get(svc);
   if (!got) {
      got = Promise.resolve(svc.from('telegram_bot_settings').select('key, value').in('key', ['statement_min_days_covered', DOCUMENT_SCANS_KEY, INCOME_DEFINITIONS_KEY, PHOTO_READER_KEY, PAPER_CUT_OFF_KEY, UNREAD_PHOTOS_KEY])).then(
         ({ data }) => Object.fromEntries(((data as Array<{ key: string; value: string | null }> | null) ?? []).map((r) => [r.key, r.value])),
         () => ({})
      );
      statementSettings.set(svc, got);
   }
   return got;
};

// The team's lists and the evidence_signup switch: one settings query per client (one per call), intakeRead's own. The
// switch check reuses it, so with the switch off nothing more is asked of the database.
const intakeSettingsBy = new WeakMap<SupabaseClient, ReturnType<typeof loadIntakeSettings>>();
const intakeSettingsOf = (svc: SupabaseClient) => {
   let got = intakeSettingsBy.get(svc);
   if (!got) {
      got = loadIntakeSettings(svc);
      intakeSettingsBy.set(svc, got);
   }
   return got;
};

/** The Gemini key, asked for once per client (a call can hold 6 photos). Null = none: the photos are then not checked. */
const geminiKeys = new WeakMap<SupabaseClient, Promise<string | null>>();
const geminiKeyOnce = (svc: SupabaseClient) => {
   const got = geminiKeys.get(svc) ?? geminiKeyOf(svc);
   geminiKeys.set(svc, got);
   return got;
};

/** The real dependencies (service role client). `backup`: one for the whole call, whose files are read side by side. */
export const statementDeps = (svc: SupabaseClient, apiKey: string | undefined, backup = photoBackup(svc, 'statement')): StatementDeps => ({
   today: () => manilaToday(),
   loadStatement: async (id) => {
      const { data } = await svc.from('borrower_statements').select('id, user_id, status, context, pre_screening_id, source_app, files, bet_names, page_capped').eq('id', id).maybeSingle();
      return (data as StatementRowLite | null) ?? null;
   },
   openPreScreening: async (userId) => {
      // After Send too, until the team decides: the interview still asks for the history then (intakeRead.takesPapers).
      const { data } = await svc.from('pre_screenings').select('id, token, status, team_decision').eq('user_id', userId).order('created_at', { ascending: false }).limit(5);
      const rows = (data ?? []) as Array<{ id: string; token: string; status: string; team_decision: string | null }>;
      const row = rows.find(takesPapers);
      return row ? { id: row.id, token: row.token } : null;
   },
   download: async (bucket, path) => {
      const file = await svc.storage.from(bucket).download(path);
      if (file.error || !file.data) return null;
      return { mime: file.data.type, bytes: new Uint8Array(await file.data.arrayBuffer()) };
   },
   openPdf: openPdfWithUnpdf,
   locked: (f) =>
      noteLockedPdfsLater(svc, [
         {
            file: { bucket: f.bucket, path: f.path, userId: f.userId, source: 'statement', sourceId: f.statementId, bytes: f.bytes },
            password: f.password,
            how: f.password === null ? null : f.typed ? 'typed' : 'standard'
         }
      ]),
   read: async (file, password, opts) => {
      if (!apiKey) throw new Error('no reader key');
      // income_definitions (incomeDefinitions.ts): from the settings query above, already on its way.
      const settings = await settingsOf(svc);
      const definitions = incomeDefinitionsOnValue(settings[INCOME_DEFINITIONS_KEY]);
      const readOnce = async (batchTimeoutMs: number) => {
         let failedPages = 0;
         const out = await readIncomeDoc(apiKey, [file], {
            note: STATEMENT_NOTE,
            maxPages: STATEMENT_MAX_PAGES,
            batchTimeoutMs,
            onPagesFailed: (n) => {
               failedPages += n;
            },
            ...(password ? { passwords: { [file.name]: password } } : {}),
            ...(opts?.scan ? { scan: true } : {}),
            ...(definitions ? { definitions: true } : {}),
            ...photoReaderIf(photoReaderOnValue(settings[PHOTO_READER_KEY]), svc),
            ...(paperCutOffOn([{ key: PAPER_CUT_OFF_KEY, value: settings[PAPER_CUT_OFF_KEY] }]) ? { refuseCutOff: true } : {}),
            ...(unreadPhotosOn([{ key: UNREAD_PHOTOS_KEY, value: settings[UNREAD_PHOTOS_KEY] }]) ? { refuseUnread: true } : {})
         });
         return failedPages ? { ...out, failedPages } : out;
      };
      const first: Awaited<ReturnType<StatementDeps['read']>> = await readOnce(STATEMENT_BATCH_TIMEOUT_MS);
      // Pages left out, some or all of them ("no page could be read in time" comes back as failed, with every page counted):
      // it mostly passes, so the file is read once more. Anything else that broke is answered as before.
      if (!first.failedPages) return first;
      return betterRead(first, await readOnce(STATEMENT_RETRY_TIMEOUT_MS).catch(() => first));
   },
   account: async (userId) => {
      // Real names only (the ID check's name, else the name typed on the pre-screening when it has 2+ words);
      // never a username / display name. Numbers: the sign-in phone (auth.users.phone) and the columns the
      // migrations add to public.users (whatsapp_number 20260921000000, viber_number 20261019090000); public.users
      // has no phone column.
      const [{ data: kyc }, { data: ps }, { data: user }, auth, { data: dob }] = await Promise.all([
         svc.from('kyc_identities').select('full_name').eq('user_id', userId).not('full_name', 'is', null).order('session_created_at', { ascending: false }).limit(1).maybeSingle(),
         svc.from('pre_screenings').select('name').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
         svc.from('users').select('whatsapp_number, viber_number').eq('id', userId).maybeSingle(),
         svc.auth.admin.getUserById(userId).then((r) => r.data?.user ?? null, () => null),
         // The birthdate for the bank rules: the newest APPROVED ID check only (never typed by the borrower).
         svc.from('kyc_identities').select('date_of_birth').eq('user_id', userId).ilike('session_status', 'approved').not('date_of_birth', 'is', null).order('session_created_at', { ascending: false }).limit(1).maybeSingle()
      ]);
      const u: Record<string, unknown> = { ...((user ?? {}) as Record<string, unknown>), phone: auth?.phone ?? null };
      const kycName = (kyc as { full_name?: string | null } | null)?.full_name;
      const psName = (ps as { name?: string | null } | null)?.name;
      const names = [kycName, psName && psName.trim().split(/\s+/).length >= 2 ? psName : null].filter((n): n is string => typeof n === 'string' && n.trim().length > 1);
      const phones = ['phone', 'whatsapp_number', 'viber_number'].map((k) => u[k]).filter((p): p is string => typeof p === 'string' && p.length > 0);
      const birthdate = (dob as { date_of_birth?: string | null } | null)?.date_of_birth ?? null;
      return { names, phones, birthdate };
   },
   lists: async () => (await intakeSettingsOf(svc)).lists,
   gamblingNames: async (bytes, password, ownNames) => {
      const lines = await pdfLines(bytes, password);
      if (!lines) return null;
      const { merchants } = (await intakeSettingsOf(svc)).lists;
      const hits = gamblingInLines(lines, merchants, ownNames);
      return { names: [...new Set(hits.map((h) => h.name))], bet: sizeOfLines(hits), days: rowDaysInLines(lines, manilaToday()) };
   },
   scanNames: async (bytes, ownNames) => {
      const [geminiKey, settings] = await Promise.all([geminiKeyOnce(svc), intakeSettingsOf(svc)]);
      return scannedPdfNames({ bytes, geminiKey, merchants: settings.lists.merchants, ownNames });
   },
   photoGambling: async (file, password, ownNames) => {
      const [geminiKey, settings] = await Promise.all([geminiKeyOnce(svc), intakeSettingsOf(svc)]);
      const these = { files: [file], passwords: password ? { [file.name]: password } : null, merchants: settings.lists.merchants, ownNames };
      // What Gemini can't read, the backup reader does: for the team to look at, never a turn-down (photoMark).
      return backup(await checkPhotosForGambling({ ...these, geminiKey, feature: 'statement_gambling' }), these);
   },
   asksOn: async (userId, preScreeningId) => {
      if (!paperQuestionsOn(await intakeSettingsOf(svc), userId)) return false;
      const [{ data: me, error: e1 }, { data: ps, error: e2 }] = await Promise.all([
         svc.from('users').select('market').eq('id', userId).maybeSingle(),
         svc.from('pre_screenings').select('id').eq('id', preScreeningId).eq('user_id', userId).eq('status', 'open').eq('intake_flow', true).maybeSingle()
      ]);
      return !e1 && !e2 && Boolean(ps) && (me as { market?: string | null } | null)?.market !== 'ID';
   },
   minDays: async () => {
      const n = Number((await settingsOf(svc)).statement_min_days_covered);
      return Number.isInteger(n) && n >= 1 && n <= 30 ? n : MIN_DAYS_DEFAULT;
   },
   scansOn: async () => scansOnValue((await settingsOf(svc))[DOCUMENT_SCANS_KEY]),
   saveScan: (scan) => {
      keepDocumentScan(svc, scan);
   },
   earlier: (userId) => loadPersonHistories(svc, userId),
   loadDraft: async (id) => {
      const { data } = await svc.from('borrower_statement_drafts').select('rows').eq('statement_id', id).maybeSingle();
      const rows = (data as { rows?: unknown } | null)?.rows;
      return Array.isArray(rows) ? (rows as Extracted['transactions']) : [];
   },
   saveDraft: async (id, rows) => {
      const { error } = await svc.from('borrower_statement_drafts').upsert({ statement_id: id, rows: rows.slice(0, STATEMENT_DRAFT_ROWS), updated_at: new Date().toISOString() });
      if (error) console.warn('statement: draft not saved', error.message);
   },
   saveRead: async (id, files, summary) => {
      const { data, error } = await svc.rpc('statement_save_read', { p_id: id, p_files: files, p_summary: summary });
      if (error) console.warn('statement: read not saved', error.message);
      return data === true;
   },
   saveIntakeRead: async (preScreeningId, read) => {
      const { error } = await svc.rpc('intake_save_read', { p_id: preScreeningId, p_card: 'gcash', p_read: read });
      if (error) console.warn('statement: intake read not saved', error.message);
      return !error;
   }
});

/**
 * How long the statement reader takes on one stored file, with a page limit of your choosing. Writes nothing and
 * messages nobody: kyc-cross-check {"statement_bench": {"bucket": "income-docs", "path": "...", "max_pages": 100}}.
 * For deciding STATEMENT_MAX_PAGES (the borrower's app waits READ_TIMEOUT_MS = 120 s for a read).
 */
export async function statementBench(svc: SupabaseClient, apiKey: string | undefined, o: { bucket?: unknown; path?: unknown; max_pages?: unknown; timeout_ms?: unknown }) {
   const bucket = o.bucket === 'pre-screenings' ? 'pre-screenings' : 'income-docs';
   if (typeof o.path !== 'string' || !o.path || !apiKey) return { ok: false, error: 'path and reader key needed' };
   const maxPages = Number.isInteger(o.max_pages) && Number(o.max_pages) > 0 ? Number(o.max_pages) : STATEMENT_MAX_PAGES;
   const t0 = Date.now();
   const file = await svc.storage.from(bucket).download(o.path);
   if (file.error || !file.data) return { ok: false, error: 'download failed' };
   const bytes = new Uint8Array(await file.data.arrayBuffer());
   const opened = await openPdfWithUnpdf(bytes);
   const t1 = Date.now();
   let failedPages = 0;
   const r = await readIncomeDoc(apiKey, [{ name: 'file-1.pdf', mime: 'application/pdf', bytes }], {
      note: STATEMENT_NOTE,
      maxPages,
      feature: 'statement_bench',
      ...(Number(o.timeout_ms) > 0 ? { batchTimeoutMs: Number(o.timeout_ms) } : {}),
      onPagesFailed: (n) => {
         failedPages += n;
      }
   }).catch((err) => ({ read: null, doc: null, error: err instanceof Error ? err.message : String(err) }));
   const rows = r.doc?.transactions ?? [];
   return {
      ok: true,
      pages: opened.ok ? opened.pages : null,
      max_pages: maxPages,
      open_ms: t1 - t0,
      read_ms: Date.now() - t1,
      readable: r.read?.readable ?? false,
      problem: r.read?.problem ?? (r as { error?: string }).error ?? null,
      rows: rows.length,
      pages_with_rows: new Set(rows.map((t) => t.page)).size,
      failed_pages: failedPages,
      period: [r.read?.period_start ?? null, r.read?.period_end ?? null]
   };
}
