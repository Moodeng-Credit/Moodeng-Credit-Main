import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** On the borrower's own parked request: the info we asked for is still missing, or we are checking it. */
export default function ParkedForInfo() {
   // undefined = checking, or we couldn't tell; null = nothing open, so they sent it and the team is looking at it.
   const [token, setToken] = useState<string | null | undefined>(undefined);
   useEffect(() => {
      let live = true;
      void getSupabaseBrowserClient()
         .rpc('my_open_proof_token' as never)
         .then(({ data, error }: { data: unknown; error: unknown }) => {
            if (live && !error) setToken((data as string | null) ?? null);
         });
      return () => {
         live = false;
      };
   }, []);
   if (token === undefined) return <p className="text-md-b2 font-semibold text-[#8a5300]">Your request is paused</p>;
   if (token === null) {
      return (
         <>
            <p className="text-md-b2 font-semibold text-[#8a5300]">Our team is checking your info</p>
            <p className="text-md-b3 text-[#8a5300]">We&apos;ll message you soon.</p>
         </>
      );
   }
   return (
      <>
         <p className="text-md-b2 font-semibold text-[#8a5300]">Send your info first</p>
         <p className="text-md-b3 text-[#8a5300]">Moo-lenders can&apos;t see this request until you do.</p>
         <a
            href={`/proof/${token}`}
            className="w-full rounded-md-lg bg-md-primary-1200 py-md-3 text-center text-md-b1 font-semibold text-md-neutral-100 transition-all duration-150 hover:brightness-110 active:scale-[0.98]"
         >
            Send my info
         </a>
      </>
   );
}
