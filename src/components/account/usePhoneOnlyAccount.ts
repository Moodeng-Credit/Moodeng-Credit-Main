import { useEffect, useState } from 'react';

import { isPhoneOnlyAccount } from '@/lib/facebookConnect';
import { readServerAuthUser } from '@/store/slices/authSlice';

/**
 * Whether the only way into this account is a text code: true / false, null while we don't know yet. The home page
 * uses it to put the card at the top for these people (`urgent`) and to leave it where it was for everyone else,
 * so there is one card on the page, never two.
 */
export function usePhoneOnlyAccount(userId: string | null | undefined): boolean | null {
   const [phoneOnly, setPhoneOnly] = useState<boolean | null>(null);
   useEffect(() => {
      if (!userId) {
         setPhoneOnly(null);
         return;
      }
      let cancelled = false;
      readServerAuthUser()
         .then(({ user }) => {
            if (!cancelled) setPhoneOnly(isPhoneOnlyAccount(user?.identities));
         })
         .catch(() => {
            if (!cancelled) setPhoneOnly(false);
         });
      return () => {
         cancelled = true;
      };
   }, [userId]);
   return phoneOnly;
}
