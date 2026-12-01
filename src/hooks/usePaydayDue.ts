import { useQuery } from '@tanstack/react-query';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Due date 2 days after payday (public.my_payday_due, migration 20261202120000_payday_due). The server picks the
 * day: their payday + 2, on day 28..40 of the loan, same 10%. null = no payday we can use (or the switch is off,
 * or the function isn't there): the form keeps its usual 30 days. A failed read is null too, never an error.
 */
export type PaydayDue = { due: string; days: number };

export const parsePaydayDue = (raw: unknown): PaydayDue | null => {
   if (!raw || typeof raw !== 'object') return null;
   const o = raw as { on?: unknown; due?: unknown; days?: unknown };
   if (o.on !== true || typeof o.due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.due)) return null;
   const days = Number(o.days);
   if (!Number.isFinite(days) || days < 26 || days > 41) return null;
   return { due: o.due, days };
};

export const usePaydayDue = (enabled: boolean): PaydayDue | null => {
   const { data } = useQuery({
      queryKey: ['my-payday-due'],
      queryFn: async () => {
         const { data: raw, error } = await getSupabaseBrowserClient().rpc('my_payday_due');
         if (error) return null;
         return parsePaydayDue(raw);
      },
      enabled,
      staleTime: 5 * 60_000,
      retry: false
   });
   if (!enabled) return null;
   // Dev previews only (/loan-request-preview?payday_due=2027-01-02&payday_days=32): there is no server there.
   if (import.meta.env.DEV && typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search);
      const due = q.get('payday_due');
      if (due) return parsePaydayDue({ on: true, due, days: Number(q.get('payday_days') ?? 32) });
   }
   return data ?? null;
};
