/**
 * "Connect Facebook" for existing accounts (2026-11-24, George: Facebook first, but phone/email/Google
 * borrowers must never be stranded). A signed-in borrower attaches Facebook to the account they already
 * have (supabase.auth.linkIdentity), so next time "Continue with Facebook" opens THIS account instead of
 * making a new, empty one. Supabase lets one Facebook belong to one account only.
 *
 * Needs Supabase → Authentication → Sign In / Providers → "Allow manual linking" ON.
 *
 * The OAuth trip leaves the page, comes back through /auth/confirm (which lands signed-in people on
 * /dashboard), and query strings are dropped from the redirect URL in production — so the "a connect was
 * in flight" marker and any error Supabase sent back ride in sessionStorage.
 */
export const FACEBOOK_CONNECT_PENDING_KEY = 'moodeng:fb-connect-pending';
export const FACEBOOK_CONNECT_ERROR_KEY = 'moodeng:fb-connect-error';

export type FacebookConnectLanguage = 'en' | 'fil';

export function markFacebookConnectPending(): void {
   try {
      sessionStorage.setItem(FACEBOOK_CONNECT_PENDING_KEY, String(Date.now()));
      sessionStorage.removeItem(FACEBOOK_CONNECT_ERROR_KEY);
   } catch {
      // Storage blocked: the card simply won't show a result message after the trip.
   }
}

export function isFacebookConnectPending(): boolean {
   try {
      return Boolean(sessionStorage.getItem(FACEBOOK_CONNECT_PENDING_KEY));
   } catch {
      return false;
   }
}

/** Called by /auth/confirm when Supabase redirects back with an error while a connect was in flight. */
export function rememberFacebookConnectError(message: string): void {
   try {
      if (sessionStorage.getItem(FACEBOOK_CONNECT_PENDING_KEY)) sessionStorage.setItem(FACEBOOK_CONNECT_ERROR_KEY, message);
   } catch {
      // ignore
   }
}

/** Reads and clears the in-flight marker + error (one result per trip). */
export function takeFacebookConnectResult(): { pending: boolean; error: string | null } {
   try {
      const pending = Boolean(sessionStorage.getItem(FACEBOOK_CONNECT_PENDING_KEY));
      const error = sessionStorage.getItem(FACEBOOK_CONNECT_ERROR_KEY);
      sessionStorage.removeItem(FACEBOOK_CONNECT_PENDING_KEY);
      sessionStorage.removeItem(FACEBOOK_CONNECT_ERROR_KEY);
      return { pending, error };
   } catch {
      return { pending: false, error: null };
   }
}

/**
 * The only way into this account is a code by text (George, 2027-01-01: a lost or changed number locks the person out,
 * and text codes are to end). These people get the card at the top of the home page, in plain words. Pure.
 */
export function isPhoneOnlyAccount(identities: ReadonlyArray<SignInIdentity> | null | undefined): boolean {
   const ways = (identities ?? []).filter((identity) => !isPhonePlaceholderIdentity(identity));
   return ways.length > 0 && ways.every((identity) => identity.provider === 'phone');
}

type SignInIdentity = { provider: string; identity_data?: Record<string, unknown> | null };

/**
 * Not a way in: the address phone_<id>@moodeng.app that a sign-in by Messenger link puts on a phone account
 * (lib/messengerSignin.ts; Supabase can only make a session through an email). Nobody reads that address, so the
 * account is still phone-only, and after such a sign-in the card matters most.
 */
function isPhonePlaceholderIdentity(identity: SignInIdentity): boolean {
   const email = identity.identity_data?.email;
   return identity.provider === 'email' && typeof email === 'string' && /^phone_[0-9a-f]{32}@moodeng\.app$/i.test(email.trim());
}

/** Supabase's refusal when this Facebook already belongs to another Moodeng account. */
export function isFacebookTakenError(message: string | null | undefined): boolean {
   return /already (been )?linked|identity_already_exists|already exists/i.test(message ?? '');
}

export const FACEBOOK_CONNECT_COPY: Record<
   FacebookConnectLanguage,
   {
      title: string;
      body: string;
      button: string;
      /** For an account whose only way in is a text code (isPhoneOnlyAccount): said plainly, at the top of the home page. */
      urgentTitle: string;
      urgentBody: string;
      urgentButton: string;
      working: string;
      doneTitle: string;
      doneBody: string;
      taken: string;
      failed: string;
   }
> = {
   en: {
      title: 'Next time, just tap Facebook',
      body: 'Connect your Facebook to log in with one tap.',
      button: 'Connect',
      urgentTitle: 'Add Facebook to keep your account',
      urgentBody: 'Text codes are ending for your security. A lost number would lock you out.',
      urgentButton: 'Add Facebook',
      working: 'Opening…',
      doneTitle: 'Facebook connected',
      doneBody: 'Next time, tap Continue with Facebook.',
      taken: 'This Facebook is already on another Moodeng account. Message us on Messenger and we’ll fix it.',
      failed: 'Facebook didn’t connect. Please try again.'
   },
   fil: {
      title: 'Sa susunod, i-tap lang ang Facebook',
      body: 'I-connect ang Facebook mo para isang tap lang ang log in.',
      button: 'I-connect',
      urgentTitle: 'I-add ang Facebook para hindi mawala ang account mo',
      urgentBody: 'Ititigil na ang text code para sa seguridad mo. Kapag nawala ang number mo, hindi ka na makakapasok.',
      urgentButton: 'I-add ang Facebook',
      working: 'Binubuksan…',
      doneTitle: 'Naka-connect na ang Facebook',
      doneBody: 'Sa susunod, i-tap ang Magpatuloy gamit ang Facebook.',
      taken: 'Nakakabit na ang Facebook na ito sa ibang Moodeng account. I-message kami sa Messenger at aayusin namin.',
      failed: 'Hindi na-connect ang Facebook. Subukan ulit.'
   }
};

export function facebookConnectErrorText(language: FacebookConnectLanguage, message: string | null | undefined): string {
   const copy = FACEBOOK_CONNECT_COPY[language];
   return isFacebookTakenError(message) ? copy.taken : copy.failed;
}
