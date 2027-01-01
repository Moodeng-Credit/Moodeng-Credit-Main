// "It's in another account", said about a history that shows far less than she told us: which one is it? The name goes on the list of what we still need, so
// the ask for its history names it (20270103090000, switch pay_answer_rule). Not known, or the switch off = nothing is asked, as before.
import { useEffect, useState } from 'react';

import { isAccountName, type PayWhere } from '@/lib/payRoute';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** Never throws. */
export async function payAnswerCardOn(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('pay_answer_card_on' as never);
      return !error && (data as unknown) === true;
   } catch {
      return false;
   }
}

/** Asked once, when the two numbers are on the screen; false until we know. */
export const usePayAnswerCard = (on: boolean): boolean => {
   const [show, setShow] = useState(false);
   useEffect(() => {
      if (!on) return undefined;
      let here = true;
      void payAnswerCardOn().then((yes) => here && setShow(yes));
      return () => {
         here = false;
      };
   }, [on]);
   return on && show;
};

/** Saved quietly, twice tried: without it the ask goes out without a name. Never throws. */
export async function namePayAccount(where: PayWhere, account: string | null): Promise<boolean> {
   if (where === 'cash' || (where === 'bank' && !isAccountName(account))) return false;
   for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc(
            'name_pay_account' as never,
            { p_where: where, p_account: where === 'bank' ? account : null } as never
         );
         if (!error) return (data as unknown) === true;
      } catch {
         // No signal: once more.
      }
   }
   return false;
}
