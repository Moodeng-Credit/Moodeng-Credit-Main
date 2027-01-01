// Did another account send the same paper: the same file, the same rows, the same SSS / TIN number? A question to our own database.
//
// Until 2026-12-31 a query that failed counted as "nobody else sent it". No answer is never "clean" (notLooked.ts): it is asked again twice,
// and then the paper says it was not checked. The queries go by an index, so what fails them is a busy database or a lost connection.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const WAITS_MS = [500, 1_500];
type Answer = { data: unknown; error: { message: string } | null };

/** The rows, or null when three tries gave none. Never throws. */
export const askedThrice = async <T>(
   ask: () => PromiseLike<Answer>,
   sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Promise<T[] | null> => {
   let why = '';
   for (let i = 0; i <= WAITS_MS.length; i++) {
      if (i) await sleep(WAITS_MS[i - 1]);
      try {
         const { data, error } = await ask();
         if (!error) return (data ?? []) as T[];
         why = error.message;
      } catch (err) {
         why = err instanceof Error ? err.message : String(err);
      }
   }
   console.warn(JSON.stringify({ evt: 'other_accounts_not_checked', why: why.slice(0, 200) }));
   return null;
};

export type OthersSeen = {
   /** false = one of the questions got no answer. */
   answered: boolean;
   files: Array<{ user_id: string }>;
   rows: Array<{ user_id: string; row_keys: string[] | null }>;
   ids: Array<{ user_id: string }>;
};
/** The proofs of income of other accounts with the same file, rows or ID number as this one. */
export const seenOnOthers = async (
   svc: Pick<SupabaseClient, 'from'>,
   userId: string,
   p: { hashes: readonly string[]; keys?: readonly string[]; idHashes?: readonly string[] },
   sleep?: (ms: number) => Promise<void>
): Promise<OthersSeen> => {
   const others = (cols: string, col: string, values: readonly string[]) => svc.from('income_documents').select(cols).overlaps(col, [...values]).neq('user_id', userId);
   const [files, rows, ids] = await Promise.all([
      p.hashes.length ? askedThrice<{ user_id: string }>(() => others('user_id', 'file_hashes', p.hashes), sleep) : [],
      (p.keys?.length ?? 0) >= 5 ? askedThrice<{ user_id: string; row_keys: string[] | null }>(() => others('user_id, row_keys', 'row_keys', p.keys!).limit(20), sleep) : [],
      p.idHashes?.length ? askedThrice<{ user_id: string }>(() => others('user_id', 'id_hashes', p.idHashes!).limit(20), sleep) : []
   ]);
   return { answered: !!files && !!rows && !!ids, files: files ?? [], rows: rows ?? [], ids: ids ?? [] };
};
