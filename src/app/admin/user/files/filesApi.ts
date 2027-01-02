import { sharedDossier, sharedIncomeDocs, sharedProofRequests } from '@/app/admin/sharedLoads';
import { answersToShow } from '@/app/admin/unfinishedAnswers';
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
      .select('id, created_at, status, files_removed_at, income_files, answers, draft_answers, questions, intake_reads, left_out:grade->left_out_photos')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10);
   if (error) throw new Error(error.message);
   // Not sent yet: their photos are in the answers saved so far.
   return ((data ?? []) as unknown as Array<PrescreenFiles & { status: string }>).map((p) => ({ ...p, answers: answersToShow(p) }));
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
   // The kept list still has the old mark.
   kept.delete(userId);
   return labelData(data);
}

export type FilesLoad = { input: FilesInput; failed: string[] };

/** "Files they sent" and the evidence card show the same files on one page: the second to ask gets the first one's read. */
const KEEP_MS = 60_000;
type Kept = { read: Promise<FilesLoad>; at: number; evidenceLoad?: Promise<EvidenceLoad> };
const kept = new Map<string, Kept>();

/**
 * Everything the list needs. A read of the same person from the last minute is given again, unless `fresh` asks for a new
 * one or the page brings another evidence read than that one used. A read with a failed place is never given again.
 */
export function loadFiles(userId: string, evidenceLoad?: Promise<EvidenceLoad>, opts: { fresh?: boolean } = {}): Promise<FilesLoad> {
   const now = Date.now();
   for (const [id, k] of kept) if (now - k.at >= KEEP_MS) kept.delete(id);
   const had = kept.get(userId);
   // A read made before the page had its evidence read took the shared one (readFiles): the same evidence, so it serves the
   // page's too, and is from then on that page read's. Another evidence read than that is a newer look: read again.
   if (had && !opts.fresh && (!evidenceLoad || !had.evidenceLoad || had.evidenceLoad === evidenceLoad)) {
      had.evidenceLoad ??= evidenceLoad;
      return had.read;
   }
   const mine: Kept = { read: readFiles(userId, evidenceLoad), at: now, evidenceLoad };
   kept.set(userId, mine);
   const drop = () => {
      if (kept.get(userId) === mine) kept.delete(userId);
   };
   mine.read.then((l) => l.failed.length && drop(), drop);
   return mine.read;
}

/** The read itself, all places in parallel. `failed` names the places that could not be read. */
async function readFiles(userId: string, evidenceLoad?: Promise<EvidenceLoad>): Promise<FilesLoad> {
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

type OpenCopy = { bucket: string; path: string; open_path: string | null };
/** The copies without a password of the locked PDFs among these. null when it cannot be read: the viewer then asks again. */
async function openCopies(paths: string[]): Promise<OpenCopy[] | null> {
   if (!paths.length) return [];
   try {
      const { data, error } = await db().from('locked_pdfs').select('bucket, path, open_path').in('path', paths);
      return error ? null : ((data ?? []) as OpenCopy[]);
   } catch {
      return null;
   }
}

type Links = Record<string, string>;
/** Links last 10 minutes; the ones made for a list are given again for half of that. */
export const LINKS_AGAIN_MS = 5 * 60_000;
type LinkSet = { key: string; files: Set<string>; at: number; links: Promise<Links> };
let linkSets: LinkSet[] = [];
const fileId = (f: SentFile) => `${evidenceBucketOf(f.path, f.origin)}/${f.path}`;

/** Links for the photos and the PDFs, by the file's own path, one request per store. A PDF that was locked gets the link of
 *  its copy without a password. The same list asked for again within 5 minutes gets the same links; ones with a link missing
 *  are not kept. */
export function photoLinks(files: SentFile[]): Promise<Links> {
   const shown = files.filter((f) => f.kind === 'photo' || f.kind === 'pdf');
   const key = shown
      .map((f) => `${fileId(f)} ${f.url ?? ''}`)
      .sort()
      .join('\n');
   const now = Date.now();
   linkSets = linkSets.filter((s) => now - s.at < LINKS_AGAIN_MS);
   const had = linkSets.find((s) => s.key === key);
   if (had) return had.links;
   const made = makeLinks(shown);
   const mine: LinkSet = { key, files: new Set(shown.map(fileId)), at: now, links: made.then((m) => m.links) };
   linkSets.push(mine);
   const drop = () => {
      linkSets = linkSets.filter((s) => s !== mine);
   };
   made.then((m) => m.whole || drop(), drop);
   return mine.links;
}

async function makeLinks(files: SentFile[]): Promise<{ links: Links; whole: boolean }> {
   const out: Links = {};
   const toSign: SentFile[] = [];
   for (const f of files) {
      if (f.url) out[f.path] = f.url;
      else toSign.push(f);
   }
   const copies = await openCopies(toSign.filter((f) => f.kind === 'pdf').map((f) => f.path));
   /** Per store: the path to sign, and the file it is for. */
   const byBucket = new Map<string, Map<string, string>>();
   for (const f of toSign) {
      const bucket = evidenceBucketOf(f.path, f.origin);
      const copy = f.kind === 'pdf' ? copies?.find((c) => c.bucket === bucket && c.path === f.path)?.open_path : null;
      byBucket.set(bucket, (byBucket.get(bucket) ?? new Map<string, string>()).set(copy ?? f.path, f.path));
   }
   await Promise.all(
      [...byBucket].map(async ([bucket, signed]) => {
         const { data } = await db()
            .storage.from(bucket)
            .createSignedUrls([...signed.keys()], 600);
         for (const d of data ?? []) {
            const path = d.path ? signed.get(d.path) : undefined;
            if (path && d.signedUrl) out[path] = d.signedUrl;
         }
      })
   );
   return { links: out, whole: copies !== null && files.every((f) => out[f.path]) };
}

/** The link of this file from the ones made for its list, waiting for them when they are still on their way; undefined = no
 *  list has it. So a paper opened before its links are back does not start a second, slower chain of reads. */
export async function listLink(f: SentFile): Promise<string | undefined> {
   if (f.url) return f.url;
   // A paper can be drawn in the same moment as its list, just before the list asks for its links.
   await Promise.resolve();
   const now = Date.now();
   const set = linkSets.filter((s) => now - s.at < LINKS_AGAIN_MS && s.files.has(fileId(f))).pop();
   return set?.links.then(
      (l) => l[f.path],
      () => undefined
   );
}

/** A link made now, for opening a file: the page stays open for hours and a link lasts 10 minutes. */
export const freshLink = (f: SentFile): Promise<string> => (f.url ? Promise.resolve(f.url) : evidenceFileUrl(f.path, f.origin));
