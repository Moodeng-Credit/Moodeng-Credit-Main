import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Privacy consent" on /admin/user/:id: the notice version they ticked and when (public.admin_privacy_consent,
// migration 20261201100000). One row.

export type PrivacyConsentSummary = { version?: string; accepted_at?: string; where?: string; method?: string; current?: boolean } | null;

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
   });

export function privacyConsentText(s: PrivacyConsentSummary): string {
   if (!s || !s.version || !s.accepted_at) return 'not ticked';
   return `ticked v${s.version} · ${bkk(s.accepted_at)}${s.where ? ` · at ${s.where}` : ''}${s.current === false ? ' · older version' : ''}`;
}

export default function PrivacyConsentRow({ userId }: { userId: string }) {
   const [summary, setSummary] = useState<PrivacyConsentSummary | undefined>(undefined);
   const [error, setError] = useState<string | null>(null);
   useEffect(() => {
      let live = true;
      void (async () => {
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
            'admin_privacy_consent' as never,
            { p_user: userId } as never
         );
         if (!live) return;
         if (rpcError) setError(rpcError.message);
         else setSummary((data ?? null) as PrivacyConsentSummary);
      })();
      return () => {
         live = false;
      };
   }, [userId]);
   return (
      <div className="flex gap-3 border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <span className="w-36 shrink-0 text-[#a89bb8]">Privacy consent</span>
         <span className="min-w-0 flex-1 break-words font-bold text-white">
            {summary !== undefined ? privacyConsentText(summary) : error ? `⚠️ ${error}` : '…'}
         </span>
      </div>
   );
}
