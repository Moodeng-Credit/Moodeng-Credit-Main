import { useCallback, useEffect, useState } from 'react';

import posthog from 'posthog-js';
import { useDispatch } from 'react-redux';

import { setLastUsedAuth } from '@/lib/lastUsedAuth';
import { getAuthRedirectUrl } from '@/lib/authRedirect';
import {
   fetchOtherAccount,
   NO_OTHER_ACCOUNT,
   type OtherAccount,
   type OtherAccountContext,
   type OtherAccountMethod,
   otherSignInPath
} from '@/lib/otherAccount';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { logoutUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';

// One answer per account + place for a minute: the dashboard, /withdraw and the sign-up gate don't each ask
// again on every visit (the server also caps it, app_private.flood_guard_take).
const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; value: Promise<OtherAccount> }>();

/** Test hook: forget cached answers. */
export const clearOtherAccountCache = () => cache.clear();

const cached = (userId: string, context: OtherAccountContext, recheckKey: string) => {
   const key = `${userId}:${context}:${recheckKey}`;
   const hit = cache.get(key);
   if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
   const value = fetchOtherAccount(context);
   cache.set(key, { at: Date.now(), value });
   return value;
};

/**
 * Whether this person has another account (see lib/otherAccount). `enabled` false = no call, no card.
 * `recheckKey` changes when they prove something new (Messenger / WhatsApp connected), so it asks again.
 */
export function useOtherAccount(userId: string | null | undefined, context: OtherAccountContext, enabled: boolean, recheckKey = '') {
   const [info, setInfo] = useState<OtherAccount>(NO_OTHER_ACCOUNT);
   useEffect(() => {
      if (!enabled || !userId) {
         setInfo(NO_OTHER_ACCOUNT);
         return;
      }
      let live = true;
      void cached(userId, context, recheckKey).then((value) => {
         if (live) setInfo(value);
      });
      return () => {
         live = false;
      };
   }, [userId, context, enabled, recheckKey]);
   return info;
}

const track = (event: string, properties: Record<string, unknown>) => {
   try {
      posthog.capture(event, properties);
   } catch {
      // Analytics off: the card works the same.
   }
};

/** "Sign in to that account": signs this one out, then starts that account's sign-in. */
export function useSwitchToOtherAccount() {
   const dispatch = useDispatch<AppDispatch>();
   const [busy, setBusy] = useState(false);
   const go = useCallback(
      async (method: OtherAccountMethod | null, where: string) => {
         if (busy) return;
         setBusy(true);
         track('other_account_sign_in_tapped', { method, where });
         cache.clear();
         await dispatch(logoutUser()).catch(() => undefined);
         if (method === 'facebook') {
            // Facebook's own sign-in, straight away (no second tap on the sign-in page).
            try {
               setLastUsedAuth('facebook');
               const { error } = await getSupabaseBrowserClient().auth.signInWithOAuth({
                  provider: 'facebook',
                  options: { redirectTo: getAuthRedirectUrl(), scopes: 'email,public_profile' }
               });
               if (!error) return;
            } catch {
               // Falls through to the sign-in page, where the Facebook button is first.
            }
         }
         window.location.assign(otherSignInPath(method));
      },
      [busy, dispatch]
   );
   return { busy, go };
}
