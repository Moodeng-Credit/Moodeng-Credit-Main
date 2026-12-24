import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Papers agreement" on /admin/user/:id: the name they typed under it at sign-up and when
// (public.papers_agreements, migration 20261224230000). One row; tap to read the words they signed.

type Signed = { signed_name: string; signed_at: string; lang: string; body: string };

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
   });

export default function PapersAgreementRow({ userId }: { userId: string }) {
   const [signed, setSigned] = useState<Signed | null | undefined>(undefined);
   const [error, setError] = useState<string | null>(null);
   useEffect(() => {
      let live = true;
      void (async () => {
         const { data, error: readError } = await getSupabaseBrowserClient()
            .from('papers_agreements' as never)
            .select('signed_name, signed_at, lang, body')
            .eq('user_id', userId)
            .maybeSingle();
         if (!live) return;
         if (readError) setError(readError.message);
         else setSigned((data ?? null) as Signed | null);
      })();
      return () => {
         live = false;
      };
   }, [userId]);
   return (
      <div className="flex gap-3 border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <span className="w-36 shrink-0 text-[#a89bb8]">Papers agreement</span>
         <div className="min-w-0 flex-1 break-words font-bold text-white">
            {signed ? (
               <details>
                  <summary className="cursor-pointer">
                     signed “{signed.signed_name}” · {bkk(signed.signed_at)}
                  </summary>
                  <p className="mt-2 whitespace-pre-line font-normal text-[#d9cfe8]" lang={signed.lang}>
                     {signed.body}
                  </p>
               </details>
            ) : signed === null ? (
               'not signed'
            ) : (
               (error ?? '…')
            )}
         </div>
      </div>
   );
}
