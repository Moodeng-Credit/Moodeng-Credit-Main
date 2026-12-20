// "Move my due date": the due date the reward windows use. Mirror of supabase/functions/_shared/rewardDueDate.ts (keep
// the two the same) and of app_private.loan_reward_due_date (migration 20261220150000_move_due_date.sql).

const DAY = 86_400_000;

/** The zone's offset from UTC at `t` (ms; local wall clock minus UTC), or null for a zone Intl doesn't know. */
const offsetAt = (t: number, zone: string): number | null => {
   try {
      const parts = new Intl.DateTimeFormat('en-US', {
         timeZone: zone,
         hourCycle: 'h23',
         year: 'numeric',
         month: 'numeric',
         day: 'numeric',
         hour: 'numeric',
         minute: 'numeric',
         second: 'numeric'
      }).formatToParts(new Date(t));
      const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
      const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
      const offset = wall - (t - (((t % 1000) + 1000) % 1000));
      return Number.isFinite(offset) ? offset : null;
   } catch {
      return null;
   }
};

/**
 * The due date the reward windows use (the 2nd half, the "pay from" day, the early and affiliate rules): the due date
 * minus the days the borrower moved it themselves (`loans.due_moved_days`), as whole days on the loan's clock (its
 * due_timezone, else Manila), the exact undo of move_my_due_date. Team extensions stay in. Nothing moved (0, missing,
 * not a whole number) = `dueDate` itself, untouched. "On time" and "late" keep the real due date. Pure.
 */
export const rewardDueDate = <T extends string | Date | null | undefined>(
   dueDate: T,
   dueMovedDays: unknown,
   dueTimezone?: string | null
): T | string => {
   const days = Number(dueMovedDays);
   if (dueDate == null || !Number.isInteger(days) || days <= 0) return dueDate;
   const due = new Date(dueDate as string | Date).getTime();
   if (!Number.isFinite(due)) return dueDate;
   const zone = dueTimezone && dueTimezone.trim() ? dueTimezone : 'Asia/Manila';
   const dueOffset = offsetAt(due, zone);
   if (dueOffset === null) return new Date(due - days * DAY).toISOString();
   // The same wall-clock time `days` days earlier, converted back with the offset in force then.
   const wall = due + dueOffset - days * DAY;
   let at = wall - dueOffset;
   for (let i = 0; i < 2; i++) at = wall - (offsetAt(at, zone) ?? dueOffset);
   return new Date(at).toISOString();
};

/** The same for an app Loan: its reward due date (`dueDate` itself when nothing was moved). Pure. */
export const loanRewardDueDate = (loan: { dueDate: string; dueMovedDays?: number | null; dueTimezone?: string | null }): string =>
   rewardDueDate(loan.dueDate, loan.dueMovedDays, loan.dueTimezone);
