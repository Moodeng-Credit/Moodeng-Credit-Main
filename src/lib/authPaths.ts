// Code-based confirmation avoids the PKCE/magic-link "code verifier not found in
// storage" error caused by email scanners prefetching the confirmation link before
// the user clicks it (same issue solved for password reset — see /forgot-password).
// Passwordless sign-in by SMS uses the same code screen, with the E.164 number instead of an email.
//
// Which email or number it is travels in the router's state, never in the address: Clarity and the Meta pixels note the
// address of every page. The state stays with this step of the tab's history, so Back and a reload still have it.
export const CODE_PAGE = '/auth/verify-code';
export type CodeTarget = { email?: string; phone?: string };

/** For <Link {...codePage({ email })}> and navigate(page.to, { state: page.state }). */
export function codePage({ email, phone }: CodeTarget): { to: string; state: CodeTarget | null } {
   const target = { ...(phone ? { phone } : {}), ...(email?.trim() ? { email: email.trim() } : {}) };
   return { to: CODE_PAGE, state: Object.keys(target).length ? target : null };
}

/** Who the code was sent to: from the state, or from an old link (?email=, ?phone=). */
export function codeTargetOf(state: unknown, search: URLSearchParams): Required<CodeTarget> {
   const held = (state && typeof state === 'object' ? state : {}) as Record<string, unknown>;
   const pick = (name: 'email' | 'phone') => (typeof held[name] === 'string' ? (held[name] as string) : (search.get(name) ?? '')).trim();
   return { email: pick('email'), phone: pick('phone') };
}

/** Old links carry it in the address. Call once at start-up, before Clarity and the pixels look and before the router reads it. */
export function stashCodeTarget(): void {
   if (typeof window === 'undefined' || window.location.pathname.replace(/\/$/, '') !== CODE_PAGE) return;
   const search = new URLSearchParams(window.location.search);
   if (!search.has('email') && !search.has('phone')) return;
   const { state } = codePage(codeTargetOf(null, search));
   search.delete('email');
   search.delete('phone');
   const rest = search.toString();
   // `usr` is where the router keeps the state of a page.
   window.history.replaceState(
      { ...(window.history.state ?? {}), usr: state },
      '',
      `${CODE_PAGE}${rest ? `?${rest}` : ''}${window.location.hash}`
   );
}

// Shared between /sign-up and /auth/verify-code: both send/resend the same signup
// confirmation email, so a resend on either page should lock the same 60s cooldown.
export const SIGNUP_RESEND_STORAGE_KEY = 'moodeng_signup_resend_at';

// Shared between /auth/verify-code and /auth/confirm: lets a failed magic-link
// recover into the code flow with the email already filled in.
export const PENDING_VERIFICATION_EMAIL_KEY = 'moodeng_pending_verification_email';

// SMS codes: the Send SMS hook refuses a second text to the same number within 60s, so the
// resend button locks for the same time.
export const SMS_RESEND_STORAGE_KEY = 'moodeng_sms_resend_at';
