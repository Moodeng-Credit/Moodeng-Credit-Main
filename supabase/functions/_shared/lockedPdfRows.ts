// The rows of public.locked_pdfs (lockedPdfs.ts), without the PDF libraries: the Messenger webhook only needs to know
// whether a file waits for a password.
// deno-lint-ignore no-explicit-any
type Svc = any;

const DAY = 86_400_000;
/** A locked file keeps waiting for its password this long. */
export const WAIT_MS = 14 * DAY;
/** Chat messages tried on one file. */
export const MAX_CHAT_TRIES = 10;

export type PdfBucket = 'income-docs' | 'pre-screenings' | 'proof-requests';
export type PdfSource = 'statement' | 'income_doc' | 'pre_screening' | 'proof_request';
export type LockedRow = {
   bucket: PdfBucket;
   path: string;
   user_id: string;
   source: PdfSource;
   source_id: string | null;
   asked_at: string | null;
   tries: number;
};

/** Their files still waiting for a password, newest first. Null = the lookup failed. */
export async function waitingPdfs(svc: Svc, userIds: string[], now = Date.now()): Promise<LockedRow[] | null> {
   if (!userIds.length) return [];
   const { data, error } = await svc
      .from('locked_pdfs')
      .select('bucket, path, user_id, source, source_id, asked_at, tries')
      .in('user_id', userIds)
      .is('opened_at', null)
      .gte('found_at', new Date(now - WAIT_MS).toISOString())
      .lt('tries', MAX_CHAT_TRIES)
      .order('found_at', { ascending: false })
      .limit(10);
   return error ? null : ((data ?? []) as LockedRow[]);
}
