import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { dropInterestTable, type Extracted, type Flag, type Metrics, otherAccountFlags, riskOf, runChecks, scoreOf } from './incomeDocChecks.ts';
import { GCASH_LIST_GAPS } from './balanceOrder.ts';
import { payslipAddsUp, reconcilePayslip } from './payslipMath.ts';

// Saved income documents, their sums checked again with today's rules (2026-12-15).
//
// A document is graded once and keeps its flags. When the reader gets better, older documents keep the mistakes:
// borrowers were called "red-flagged for math errors" by the AI borrower read when their
// papers were fine: read before a fix (a real repeat row dropped, the bank's daily
// interest table read as transactions, tax printed outside the deductions).
//
// So the AI borrower read (borrowerAiReview.ts) gets each document's sums as they stand under today's rules.
// READ ONLY: nothing is saved. The stored flags, score and risk (which limits and the proof gate read) stay as they
// were graded. Only the arithmetic flags are looked at again; names, gambling, reused files and so on never change.

const MATH = new Set(['balance_math', 'running_balance', 'payslip_math', 'read_unreliable', 'read_slips', 'rows_incomplete', GCASH_LIST_GAPS]);
/** mergeExtracted kept a row that is printed twice on one page only once until this went live (PR #2188). */
export const REPEAT_ROWS_FIXED_AT = Date.parse('2026-12-13T13:00:00Z');

export type SavedDoc = {
   created_at: string;
   analyzed_at: string | null;
   doc_type: string | null;
   files: Array<{ mime?: string | null }> | null;
   extracted: Extracted | null;
   metrics: Metrics | null;
   flags: Flag[] | null;
   risk: string | null;
   score: number | null;
};

export type FreshMath = { flags: Flag[]; risk: string; score: number | null };

const isPhoto = (files: SavedDoc['files']) => !!files?.length && files.every((f) => (f.mime ?? '').startsWith('image/'));

/** The gap between the rows and the closing balance is exactly one listed row: the repeat the old reader dropped. Pure. */
export const oneRepeatDropped = (doc: Extracted): boolean => {
   if (doc.opening_balance == null || doc.closing_balance == null) return false;
   const gap = doc.closing_balance - doc.opening_balance - doc.transactions.reduce((s, t) => s + t.amount, 0);
   return Math.abs(gap) > 1 && doc.transactions.some((t) => Math.abs(t.amount - gap) < 0.02);
};

/**
 * The same payslip (same pay period, gross and deductions) read again in another send, and adding up there: the first read's
 * net pay was a misread digit, so its sum says nothing about the paper. Pure.
 */
const readRightElsewhere = (row: SavedDoc, all: SavedDoc[]): boolean => {
   const p = row.extracted?.payslip;
   const { period_start: from, period_end: to } = row.extracted ?? {};
   // Fixed pay has the same gross and deductions every time: only the same period is the same payslip (a file with several may start earlier).
   if (p?.gross_pay == null || p.total_deductions == null || !from || !to) return false;
   return all.some((o) => {
      const q = o === row ? null : o.extracted?.payslip;
      return !!q && o.extracted?.period_end === to && (o.extracted?.period_start ?? '') >= from && q.gross_pay === p.gross_pay && q.total_deductions === p.total_deductions && payslipAddsUp(reconcilePayslip(q)) === true;
   });
};

/**
 * The document's flags, risk and score with its sums checked by today's rules; null when nothing changes. all = the
 * person's other documents, to spot the same payslip read right another time. Pure.
 */
export const freshMath = (row: SavedDoc, all: SavedDoc[] = []): FreshMath | null => {
   const saved = Array.isArray(row.flags) ? row.flags : [];
   const doc = row.extracted;
   if (!doc || !row.metrics || !Array.isArray(doc.transactions) || !saved.some((f) => MATH.has(f.code))) return null;

   const payslip = doc.payslip ? reconcilePayslip(doc.payslip) : null;
   const now: Extracted = { ...dropInterestTable(doc), payslip };
   let math = runChecks(now, row.metrics, {
      pdfs: [],
      duplicateOf: [],
      kycName: null,
      statedMonthlyIncome: null,
      loan: null,
      // Two accounts in one send: the main one says itself whether it was read from photos.
      photoRead: doc.from_photos ?? isPhoto(row.files)
   }).filter((f) => MATH.has(f.code));
   // The other accounts' own balances (docAccounts.ts), or an edited second account would lose its flag here.
   math = [...math, ...otherAccountFlags(now, null).filter((f) => MATH.has(f.code))];
   // Our reader lost rows of this PDF, or it is GCash's own list with movements left out: only the text of the file says so (balanceOrder.ts), and there is none here. What was saved about its balances stays.
   if (!(doc.from_photos ?? isPhoto(row.files)) && saved.some((f) => f.code === 'rows_incomplete' || f.code === GCASH_LIST_GAPS)) {
      const balance = (f: Flag) => f.code !== 'payslip_math' && MATH.has(f.code);
      math = [...math.filter((f) => !balance(f)), ...saved.filter(balance)];
   }
   const readAt = Date.parse(row.analyzed_at ?? row.created_at);
   if (readAt < REPEAT_ROWS_FIXED_AT && oneRepeatDropped(now)) math = math.filter((f) => f.code !== 'balance_math');
   // A payslip flag goes only when the numbers are all there and add up, never because one is missing.
   const slip = saved.find((f) => f.code === 'payslip_math');
   if (slip && payslipAddsUp(payslip) !== true && !math.some((f) => f.code === 'payslip_math')) math.push(slip);

   if (math.some((f) => f.code === 'payslip_math') && readRightElsewhere(row, all)) math = math.filter((f) => f.code !== 'payslip_math');

   const codes = (flags: Flag[]) => flags.filter((f) => MATH.has(f.code)).map((f) => `${f.code}:${f.severity}`).sort().join();
   if (codes(saved) === codes(math)) return null;
   const flags = [...math, ...saved.filter((f) => !MATH.has(f.code))];
   return { flags, risk: riskOf(flags), score: math.some((f) => f.code === 'read_unreliable') ? null : scoreOf(now, row.metrics, flags) };
};

/** One document as app_private.borrower_review_input lists it (newest first, at most 6). */
type InputDoc = Record<string, unknown> & { at?: string; type?: string };

/**
 * The borrower read's income_documents with today's sums, and whether each was a photo or a PDF. The AI's old note
 * goes when the sums changed: it repeats the old mistake in words. A list that doesn't line up is returned as it was. Pure.
 */
export const withFreshMath = (docs: InputDoc[], rows: SavedDoc[]): InputDoc[] => {
   const same = docs.length === rows.length && docs.every((d, i) => d.at === rows[i].created_at.slice(0, 10) && (d.type ?? null) === rows[i].doc_type);
   if (!same) return docs;
   return docs.map((d, i) => {
      const sent = { ...d, sent_as: isPhoto(rows[i].files) ? 'photo' : 'pdf' };
      const fresh = freshMath(rows[i], rows);
      if (!fresh) return sent;
      const { note: _old, score: _score, flags: _flags, ...rest } = sent as InputDoc;
      return { ...rest, risk: fresh.risk, ...(fresh.score == null ? {} : { score: fresh.score }), ...(fresh.flags.length ? { flags: fresh.flags.map((f) => f.code) } : {}) };
   });
};

/** The borrower read's input with withFreshMath applied. Any failure = the input as it was (never throws). */
export const freshReviewInput = async (svc: SupabaseClient, userId: string, input: unknown): Promise<unknown> => {
   const docs = (input as { income_documents?: unknown } | null)?.income_documents;
   if (!Array.isArray(docs) || !docs.length) return input;
   try {
      const { data, error } = await svc
         .from('income_documents')
         .select('created_at, analyzed_at, doc_type, files, extracted, metrics, flags, risk, score')
         .eq('user_id', userId)
         .eq('status', 'done')
         .order('created_at', { ascending: false })
         .limit(6);
      if (error || !data) return input;
      return { ...(input as Record<string, unknown>), income_documents: withFreshMath(docs as InputDoc[], data as SavedDoc[]) };
   } catch (err) {
      console.warn('saved documents not checked again', err instanceof Error ? err.message : err);
      return input;
   }
};
