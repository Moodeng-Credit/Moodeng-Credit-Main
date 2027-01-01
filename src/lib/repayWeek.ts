import { addDaysIso, type NoDueDay, paydayBefore, paydaysBetween } from '@/lib/paydayDates';

/**
 * The row of days under the repayment date (RepayWeekStrip): 7 days around the due day, with the payday it comes after
 * as the second one. 8 when they picked a day before their payday, so the payday is still in view.
 * [] = the row has nothing to say: no payday and no blocked day in it.
 */
export function repayWeek({
   dueDay,
   paydays,
   bestDays,
   noDays,
   suggestion,
   moved
}: {
   dueDay: string;
   paydays: number[];
   /** paydayDueOptions(...) */
   bestDays: string[];
   noDays: NoDueDay[];
   /** paydayDueSuggestion(...): their day is not right after a payday. */
   suggestion: string | null;
   /** A blocked day moved it. */
   moved: boolean;
}): string[] {
   const run = (from: string, count: number) => Array.from({ length: count }, (_, i) => addDaysIso(from, i));
   if (!paydays.length) return moved ? run(addDaysIso(dueDay, -5), 7) : [];

   if (suggestion) {
      const next = paydayBefore(suggestion, paydays);
      if (next >= dueDay && next <= addDaysIso(dueDay, 7)) return run(dueDay, 8);
   }
   const payday = bestDays.includes(dueDay) ? paydayBefore(dueDay, paydays) : paydaysBetween(paydays, addDaysIso(dueDay, -5), dueDay).pop();
   const days = run(payday && payday >= addDaysIso(dueDay, -5) ? addDaysIso(payday, -1) : addDaysIso(dueDay, -5), 7);
   const saysSomething = paydaysBetween(paydays, days[0], days[6]).length > 0 || noDays.some((d) => days.includes(d.day));
   return saysSomething ? days : [];
}
