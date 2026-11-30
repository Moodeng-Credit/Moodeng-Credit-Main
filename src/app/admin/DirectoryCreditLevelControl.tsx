'use client';

import { useEffect, useState } from 'react';

import { type AdminDirectoryUser, shiftAdminCreditLevel } from '@/app/admin/adminSupabase';
import { useAdminLive } from '@/app/admin/useAdminLive';
import { MAX_CREDIT_LIMIT, STARTING_CREDIT_LIMIT } from '@/config/creditTiers';
import { getEffectiveCreditLimit } from '@/lib/creditLeveling';
import { adminLadderLabel, ladderKind } from '@/lib/ladderWording';

// Legacy (joined before 2026-09-01, isLegacyJoiner) climbs the old ladder ($20 → $40 → $60); everyone else
// is on the ladder (at most +$10 a step, growth by income group).
// Move a borrower's credit limit one ladder step up or down from their Directory card — for
// mistakes, or a level-up they got by repaying early. The server (admin-call-approvals
// 'credit_level') does the step, so the ladder lives in one place, and posts a note to Discord.

type CreditUser = Pick<AdminDirectoryUser, 'id' | 'username' | 'user_role' | 'cs' | 'created_at'>;

// The limit as every rule reads it: none saved = $15, never under $10 (a $10 limit shows as $10, not $15).
// The lowest LEVEL is still $15, so "− 1 level" is off at $15 and below.
const effective = (cs: number | null | undefined) => getEffectiveCreditLimit(cs, true);

export default function DirectoryCreditLevelControl({ user }: { user: CreditUser }) {
   const [cs, setCs] = useState(user.cs);
   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
   const live = useAdminLive();

   useEffect(() => setCs(user.cs), [user.cs]);

   if (user.user_role === 'lender') return null;

   const limit = effective(cs);
   const kind = ladderKind(user.created_at);
   const kindLabel = adminLadderLabel(user.created_at);

   const shift = async (direction: 'up' | 'down') => {
      if (!window.confirm(`Move ${user.username}'s credit limit one level ${direction} from $${limit}?`)) return;
      setBusy(true);
      setMessage(null);
      try {
         const result = await shiftAdminCreditLevel(user.id, direction);
         if (result.ok) {
            if (result.cs !== undefined) setCs(result.cs);
            live?.markChanged(user.id, 'Credit limit changed');
         }
         setMessage({ ok: result.ok, text: result.summary });
      } catch (err) {
         setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not save.' });
      } finally {
         setBusy(false);
      }
   };

   const base = 'rounded-xl border border-[#3d1f6e] px-3 py-1.5 text-base font-black text-white hover:bg-[#2a1453] disabled:opacity-40';

   return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
         <span className="text-base font-black text-[#c9a7ff]">Credit limit ${limit}</span>
         <span
            className={`rounded-full px-2 py-0.5 text-sm font-black ${kind === 'legacy' ? 'bg-[#ffce1b] text-[#4a2a00]' : 'bg-[#2a1453] text-[#c9a7ff]'}`}
            title={kindLabel.title}
         >
            {kindLabel.badge}
         </span>
         <button type="button" disabled={busy || limit <= STARTING_CREDIT_LIMIT} onClick={() => shift('down')} className={base}>
            − 1 level
         </button>
         <button type="button" disabled={busy || limit >= MAX_CREDIT_LIMIT} onClick={() => shift('up')} className={base}>
            + 1 level
         </button>
         {message ? (
            <span className={`w-full text-sm font-bold ${message.ok ? 'text-emerald-300' : 'text-amber-300'}`}>{message.text}</span>
         ) : null}
      </div>
   );
}
