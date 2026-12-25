import type { AlertLoan, AlertPerson } from '@/app/admin/fraudAlertModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Some fraud alerts only store a loan id. This looks up who borrowed and who lent, so the queue can
// name them and link to their pages. Read only.

const CHUNK = 100; // ids go in the web address, so keep each request short

type LoanRow = { id: string; borrower_user_id: string | null; lender_user_id: string | null };
type UserRow = { id: string; username: string | null };

const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));

export async function loadAlertLoans(loanIds: string[]): Promise<Map<string, AlertLoan>> {
   const supabase = getSupabaseBrowserClient();
   const loanParts = await Promise.all(
      chunks(loanIds).map((ids) => supabase.from('loans').select('id,borrower_user_id,lender_user_id').in('id', ids))
   );
   const loans = loanParts.flatMap(({ data, error }) => {
      if (error) throw error;
      return (data ?? []) as LoanRow[];
   });
   const userIds = [...new Set(loans.flatMap((l) => [l.borrower_user_id, l.lender_user_id]).filter((id): id is string => !!id))];
   const userParts = await Promise.all(chunks(userIds).map((ids) => supabase.from('users').select('id,username').in('id', ids)));
   const names = new Map(
      userParts.flatMap(({ data, error }) => {
         if (error) throw error;
         return ((data ?? []) as UserRow[]).map((u) => [u.id, u.username] as const);
      })
   );
   const person = (id: string | null): AlertPerson | null => (id ? { userId: id, name: names.get(id) || id.slice(0, 8) } : null);
   return new Map(loans.map((l) => [l.id, { borrower: person(l.borrower_user_id), lender: person(l.lender_user_id) }]));
}
