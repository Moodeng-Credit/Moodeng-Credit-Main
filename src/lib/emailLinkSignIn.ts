import { type EmailOtpType, isAuthRetryableFetchError } from '@supabase/supabase-js';

import { createThrowawayAuthClient, getSupabaseBrowserClient } from '@/lib/supabase/client';
import { clearPreviousAccountData } from '@/store/slices/authSlice';

export type EmailLinkResult =
   /** The link worked and this browser is in its account (or it worked and gives no session of its own). */
   | { status: 'done' }
   /** The link was refused. `signedIn`: they are still in the account they had. */
   | { status: 'failed'; message: string; signedIn: boolean }
   /** The link is for another account than the one signed in here: nothing changes until `accept`. */
   | { status: 'other-account'; email: string; accept: () => Promise<{ error: string | null }>; decline: () => Promise<void> };

async function spendToken(tokenHash: string, type: EmailOtpType): Promise<EmailLinkResult> {
   const supabase = getSupabaseBrowserClient();
   const { data: before, error: readError } = await supabase.auth.getSession();
   const current = before.session;
   // No connection while renewing the session: somebody is signed in here, only not known who. Asked, like another account.
   const unknownAccount = !current && isAuthRetryableFetchError(readError);

   if (!current && !unknownAccount) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (!error) return { status: 'done' };
      const { data: after } = await supabase.auth.getSession();
      return { status: 'failed', message: error.message, signedIn: Boolean(after.session) };
   }

   const throwaway = createThrowawayAuthClient();
   const { data, error } = await throwaway.auth.verifyOtp({ token_hash: tokenHash, type });
   if (error) return { status: 'failed', message: error.message, signedIn: Boolean(current) };

   const session = data.session;
   if (!session) return { status: 'done' };

   const store = async () => {
      const { error: storeError } = await supabase.auth.setSession({
         access_token: session.access_token,
         refresh_token: session.refresh_token
      });
      return { error: storeError?.message ?? null };
   };

   if (session.user.id === current?.user.id) {
      const { error: storeError } = await store();
      return storeError ? { status: 'failed', message: storeError, signedIn: true } : { status: 'done' };
   }

   return {
      status: 'other-account',
      email: session.user.email ?? '',
      accept: async () => {
         const stored = await store();
         if (!stored.error) clearPreviousAccountData();
         return stored;
      },
      decline: async () => {
         opened.delete(tokenHash);
         await throwaway.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
   };
}

const opened = new Map<string, Promise<EmailLinkResult>>();

/**
 * Uses the one-time ?token_hash= of an email link. Whose link it is only shows once it is used, so when somebody is
 * already signed in here it is used on a client that stores nothing, and the two accounts are compared first.
 * Asked again for the same link (a page's effect can run twice): the same answer, the link works only once.
 */
export function openEmailLink(tokenHash: string, type: EmailOtpType): Promise<EmailLinkResult> {
   const known = opened.get(tokenHash);
   if (known) return known;
   const result = spendToken(tokenHash, type);
   opened.set(tokenHash, result);
   // A refused link, or no connection: it may be tried again.
   const forget = () => void opened.delete(tokenHash);
   result.then((link) => link.status === 'failed' && forget(), forget);
   return result;
}
