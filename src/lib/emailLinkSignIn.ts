import type { EmailOtpType } from '@supabase/supabase-js';

import { createThrowawayAuthClient, getSupabaseBrowserClient } from '@/lib/supabase/client';

export type EmailLinkResult =
   /** The link worked and this browser is in its account (or it worked and gives no session of its own). */
   | { status: 'done' }
   /** The link was refused. `signedIn`: they are still in the account they had. */
   | { status: 'failed'; message: string; signedIn: boolean }
   /** The link is for another account than the one signed in here: nothing changes until `accept`. */
   | { status: 'other-account'; email: string; accept: () => Promise<{ error: string | null }>; decline: () => Promise<void> };

/**
 * Uses the one-time ?token_hash= of an email link. Whose link it is only shows once it is used, so when somebody is
 * already signed in here it is used on a client that stores nothing, and the two accounts are compared first.
 */
export async function openEmailLink(tokenHash: string, type: EmailOtpType): Promise<EmailLinkResult> {
   const supabase = getSupabaseBrowserClient();
   const { data: before } = await supabase.auth.getSession();
   const current = before.session;

   if (!current) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (!error) return { status: 'done' };
      const { data: after } = await supabase.auth.getSession();
      return { status: 'failed', message: error.message, signedIn: Boolean(after.session) };
   }

   const throwaway = createThrowawayAuthClient();
   const { data, error } = await throwaway.auth.verifyOtp({ token_hash: tokenHash, type });
   if (error) return { status: 'failed', message: error.message, signedIn: true };

   const session = data.session;
   if (!session) return { status: 'done' };

   const store = async () => {
      const { error: storeError } = await supabase.auth.setSession({
         access_token: session.access_token,
         refresh_token: session.refresh_token
      });
      return { error: storeError?.message ?? null };
   };

   if (session.user.id === current.user.id) {
      const { error: storeError } = await store();
      return storeError ? { status: 'failed', message: storeError, signedIn: true } : { status: 'done' };
   }

   return {
      status: 'other-account',
      email: session.user.email ?? '',
      accept: store,
      decline: async () => {
         await throwaway.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
   };
}
