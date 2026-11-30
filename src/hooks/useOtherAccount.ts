import { useCallback, useEffect, useState } from 'react';

import posthog from 'posthog-js';
import { useDispatch } from 'react-redux';

import { getAuthRedirectUrl } from '@/lib/authRedirect';
import { setLastUsedAuth } from '@/lib/lastUsedAuth';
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

// One answer per account + place: the sign-up gate asks once per session (and again only when they prove
// something new, recheckKey), the dashboard and /withdraw at most once a minute. The server caps it too
// (app_private.flood_guard_take). A resolved answer is used at once, so nothing blinks between pages.
const TTL_MS: Record<OtherAccountContext, number> = { signup: Number.POSITIVE_INFINITY, cashout: 60_000 };
type Entry = { at: number; promise: Promise<OtherAccount>; value?: OtherAccount };
const cache = new Map<string, Entry>();

/** Forget cached answers (after "This isn't me", on switching accounts, in tests). */
export const clearOtherAccountCache = () => cache.clear();

const keyOf = (userId: string, context: OtherAccountContext, recheckKey: string) => `${userId}:${context}:${recheckKey}`;

const fresh = (key: string, context: OtherAccountContext): Entry | null => {
   const hit = cache.get(key);
   return hit && Date.now() - hit.at < TTL_MS[context] ? hit : null;
};

const load = (key: string, context: OtherAccountContext): Promise<OtherAccount> => {
   const hit = fresh(key, context);
   if (hit) return hit.promise;
   const entry: Entry = { at: Date.now(), promise: fetchOtherAccount(context) };
   entry.promise.then((value) => {
      entry.value = value;
   });
   cache.set(key, entry);
   return entry.promise;
};

/**
 * Whether this person has another account (see lib/otherAccount). `enabled` false = no call, no card.
 * `recheckKey` changes when they prove something new (Messenger / WhatsApp connected), so it asks again.
 */
export function useOtherAccount(userId: string | null | undefined, context: OtherAccountContext, enabled: boolean, recheckKey = '') {
   const key = userId ? keyOf(userId, context, recheckKey) : '';
   const [info, setInfo] = useState<OtherAccount>(() =>
      enabled && key ? (fresh(key, context)?.value ?? NO_OTHER_ACCOUNT) : NO_OTHER_ACCOUNT
   );
   useEffect(() => {
      if (!enabled || !key) {
         setInfo(NO_OTHER_ACCOUNT);
         return;
      }
      let live = true;
      void load(key, context).then((value) => {
         if (live) setInfo(value);
      });
      return () => {
         live = false;
      };
   }, [key, context, enabled]);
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
         clearOtherAccountCache();
         await Promise.resolve(dispatch(logoutUser())).catch(() => undefined);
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
