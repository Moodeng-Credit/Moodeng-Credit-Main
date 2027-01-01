import { useEffect, useState } from 'react';

import { logAdminAction } from '@/app/admin/adminSupabase';
import { type InApp, inAppFrom, inAppLine } from '@/app/admin/extensionInAppModel';
import type { PaidExtensionKind } from '@/app/admin/paidExtension';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Let them extend it in the app" (migration 20261231100000_extension_contract.sql), under "Paid week" / "Paid month".
// A loan that is not late: they have the button already, nothing to do here. A late one: closed, unless the team opens
// it for this one loan. They then read the contract and sign it themselves; nobody is told.

export default function ExtensionInApp({
   loanId,
   borrowerId,
   kind
}: {
   loanId: string;
   borrowerId: string | null;
   kind: PaidExtensionKind;
}) {
   const [state, setState] = useState<InApp | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);

   useEffect(() => {
      let live = true;
      setState(null);
      setError(null);
      void getSupabaseBrowserClient()
         .rpc('admin_extension_in_app' as never, { p_loan: loanId } as never)
         .then(({ data, error: readError }: { data: unknown; error: { message: string } | null }) => {
            if (!live) return;
            if (readError) setError(readError.message);
            else setState(inAppFrom(data));
         });
      return () => {
         live = false;
      };
   }, [loanId]);

   const run = async (open: boolean) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      const { data, error: runError } = open
         ? await getSupabaseBrowserClient().rpc('admin_open_extension' as never, { p_loan: loanId, p_kind: kind } as never)
         : await getSupabaseBrowserClient().rpc('admin_close_extension' as never, { p_loan: loanId } as never);
      setBusy(false);
      if (runError) return setError(runError.message);
      setState(inAppFrom(data));
      void logAdminAction({
         action: open ? 'open_extension_in_app' : 'close_extension_in_app',
         target_table: 'loans',
         target_id: loanId,
         target_user_id: borrowerId,
         metadata: open ? { kind } : {}
      }).catch(() => undefined);
   };

   const line = state ? inAppLine(state, kind) : null;
   if (!line && !error) return null;
   const button = 'min-h-[44px] rounded-full px-5 text-sm font-black disabled:opacity-50';
   return (
      <div className="space-y-3 border-t border-[#2a1453] pt-4" data-testid="extension-in-app">
         {line ? <p className="text-sm font-bold text-[#cfc6dd]">{line}</p> : null}
         {error ? <p className="text-sm font-bold text-red-300">{error}</p> : null}
         {state?.late ? (
            <div className="flex flex-wrap gap-2">
               {state.opened === kind ? null : (
                  <button className={`${button} bg-[#8336f0] text-white`} disabled={busy} onClick={() => void run(true)} type="button">
                     {busy ? 'Opening…' : `Let them extend it 1 ${kind} in the app`}
                  </button>
               )}
               {state.opened ? (
                  <button className={`${button} bg-[#241044] text-[#cfc6dd]`} disabled={busy} onClick={() => void run(false)} type="button">
                     Take it back
                  </button>
               ) : null}
            </div>
         ) : null}
      </div>
   );
}
