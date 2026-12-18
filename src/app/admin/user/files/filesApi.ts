import { sharedDossier, sharedIncomeDocs, sharedProofRequests } from '@/app/admin/sharedLoads';
import { evidenceFileUrl, type EvidenceLoad, sharedEvidence } from '@/app/admin/user/evidenceApi';
import type { CardPhoto, FilesInput, LabelCheck, PrescreenFiles, SentFile } from '@/app/admin/user/files/filesModel';
import type { MessengerFile } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import { evidenceBucketOf, type ScanRow } from '@/lib/evidence/teamView';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Reads for "Files they sent" (FilesSection.tsx). Admin reads only. Each place files can come in is read on its own: one
// that fails is named on the page, so a failed read never looks like "nothing sent".

const db = () => getSupabaseBrowserClient();

/** Every read of their files. Never `extracted` or `facts` (up to 2 MB a row). */
async function loadScanLabels(userId: string): Promise<ScanRow[]> {
   const { data, error } = await db()
      .from('document_scans' as never)
      .select('id, origin, slot, paths, doc_type, readable, model, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(300);
   if (error) throw new Error(error.message);
   return (data ?? []) as ScanRow[];
}

async function loadPrescreenFiles(userId: string): Promise<PrescreenFiles[]> {
   const { data, error } = await db()
      .from('pre_screenings')
      .select('id, created_at, files_removed_at, income_files, answers, questions, intake_reads, left_out:grade->left_out_photos')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10);
   if (error) throw new Error(error.message);
   return (data ?? []) as unknown as PrescreenFiles[];
}

async function loadMessengerFiles(userId: string): Promise<MessengerFile[]> {
   const { data, error }: { data: unknown; error: unknown } = await db().functions.invoke('admin-messenger', {
      body: { action: 'messenger_files', userId }
   });
   // invoke does not throw on a failed call: it hands the error back.
   if (error) throw error;
   return (data as { files?: MessengerFile[] } | null)?.files ?? [];
}

export type LabelData = { checks: LabelCheck[]; sentFor: Record<string, string>; cards: CardPhoto[] };
const labelData = (raw: unknown): LabelData => {
   const r = (raw ?? {}) as { checks?: LabelCheck[]; sent_for?: Record<string, string>; cards?: CardPhoto[] };
   return { checks: Array.isArray(r.checks) ? r.checks : [], sentFor: r.sent_for ?? {}, cards: Array.isArray(r.cards) ? r.cards : [] };
};
async function loadLabels(userId: string): Promise<LabelData> {
   const { data, error }: { data: unknown; error: { message: string } | null } = await db().rpc(
      'admin_file_labels' as never,
      { p_user_id: userId } as never
   );
   if (error) throw new Error(error.message);
   return labelData(data);
}

/** Saves (or with verdict null takes back) the team's mark on one label. A note only: the paper is not touched. */
export async function saveLabelCheck(
   userId: string,
   mark: { path: string; shown: string; verdict: 'right' | 'wrong' | null; correct?: string | null }
): Promise<LabelData> {
   const { data, error }: { data: unknown; error: { message: string } | null } = await db().rpc(
      'admin_check_file_label' as never,
      { p_user_id: userId, p_path: mark.path, p_shown: mark.shown, p_verdict: mark.verdict, p_correct: mark.correct ?? null } as never
   );
   if (error) throw new Error(error.message);
   return labelData(data);
}

export type FilesLoad = { input: FilesInput; failed: string[] };

/** Everything the list needs, in parallel. `failed` names the places that could not be read. */
export async function loadFiles(userId: string, evidenceLoad?: Promise<EvidenceLoad>): Promise<FilesLoad> {
   const failed: string[] = [];
   const or = <T>(name: string, read: Promise<T>, none: T): Promise<T> =>
      read.catch(() => {
         failed.push(name);
         return none;
      });
   const [docs, dossier, proofs, evidence, prescreens, messenger, scans, labels] = await Promise.all([
      or('proof page files', sharedIncomeDocs(userId), []),
      sharedDossier(userId).catch(() => null),
      or('proof link files', sharedProofRequests(userId), []),
      or('statements', evidenceLoad ?? sharedEvidence(userId), null),
      or('sign-up files', loadPrescreenFiles(userId), []),
      or('Messenger files', loadMessengerFiles(userId), []),
      or('what the AI read', loadScanLabels(userId), []),
      or('label checks', loadLabels(userId), { checks: [], sentFor: {}, cards: [] } as LabelData)
   ]);
   return {
      failed,
      input: {
         docs,
         dossierDocs: dossier?.income_docs ?? [],
         proofs,
         statements: evidence?.statements ?? [],
         prescreens,
         messenger,
         scans,
         checks: labels.checks,
         sentFor: labels.sentFor,
         cards: labels.cards
      }
   };
}

/** Small-picture links for the photos, one request per store. Links last 10 minutes. */
export async function photoLinks(files: SentFile[]): Promise<Record<string, string>> {
   const out: Record<string, string> = {};
   const byBucket = new Map<string, string[]>();
   for (const f of files) {
      if (f.kind !== 'photo') continue;
      if (f.url) out[f.path] = f.url;
      else {
         const bucket = evidenceBucketOf(f.path, f.origin);
         byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), f.path]);
      }
   }
   await Promise.all(
      [...byBucket].map(async ([bucket, paths]) => {
         const { data } = await db().storage.from(bucket).createSignedUrls(paths, 600);
         for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
      })
   );
   return out;
}

/** A link made now, for opening a file: the page stays open for hours and a link lasts 10 minutes. */
export const freshLink = (f: SentFile): Promise<string> => (f.url ? Promise.resolve(f.url) : evidenceFileUrl(f.path, f.origin));
