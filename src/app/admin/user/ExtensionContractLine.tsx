import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The contract they signed when they extended their due date in the app (loan_extension_contracts, migration
// 20261231100000), under that extension's line on the person page. Tap = the exact words they signed.

export type ExtensionContractRow = {
   loan_id: string;
   new_due_on: string;
   signed_name: string;
   signed_at: string;
   lang: string;
   body: string;
};

/** The contracts of one person. Empty until loaded, and when there are none. */
export const useExtensionContracts = (userId: string): ExtensionContractRow[] => {
   const [rows, setRows] = useState<ExtensionContractRow[]>([]);
   useEffect(() => {
      let live = true;
      setRows([]);
      void getSupabaseBrowserClient()
         .from('loan_extension_contracts' as never)
         .select('loan_id, new_due_on, signed_name, signed_at, lang, body')
         .eq('user_id', userId)
         .then(({ data }: { data: unknown }) => {
            if (live && Array.isArray(data)) setRows(data as ExtensionContractRow[]);
         });
      return () => {
         live = false;
      };
   }, [userId]);
   return rows;
};

export default function ExtensionContractLine({ row }: { row: ExtensionContractRow | undefined }) {
   if (!row) return null;
   const when = new Date(row.signed_at).toLocaleString('en-GB', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
   });
   return (
      <details className="max-w-[320px] text-xs font-bold text-[#f3c86b]" data-testid="extension-contract-line">
         <summary className="cursor-pointer">
            Contract signed “{row.signed_name}” · {when}
         </summary>
         <p className="my-2 whitespace-pre-line font-normal text-[#d9cfe8]" lang={row.lang}>
            {row.body}
         </p>
      </details>
   );
}
