import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { cleanPaydays } from '@/lib/paydayDates';

/**
 * Their payday, for due dates on payday + 1 (public.my_payday_due, 20261213190000_payday_plus_one).
 *   paydays: day(s) of the month (31 = last day); [] = none we can use.
 *   exact:   they told us the exact day(s), or "My pay day changes". false = the form asks the day question.
 *   due:     the server's payday + 1 due day (7..31 days out, at most 37), or null. The form computes the same day itself
 *            (src/lib/paydayDates.ts) so a fresh answer moves the date at once.
 * null = the switch is off (or the function isn't there, or the read failed): the form asks nothing, 30 days.
 * Plain state, no React Query: the request form is also rendered without a QueryClient (tests, previews).
 */
export type PaydayDue = { paydays: number[]; exact: boolean; due: string | null; days: number | null };

export const parsePaydayDue = (raw: unknown): PaydayDue | null => {
   if (!raw || typeof raw !== 'object') return null;
   const o = raw as { on?: unknown; due?: unknown; days?: unknown; paydays?: unknown; exact?: unknown };
   if (o.on !== true) return null;
   const days = Number(o.days);
   const dueOk = typeof o.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.due) && Number.isFinite(days) && days >= 6 && days <= 38;
   return {
      paydays: cleanPaydays(o.paydays),
      exact: o.exact === true,
      due: dueOk ? (o.due as string) : null,
      days: dueOk ? days : null
   };
};

const previewOverride = (): PaydayDue | null => {
   // Dev previews only (/loan-request-preview?paydays=20 or ?paydays=15,31&payday_exact=1; ?paydays= asks): no server there.
   if (!import.meta.env.DEV || typeof window === 'undefined') return null;
   const q = new URLSearchParams(window.location.search);
   if (!q.has('paydays')) return null;
   return parsePaydayDue({ on: true, paydays: (q.get('paydays') ?? '').split(',').filter(Boolean), exact: q.get('payday_exact') === '1' });
};

/** undefined while the first read is still running (the request form holds its automatic send until it settles). */
export const usePaydayDue = (enabled: boolean): PaydayDue | null | undefined => {
   const [value, setValue] = useState<PaydayDue | null | undefined>(undefined);
   useEffect(() => {
      if (!enabled) return;
      const preview = previewOverride();
      if (preview) {
         setValue(preview);
         return;
      }
      let live = true;
      void (async () => {
         try {
            const { data, error } = await getSupabaseBrowserClient().rpc('my_payday_due');
            if (live) setValue(error ? null : parsePaydayDue(data));
         } catch {
            if (live) setValue(null);
         }
      })();
      return () => {
         live = false;
      };
   }, [enabled]);
   return enabled ? value : null;
};

/** Saves their exact payday(s) ([] = "My pay day changes"). false = not saved; the form still uses the answer. */
export const saveMyPayday = async (paydays: number[]): Promise<boolean> => {
   try {
      const { error } = await getSupabaseBrowserClient().rpc('set_my_payday' as never, { p_days: cleanPaydays(paydays) } as never);
      return !error;
   } catch {
      return false;
   }
};
