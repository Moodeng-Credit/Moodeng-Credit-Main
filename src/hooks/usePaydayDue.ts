import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { cleanPaydays, NO_DUE_MAX_MOVE_DAYS, type NoDueDay } from '@/lib/paydayDates';

/**
 * Their payday, for due dates on payday + 2 (public.my_payday_due, 20261213190000_payday_plus_one).
 *   paydays: day(s) of the month (31 = last day); [] = none we can use.
 *   exact:   they told us the exact day(s), or "My pay day changes". false = the form asks the day question.
 *   due:     the server's payday + 2 due day (7..31 days out, at most 37, a few more when it moved off a holiday), or
 *            null. The form computes the same day itself (src/lib/paydayDates.ts) so a fresh answer moves the date at once.
 *   noDays:  big holidays and their birthday in the next 60 days: never a due day (20261231233000_no_due_on_holidays).
 * null = the switch is off (or the function isn't there, or the read failed): the form asks nothing, 30 days.
 * Plain state, no React Query: the request form is also rendered without a QueryClient (tests, previews).
 */
export type PaydayDue = { paydays: number[]; exact: boolean; due: string | null; days: number | null; noDays: NoDueDay[] };

const isDay = (raw: unknown): raw is string => typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw);

const parseNoDays = (raw: unknown): NoDueDay[] =>
   (Array.isArray(raw) ? raw : []).flatMap((item: { day?: unknown; why?: unknown; name?: unknown } | null) =>
      isDay(item?.day)
         ? [
              {
                 day: item.day,
                 why: item.why === 'birthday' ? ('birthday' as const) : ('holiday' as const),
                 ...(typeof item.name === 'string' && item.name ? { name: item.name } : {})
              }
           ]
         : []
   );

export const parsePaydayDue = (raw: unknown): PaydayDue | null => {
   if (!raw || typeof raw !== 'object') return null;
   const o = raw as { on?: unknown; due?: unknown; days?: unknown; paydays?: unknown; exact?: unknown; no_days?: unknown };
   if (o.on !== true) return null;
   const days = Number(o.days);
   const dueOk = isDay(o.due) && Number.isFinite(days) && days >= 6 && days <= 38 + NO_DUE_MAX_MOVE_DAYS;
   return {
      paydays: cleanPaydays(o.paydays),
      exact: o.exact === true,
      due: dueOk ? (o.due as string) : null,
      days: dueOk ? days : null,
      noDays: parseNoDays(o.no_days)
   };
};

const previewOverride = (): PaydayDue | null => {
   // Dev previews only (/loan-request-preview?paydays=20 or ?paydays=15,31&payday_exact=1; ?paydays= asks): no server there.
   // &no_days=2027-01-01:holiday:New Year's Day,2027-01-14:birthday for the days that can't be picked.
   if (!import.meta.env.DEV || typeof window === 'undefined') return null;
   const q = new URLSearchParams(window.location.search);
   if (!q.has('paydays')) return null;
   const noDays = (q.get('no_days') ?? '').split(',').map((part) => {
      const [day, why, name] = part.split(':');
      return { day, why, name };
   });
   return parsePaydayDue({
      on: true,
      paydays: (q.get('paydays') ?? '').split(',').filter(Boolean),
      exact: q.get('payday_exact') === '1',
      no_days: noDays
   });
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
