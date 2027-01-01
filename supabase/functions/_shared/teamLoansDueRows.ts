// Reads the loans for the team "Loans due" list (_shared/teamLoansDue.ts builds the text). Used by the
// daily 09:00 list (loan-weekly-digest, event 'team_due') and by the one line after a repayment
// (loan-repayment-received-notification), so both always count the same rows.

import { feeDiscountTeamNote, feeDiscountView } from './feeDiscountAmount.ts';
import { withFeeDiscounts } from './feeDiscountRows.ts';
import { getLoanOutstandingAmount } from './loanNotifications.ts';
import { nextMilestone, parseRepaymentSchedule } from './repaymentSchedule.ts';
import { sendTelegramMessage } from './telegram.ts';
import { bangkokDay, buildRepaidLine, type DueSaid, type TeamDueLoan, UPCOMING_DAYS } from './teamLoansDue.ts';

type SupabaseClient = any;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Loans the team marked "not counted" on Admin → Users (separate, written down, scam): never on the list, so its
 * "Still overdue" line says the same number as the admin. If the marks can't be read, nobody is left out: the list
 * is then too long, never missing someone.
 */
export const loadNotCountedLoanIds = async (supabase: SupabaseClient): Promise<Set<string>> => {
   const { data, error } = await supabase.from('loan_not_counted').select('loan_id');
   if (error) {
      console.error('loans-due list: could not read loan_not_counted', error.message);
      return new Set();
   }
   return new Set((data ?? []).map((row: { loan_id: string }) => row.loan_id));
};

/** Promises, more days and calls of these loans. Unreadable = the list goes out without them. */
const loadDueSaid = async (supabase: SupabaseClient, ids: string[]): Promise<Map<string, DueSaid>> => {
   if (!ids.length) return new Map();
   const { data, error } = await supabase.rpc('loans_due_said', { p_loans: ids });
   if (error) console.error('loans-due list: promises not read', error.message);
   return new Map(((data ?? []) as Array<DueSaid & { loan_id: string }>).map((row) => [row.loan_id, row]));
};

/** `said` = also what they promised or got (the morning list, while loans_due_promises is on). Unpaid loans due before the end of the 7-day window (overdue ones included), one row per loan. */
export const loadTeamDueRows = async (supabase: SupabaseClient, now: Date, o: { said?: boolean } = {}): Promise<TeamDueLoan[]> => {
   const today = bangkokDay(now);
   // Partly paid loans count too (repayment_status 'Partial'); the date filter happens below, since a
   // two-payment loan's due_date is its LAST part while its next part can be due much sooner.
   const { data: loanRows, error } = await supabase
      .from('loans')
      .select('*' /* the fee discount is merged on below (loan_fee_discounts) */)
      .eq('loan_status', 'Lent')
      .in('repayment_status', ['Unpaid', 'Partial'])
      .is('repaid_at', null)
      .not('is_test', 'is', true)
      .is('refunded_at', null)
      .is('offplatform_settled_at', null)
      .not('due_date', 'is', null);
   if (error) throw new Error(error.message);
   const notCounted = await loadNotCountedLoanIds(supabase);
   const loans = await withFeeDiscounts(
      supabase,
      (loanRows ?? []).filter((loan: { id: string }) => !notCounted.has(loan.id))
   );
   const horizon = today.start.getTime() + UPCOMING_DAYS * DAY_MS;
   const due = (loans ?? [])
      .map((raw: any) => {
         const loan = feeDiscountView(raw); // fee discount: what the borrower will pay
         const schedule = parseRepaymentSchedule(loan.repayment_schedule);
         const next = schedule ? nextMilestone(schedule, Number(loan.repaid_amount ?? 0)) : null;
         return { loan, next, dueDate: next ? `${next.due}T00:00:00.000Z` : (loan.due_date as string) };
      })
      .filter(({ loan, dueDate }: { loan: any; dueDate: string }) => Date.parse(dueDate) < horizon && getLoanOutstandingAmount(loan) > 0);
   const ids = [...new Set(due.map(({ loan }: { loan: { borrower_user_id: string | null } }) => loan.borrower_user_id).filter(Boolean))];
   const { data: users } = ids.length
      ? await supabase.from('users').select('id, display_name, username, facebook_name, messenger_psid').in('id', ids)
      : { data: [] };
   const byId = new Map((users ?? []).map((user: { id: string }) => [user.id, user]));
   const said = o.said ? await loadDueSaid(supabase, due.map(({ loan }: { loan: { id: string } }) => loan.id)) : null;
   return due.map(({ loan, next, dueDate }: any) => {
      const user: any = byId.get(loan.borrower_user_id) ?? {};
      const loanLeft = getLoanOutstandingAmount(loan);
      return {
         dueDate,
         owedUsd: next ? next.amountLeft : loanLeft,
         note: feeDiscountTeamNote(loan),
         // 🇮🇩 = Indonesia track.
         name: `${loan.market === 'ID' ? '🇮🇩 ' : ''}${String(user.display_name ?? '').trim() || user.username || 'Someone'}`,
         userId: loan.borrower_user_id ?? null,
         facebookName: user.facebook_name ?? null,
         messengerContactId: user.messenger_psid ?? null,
         onHold: Boolean(loan.on_hold_since),
         part: next ? `part ${next.index + 1} of ${next.count}` : null,
         loanLeftUsd: next ? loanLeft : null,
         ...(said?.has(loan.id) ? { said: said.get(loan.id) } : {})
      };
   });
};

/** True when the loan (or any part of a two-payment loan) was due before the end of the 7-day window. */
export const wasOnDueList = (loan: { due_date?: string | null; repayment_schedule?: unknown }, now: Date) => {
   const horizon = bangkokDay(now).start.getTime() + UPCOMING_DAYS * DAY_MS;
   const schedule = parseRepaymentSchedule(loan.repayment_schedule);
   const dates = [loan.due_date ?? null, ...(schedule ?? []).map((part: { due: string }) => `${part.due}T00:00:00.000Z`)].filter(Boolean) as string[];
   return dates.some((date) => Date.parse(date) < horizon);
};

/**
 * After a loan is fully repaid: one line to the loans-due chat, "✅ Name repaid $X · 30 loans left, $522". Never the
 * whole list again (it went out 33 times in a month); the list comes every morning. Only for loans that were on the list (due within 7 days or overdue).
 * Switch `loans_due_after_repay` ('false' turns it off). Never throws.
 */
export const postTeamDueAfterRepay = async (
   supabase: SupabaseClient,
   loan: { id: string; borrower_user_id?: string | null; is_test?: boolean | null; due_date?: string | null; repayment_schedule?: unknown; repaid_amount?: unknown; total_repayment_amount?: unknown },
   borrower: { id?: string | null; username?: string | null; display_name?: string | null },
   now = new Date()
): Promise<string> => {
   try {
      if (loan.is_test) return 'test loan';
      if (!wasOnDueList(loan, now)) return 'not on the list';
      const { data: settings } = await supabase.from('telegram_bot_settings').select('key, value').in('key', ['loans_due_chat_id', 'loans_due_after_repay']);
      const setting = (key: string) => (settings ?? []).find((row: { key: string }) => row.key === key)?.value as string | undefined;
      if (setting('loans_due_after_repay') === 'false') return 'switch off';
      const chatId = setting('loans_due_chat_id');
      if (!chatId) return 'no chat';
      const name = String(borrower.display_name ?? '').trim() || borrower.username || 'Someone';
      const paidUsd = Number(loan.repaid_amount ?? loan.total_repayment_amount ?? 0);
      const userId = borrower.id ?? loan.borrower_user_id ?? null;
      const { text, entities } = buildRepaidLine({ name, userId, paidUsd }, await loadTeamDueRows(supabase, now), now);
      await sendTelegramMessage(chatId, text, { entities, ownFacebookNames: true });
      return 'sent';
   } catch (err) {
      console.error('loans-due refresh after repay failed', err instanceof Error ? err.message : err);
      return 'failed';
   }
};
