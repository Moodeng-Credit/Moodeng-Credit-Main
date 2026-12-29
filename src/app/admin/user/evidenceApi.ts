import { incomeDocumentUrl, proofFileUrl } from '@/app/admin/adminSupabase';
import { intakeFileUrl } from '@/app/admin/incomeCheck/incomeCheckApi';
import { type TeamPaperNote, teamPaperNotes } from '@/app/admin/scorecard/paperNotes';
import { sharedProofRequests, shareInFlight } from '@/app/admin/sharedLoads';
import type { EvidencePrescreen, EvidenceRaw, EvidenceStatement } from '@/app/admin/user/evidenceInput';
import type { ClaimsEvidenceRow } from '@/lib/evidence/claims';
import { evidenceBucketOf, type ScanRow } from '@/lib/evidence/teamView';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Reads for the Evidence section (EvidenceSection.tsx) and the call sheet's open items (CallOpenItems.tsx). Admin
// reads only, under the tables' existing admin-read RLS. One query per table.

const db = () => getSupabaseBrowserClient();
// A table or function that is not there yet (migration not applied) reads as empty, not as an error.
const missing = (e: { message?: string; code?: string } | null) =>
   Boolean(e && (/does not exist|PGRST202|PGRST205|schema cache/i.test(e.message ?? '') || e.code === '42P01'));

/** public.borrower_evidence rows for one borrower (claim, key, value, source). */
export async function loadEvidenceRows(userId: string): Promise<ClaimsEvidenceRow[]> {
   const { data, error } = await db()
      .from('borrower_evidence' as never)
      .select('claim, key, value, source')
      .eq('user_id', userId)
      .order('key', { ascending: true })
      .limit(200);
   if (error && !missing(error)) throw new Error(error.message);
   return ((data ?? []) as ClaimsEvidenceRow[]).filter((r) => r && typeof r.key === 'string');
}

/** loadEvidenceRows, sharing a read already running for the same person (sharedLoads.ts). */
export const sharedEvidenceRows = (userId: string): Promise<ClaimsEvidenceRow[]> =>
   shareInFlight(`evidence_rows:${userId}`, () => loadEvidenceRows(userId));

/** public.document_scans for one borrower, newest first. Never `extracted` (the full copy, up to ~2 MB a row). */
export async function loadScans(userId: string): Promise<ScanRow[]> {
   const { data, error } = await db()
      .from('document_scans' as never)
      .select('id, origin, slot, paths, doc_type, readable, facts, model, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20);
   if (error && !missing(error)) throw new Error(error.message);
   return (data ?? []) as ScanRow[];
}

async function loadPrescreen(userId: string): Promise<EvidencePrescreen> {
   const { data, error } = await db()
      .from('pre_screenings')
      .select('intake, draft_intake, intake_reads')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1);
   if (error && !missing(error)) throw new Error(error.message);
   return ((data ?? []) as unknown as NonNullable<EvidencePrescreen>[])[0] ?? null;
}

async function loadStatements(userId: string): Promise<EvidenceStatement[]> {
   const { data, error } = await db().rpc('admin_user_statements' as never, { p_user: userId } as never);
   // A read that failed must never look like "no statements".
   if (error && !missing(error)) throw new Error(error.message);
   return ((data ?? []) as Array<EvidenceStatement & { bet_names?: string[] | null }>).map((s) => ({
      id: s.id,
      income_in_php: s.income_in_php ?? null,
      submitted_at: s.submitted_at ?? null,
      created_at: s.created_at ?? null,
      files: Array.isArray(s.files) ? s.files.filter((f) => typeof f?.path === 'string') : [],
      unlock: s.unlock ?? null,
      problems: Array.isArray(s.problems) ? s.problems : [],
      source_app: s.source_app ?? null,
      status: s.status,
      days_covered: s.days_covered ?? null,
      bet_total_php: s.bet_total_php ?? null,
      bet_names: Array.isArray(s.bet_names) ? s.bet_names : [],
      holder_match: s.holder_match ?? null
   }));
}

/** Betting on photos from Messenger that were not proof of income, newest first (_shared/receiptBets.ts). */
async function loadReceiptBets(userId: string): Promise<Array<{ bet_find: unknown }>> {
   const { data, error } = await db()
      .from('receipt_bets' as never)
      .select('bet_find')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(5);
   if (error && !missing(error)) throw new Error(error.message);
   return (data ?? []) as unknown as Array<{ bet_find: unknown }>;
}

/**
 * Whose betting it looks like: the facts and what they told us (_shared/betWhoseRun.ts). null = not looked at. Extra words
 * for the team: when it can't be read, the evidence and the scorecard go on without it.
 */
async function loadBetWhose(userId: string): Promise<unknown> {
   try {
      const { data } = await db()
         .from('bet_whose' as never)
         .select('facts, whose, read_at')
         .eq('user_id', userId)
         .limit(1);
      return ((data ?? []) as unknown[])[0] ?? null;
   } catch {
      return null;
   }
}

/** What they wrote next to their papers on the loan form (admin_paper_notes), newest first. */
export async function loadPaperNotes(userId: string): Promise<TeamPaperNote[]> {
   const { data, error } = await db().rpc('admin_paper_notes' as never, { p_user_id: userId } as never);
   if (error) throw new Error((error as { message: string }).message);
   return teamPaperNotes(data);
}

/** loadedAt: when the rows were read (a server read still pending 10 minutes later is shown as failed). */
export type EvidenceLoad = EvidenceRaw & { scans: ScanRow[]; loadedAt?: number };

/** Everything the section needs, in parallel. */
export async function loadEvidence(userId: string): Promise<EvidenceLoad> {
   const [rows, scans, prescreen, statements, proofRequests, receiptBets, betWhose] = await Promise.all([
      sharedEvidenceRows(userId),
      loadScans(userId),
      loadPrescreen(userId),
      loadStatements(userId),
      sharedProofRequests(userId),
      loadReceiptBets(userId),
      loadBetWhose(userId)
   ]);
   return {
      rows,
      scans,
      loadedAt: Date.now(),
      prescreen,
      statements,
      proofRequests: proofRequests.map((p) => ({
         status: p.status,
         items: p.items,
         ai_read: p.ai_read ?? null,
         bet_find: p.bet_find ?? null,
         files: p.files,
         review: p.review,
         reviewed_by: p.reviewed_by,
         reviewed_at: p.reviewed_at
      })),
      receiptBets,
      betWhose
   };
}

/** loadEvidence, sharing a read already running for the same person (sharedLoads.ts). */
export const sharedEvidence = (userId: string): Promise<EvidenceLoad> => shareInFlight(`evidence:${userId}`, () => loadEvidence(userId));

/** A 10-minute link to one stored file, from the bucket it lives in (teamView.ts evidenceBucketOf). */
export async function evidenceFileUrl(path: string, origin?: string | null): Promise<string> {
   const bucket = evidenceBucketOf(path, origin);
   if (bucket === 'proof-requests') return proofFileUrl(path);
   if (bucket === 'pre-screenings') return intakeFileUrl(path);
   return incomeDocumentUrl(path);
}
