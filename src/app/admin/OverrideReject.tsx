'use client';

import { type ReactNode, useEffect, useState } from 'react';

import type { OverrideWas } from '@/app/admin/adminSupabase';
import { overrideAsk, overrideLabel, pressOverride } from '@/app/admin/takeBackYes';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Taking back a yes the team already gave, as a second look (2026-12-29). It says which yes: the call or the loan.

type Result = { ok: boolean; summary: string };

const LOOK = {
   sm: 'inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-[13px] font-semibold',
   md: 'inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-2 text-base font-black'
};

/** Was their call approved by the team? Null when it could not be read. */
const loadCallYes = async (userId: string): Promise<boolean | null> => {
   const { data, error } = await getSupabaseBrowserClient()
      .from('pre_screenings')
      .select('team_decision')
      .eq('user_id', userId)
      .neq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(1);
   return error ? null : (data as unknown as Array<{ team_decision: string | null }>)[0]?.team_decision === 'good';
};

/**
 * The button for the yes they have now: approved for a loan, or only for a call. `otherwise` = what to show for someone
 * with no yes yet (the plain Reject). Rejected people get nothing.
 */
export default function OverrideReject({
   userId,
   name,
   status,
   size,
   busy,
   run,
   otherwise = null,
   turn = 0
}: {
   userId: string;
   name: string;
   /** users.loan_access_status */
   status: string | null;
   size: keyof typeof LOOK;
   busy: boolean;
   run: (work: () => Promise<Result>) => Promise<void>;
   otherwise?: ReactNode;
   /** Goes up when a decision was made next to it: look at the call again. */
   turn?: number;
}) {
   const [call, setCall] = useState<{ of: string; yes: boolean | null } | null>(null);
   const decided = status === 'approved' || status === 'rejected';
   useEffect(() => {
      if (decided) return;
      let current = true;
      const set = (yes: boolean | null) => current && setCall({ of: userId, yes });
      loadCallYes(userId).then(set, () => set(null));
      return () => {
         current = false;
      };
   }, [decided, userId, turn]);

   if (status === 'rejected') return null;
   if (!decided && call?.of !== userId) return null;
   const was: OverrideWas | null = status === 'approved' ? 'loan' : call?.yes ? 'call' : null;
   if (!was) return otherwise;
   return (
      <button
         className={`${LOOK[size]} border border-red-800 text-red-300 hover:bg-red-950 disabled:opacity-50`}
         disabled={busy}
         onClick={() => {
            if (window.confirm(overrideAsk(was, name))) void run(() => pressOverride(userId, was));
         }}
         type="button"
      >
         {overrideLabel(was)}
      </button>
   );
}
