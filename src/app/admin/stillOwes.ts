import { shortDay } from '@/app/admin/charts/chartModel';
import { type BookLoan, buildLateBook } from '@/app/admin/collect/lateBook';
import { usd } from '@/lib/callQueue';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Before we ask somebody for papers: do they still owe us? George 2026-12-28: a borrower with an open loan was sent
// "One more step for your loan", because the box that asks for proof never looked at their loans. It warns, it does not
// stop: there can be a good reason to ask. What is open and what is late: lateBook.ts, as on every other admin page.

export interface StillOwes {
   /** All that is still open, on every loan together. */
   left: number;
   /** "Still owes $27.50, due Jan 2" */
   words: string;
}

/** Null = they owe nothing. The loan that is due first gives the day. Pure. */
export function stillOwes(loans: readonly BookLoan[], now: number): StillOwes | null {
   const { rows } = buildLateBook(loans, { now });
   if (!rows.length) return null;
   const left = Math.round(rows.reduce((sum, row) => sum + row.leftDollars, 0) * 100) / 100;
   const first = rows.filter((row) => row.daysLate != null).sort((a, b) => (b.daysLate as number) - (a.daysLate as number))[0];
   const late = first?.daysLate ?? 0;
   const many = rows.length > 1;
   const when =
      !first || !first.dueOn
         ? ''
         : late > 0
           ? `, ${late} ${late === 1 ? 'day' : 'days'} late`
           : `, ${many ? 'the first is due' : 'due'} ${late === 0 ? 'today' : shortDay(first.dueOn)}`;
   return { left, words: `Still owes ${usd(left)}${many ? ` on ${rows.length} loans` : ''}${when}` };
}

const LOANS =
   'id,borrower_user_id,total_repayment_amount,repaid_amount,due_date,due_timezone,repayment_schedule,loan_status,repayment_status,is_test,refunded_at,offplatform_settled_at';

/** Throws when their loans can not be read: "we could not look" must never look like "owes nothing". */
export async function loadStillOwes(userId: string, now: number = Date.now()): Promise<StillOwes | null> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('loans')
      .select(LOANS)
      .eq('borrower_user_id', userId)
      .eq('loan_status', 'Lent')
      .in('repayment_status', ['Unpaid', 'Partial'])
      .limit(50);
   if (error) throw new Error(error.message);
   return stillOwes((data ?? []) as unknown as BookLoan[], now);
}
