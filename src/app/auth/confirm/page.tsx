import { useEffect, useRef, useState } from 'react';

import { HelpCircle } from 'lucide-react';
import { useDispatch } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';

import { SwitchAccountPrompt } from '@/components/auth/SwitchAccountPrompt';
import Loading from '@/components/Loading';
import { ThemeToggle } from '@/components/ThemeToggle';

import { takeNextPath } from '@/lib/authNext';
import { codePage, PENDING_VERIFICATION_EMAIL_KEY } from '@/lib/authPaths';
import { type EmailLinkResult, openEmailLink } from '@/lib/emailLinkSignIn';
import { isMissingProviderEmailError } from '@/lib/facebookAuth';
import { rememberFacebookConnectError } from '@/lib/facebookConnect';
import { markPasswordRecoveryReady } from '@/lib/passwordRecovery';
import { clearPendingCode } from '@/lib/pendingCode';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';

const VERIFY_FALLBACK = '/auth-success?type=verify';
// The link was accepted but signed nobody in here: "Email confirmed", with the sign-in button.
const CONFIRMED_PATH = '/auth-success?type=confirmed';
// A new account: borrow or lend comes next.
const CREATED_PATH = '/onboarding/role';
// A NEW account made by Facebook login: usually a borrower whose Facebook isn't connected to their old
// (phone/email/Google) account yet, so "Have you used Moodeng before?" is asked first, everywhere.
const FACEBOOK_CREATED_PATH = '/auth-success?type=created&new=1&via=facebook';
const RECOVERY_PATH = '/reset-password';

type AuthEmailOtpType = 'signup' | 'magiclink' | 'recovery' | 'invite' | 'email_change' | 'email';

const AUTH_EMAIL_OTP_TYPES = new Set<AuthEmailOtpType>(['signup', 'magiclink', 'recovery', 'invite', 'email_change', 'email']);

export function isPasswordRecoveryRedirect(url: URL, hashParams = new URLSearchParams()): boolean {
   const type = url.searchParams.get('type') ?? hashParams.get('type');
   const next = url.searchParams.get('next');

   return type === 'recovery' || next === RECOVERY_PATH;
}

export function getAuthEmailOtpType(url: URL, hashParams = new URLSearchParams()): AuthEmailOtpType | null {
   const type = url.searchParams.get('type') ?? hashParams.get('type');
   return AUTH_EMAIL_OTP_TYPES.has(type as AuthEmailOtpType) ? (type as AuthEmailOtpType) : null;
}

/**
 * Supabase tags the access token's `amr` (Authentication Methods Reference) claim
 * with `recovery` whenever the session came from a password-reset link/OTP — true
 * regardless of flow type. The `?type=recovery` query param and PASSWORD_RECOVERY
 * event are NOT reliable: Supabase's PKCE /verify redirect drops `type=recovery`
 * from the URL, and exchangeCodeForSession fires SIGNED_IN, not PASSWORD_RECOVERY.
 * Without this check, an existing user clicking the reset-password email's
 * "Reset Password" button lands signed in on /dashboard instead of /reset-password.
 */
export function sessionHasRecoveryAmr(accessToken?: string | null): boolean {
   if (!accessToken) return false;

   try {
      const payload = accessToken.split('.')[1];
      if (!payload) return false;

      const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const decoded = JSON.parse(atob(padded)) as { amr?: Array<{ method?: string }> };

      return Array.isArray(decoded.amr) && decoded.amr.some((entry) => entry?.method === 'recovery');
   } catch {
      return false;
   }
}

export function getAuthConfirmDestination(isRecoveryRedirect: boolean, userRole?: string | null, provider?: string | null): string {
   if (isRecoveryRedirect) {
      return RECOVERY_PATH;
   }

   // Signed in from the email link: back to the page that sent them to sign in, if any.
   if (userRole) return takeNextPath() ?? '/dashboard';
   return provider === 'facebook' ? FACEBOOK_CREATED_PATH : CREATED_PATH;
}

/**
 * Email confirmation and other auth redirects land here with ?code= (PKCE) or ?token_hash=.
 * We must not client-navigate away before the session is stored, or tokens are lost
 * (previous route used instant <Navigate />). Session tokens in the #hash are never stored:
 * every sign-in of ours comes back with one of the two above.
 */
export default function AuthConfirmPage() {
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();
   const [error, setError] = useState<string | null>(null);
   // True when this was a password-reset link, so a dead/consumed link sends the
   // user back to the 8-digit code screen rather than stranding them on sign-in.
   const [isRecoveryContext, setIsRecoveryContext] = useState(false);
   const finishedRef = useRef(false);
   // The link is for another account than the one signed in here: they choose first.
   const [pendingSwitch, setPendingSwitch] = useState<{ email: string; go: () => void; cancel: () => void } | null>(null);

   useEffect(() => {
      if (!isSupabaseBrowserConfigured()) {
         navigate(VERIFY_FALLBACK, { replace: true });
         return;
      }

      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let unsub: (() => void) | undefined;
      let sawRecoveryEvent = false;

      // Supabase fires PASSWORD_RECOVERY when a recovery code/token is exchanged.
      // With the PKCE flow the final redirect URL frequently drops ?type=recovery,
      // so this event is the only reliable way to tell a password reset apart from a
      // normal login. Register it before any code exchange so the flag is set in time.
      const recoverySub = getSupabaseBrowserClient().auth.onAuthStateChange((event) => {
         if (event === 'PASSWORD_RECOVERY') sawRecoveryEvent = true;
      });

      const finish = (path: string, isRecoveryRedirect = false) => {
         if (finishedRef.current) return;
         finishedRef.current = true;
         if (isRecoveryRedirect) {
            markPasswordRecoveryReady();
         } else if (path !== VERIFY_FALLBACK && path !== CONFIRMED_PATH) {
            // Signed in with the email's button: the code they were waiting for is no longer needed.
            clearPendingCode();
         }
         navigate(path, { replace: true });
      };

      const finishFromCurrentSession = async (isRecoveryRedirect = false) => {
         const supabase = getSupabaseBrowserClient();
         const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
         if (sessionError) {
            setError('We could not finish checking your email session. Please sign in again.');
            return true;
         }

         if (!sessionData.session?.user) return false;

         const isRecovery = isRecoveryRedirect || sessionHasRecoveryAmr(sessionData.session.access_token);
         const user = await dispatch(fetchUser())
            .unwrap()
            .catch(() => null);
         finish(getAuthConfirmDestination(isRecovery, user?.userRole, sessionData.session.user.app_metadata?.provider), isRecovery);
         return true;
      };

      const askToSwitch = (link: Extract<EmailLinkResult, { status: 'other-account' }>, isRecoveryRedirect: boolean) => {
         setPendingSwitch({
            email: link.email,
            go: () => {
               setPendingSwitch(null);
               void link.accept().then(({ error: switchError }) => {
                  if (switchError) setError(switchError);
                  else void finishFromCurrentSession(isRecoveryRedirect);
               });
            },
            cancel: () => {
               void link.decline();
               navigate('/dashboard', { replace: true });
            }
         });
      };

      const syncSessionFromUrl = async () => {
         const supabase = getSupabaseBrowserClient();
         const url = new URL(window.location.href);
         const code = url.searchParams.get('code');
         const tokenHash = url.searchParams.get('token_hash');
         const hashParams = new URLSearchParams(window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '');
         const isRecoveryRedirect = isPasswordRecoveryRedirect(url, hashParams);
         if (isRecoveryRedirect) setIsRecoveryContext(true);
         const emailOtpType = getAuthEmailOtpType(url, hashParams);
         const linkError =
            url.searchParams.get('error_description') ||
            url.searchParams.get('error') ||
            hashParams.get('error_description') ||
            hashParams.get('error');

         if (linkError) {
            if (isRecoveryRedirect) {
               setError(linkError);
               return false;
            }

            // A dashboard "Connect Facebook" that failed comes back here still signed in: keep the reason
            // for the card, since finishing below lands on the dashboard without showing it.
            rememberFacebookConnectError(linkError);
            if (await finishFromCurrentSession(false)) return true;
            setError(linkError);
            return false;
         }

         if (code) {
            const { data: before } = await supabase.auth.getSession();
            if (!before.session) {
               const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
               if (exchangeError) {
                  const { data: retry } = await supabase.auth.getSession();
                  if (!retry.session) {
                     setError(exchangeError.message);
                     return false;
                  }
               }
            }
         }

         if (tokenHash && emailOtpType) {
            const link = await openEmailLink(tokenHash, emailOtpType);
            if (link.status === 'other-account') {
               askToSwitch(link, isRecoveryRedirect);
               return true;
            }
            if (link.status === 'failed' && !link.signedIn) {
               setError(link.message);
               return false;
            }
         }

         // A link that comes back with session tokens in the #hash (we send none): not signed in from here.
         const hasHashSession = !code && !tokenHash && hashParams.has('access_token');
         if (hasHashSession && isRecoveryRedirect) {
            setError('We could not finish checking your email session. Please sign in again.');
            return false;
         }

         await new Promise((r) => {
            queueMicrotask(r);
         });

         const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
         if (sessionError) {
            setError(sessionError.message);
            return false;
         }

         if (sessionData.session?.user) return finishFromCurrentSession(isRecoveryRedirect || sawRecoveryEvent);

         if (hasHashSession) {
            finish(CONFIRMED_PATH);
            return true;
         }

         const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
            if (event === 'PASSWORD_RECOVERY') sawRecoveryEvent = true;
            if (!session?.user || finishedRef.current) return;
            sub.subscription.unsubscribe();
            if (timeoutId) clearTimeout(timeoutId);
            const isRecovery = isRecoveryRedirect || sawRecoveryEvent || sessionHasRecoveryAmr(session?.access_token);
            void dispatch(fetchUser())
               .unwrap()
               .then((user) =>
                  finish(getAuthConfirmDestination(isRecovery, user?.userRole, session.user.app_metadata?.provider), isRecovery)
               )
               .catch(() => finish(getAuthConfirmDestination(isRecovery, null, session.user.app_metadata?.provider), isRecovery));
         });
         unsub = () => sub.subscription.unsubscribe();

         timeoutId = setTimeout(() => {
            sub.subscription.unsubscribe();
            finish(VERIFY_FALLBACK);
         }, 12000);

         return true;
      };

      void syncSessionFromUrl();

      return () => {
         if (timeoutId) clearTimeout(timeoutId);
         unsub?.();
         recoverySub.data.subscription.unsubscribe();
      };
   }, [dispatch, navigate]);

   if (pendingSwitch) {
      return <SwitchAccountPrompt who={pendingSwitch.email} onContinue={pendingSwitch.go} onCancel={pendingSwitch.cancel} />;
   }

   if (error) {
      // Every confirmation email also contains an 8-digit code, so a stale/expired
      // signup link doesn't have to be a dead end — point the user at /auth/verify-code
      // when we know which signup is pending. Recovery links have their own CTA above.
      const pendingVerificationEmail =
         typeof window !== 'undefined' ? (sessionStorage.getItem(PENDING_VERIFICATION_EMAIL_KEY)?.trim() ?? '') : '';
      const showCodeRecovery = !isRecoveryContext && !!pendingVerificationEmail;
      // Supabase returns "User is banned" for a suspended account. Telling them their link "did not
      // work" sent them round in circles retrying sign-in; say what it is and where to go instead.
      const isBanned = /\bbanned\b/i.test(error);
      // Facebook accounts made with a phone number (or where the email permission was declined) give us
      // no email, and Supabase refuses the sign-in. Say so plainly and send them to email sign-up.
      const isMissingEmail = isMissingProviderEmailError(error);

      if (isMissingEmail) {
         return (
            <div className="min-h-screen bg-[#FBFAFD] px-4 py-6 text-[#040033] dark:bg-[#0D0B14] dark:text-[#F0EAFF] sm:px-6 sm:py-10">
               <main className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-[480px] flex-col justify-center">
                  <section className="rounded-[28px] border border-[#E7D8FF] bg-[#FDFCFD] px-5 py-7 text-center shadow-[0_18px_50px_rgba(36,14,62,0.08)] dark:border-[#2D1F4A] dark:bg-[#160F28] sm:px-7">
                     <p className="mb-2 text-sm font-extrabold uppercase tracking-[0.18em] text-[#8336F0] dark:text-[#C084FC]">
                        Account access
                     </p>
                     <h1 className="text-[30px] font-semibold leading-[1.1] tracking-[-0.04em] text-[#040033] dark:text-[#F0EAFF]">
                        Facebook didn’t share an email
                     </h1>
                     <p className="mx-auto mt-3 max-w-[350px] text-base font-medium leading-6 text-[#70617F] dark:text-[#A89BB8]">
                        We need an email for your account. Sign up with your email instead — it takes a minute.
                     </p>
                     <Link
                        to="/sign-up"
                        className="mt-6 flex h-14 w-full items-center justify-center rounded-2xl bg-[#6010D2] text-base font-semibold text-[#FDFCFD] transition hover:opacity-95"
                     >
                        Sign up with email
                     </Link>
                     <Link
                        to="/sign-in"
                        className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl border border-[#E0D7E8] text-sm font-semibold text-[#4D4359] transition hover:bg-[#F8F4FC] dark:border-[#2D1F4A] dark:text-[#A89BB8] dark:hover:bg-[#1E1530]"
                     >
                        Back to sign in
                     </Link>
                  </section>
               </main>
            </div>
         );
      }

      if (isBanned) {
         return (
            <div className="min-h-screen bg-[#FBFAFD] px-4 py-6 text-[#040033] dark:bg-[#0D0B14] dark:text-[#F0EAFF] sm:px-6 sm:py-10">
               <main className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-[480px] flex-col justify-center">
                  <section className="rounded-[28px] border border-[#E7D8FF] bg-[#FDFCFD] px-5 py-7 text-center shadow-[0_18px_50px_rgba(36,14,62,0.08)] dark:border-[#2D1F4A] dark:bg-[#160F28] sm:px-7">
                     <p className="mb-2 text-sm font-extrabold uppercase tracking-[0.18em] text-[#8336F0] dark:text-[#C084FC]">
                        Account access
                     </p>
                     <h1 className="text-[30px] font-semibold leading-[1.1] tracking-[-0.04em] text-[#040033] dark:text-[#F0EAFF]">
                        This account can’t sign in
                     </h1>
                     <p className="mx-auto mt-3 max-w-[350px] text-base font-medium leading-6 text-[#70617F] dark:text-[#A89BB8]">
                        It has been suspended. If you think this is a mistake, email us and we’ll look into it.
                     </p>
                     <a
                        href="mailto:support@moodeng.app?subject=My%20Moodeng%20account%20can%E2%80%99t%20sign%20in"
                        className="mt-6 flex h-14 w-full items-center justify-center rounded-2xl bg-[#6010D2] text-base font-semibold text-[#FDFCFD] transition hover:opacity-95"
                     >
                        Email support@moodeng.app
                     </a>
                     <Link
                        to="/sign-in"
                        className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl border border-[#E0D7E8] text-sm font-semibold text-[#4D4359] transition hover:bg-[#F8F4FC] dark:border-[#2D1F4A] dark:text-[#A89BB8] dark:hover:bg-[#1E1530]"
                     >
                        Back to sign in
                     </Link>
                  </section>
               </main>
            </div>
         );
      }

      return (
         <div className="min-h-screen bg-[#FBFAFD] px-4 py-6 text-[#040033] dark:bg-[#0D0B14] dark:text-[#F0EAFF] sm:px-6 sm:py-10">
            <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-[480px] flex-col">
               <div className="mb-5 flex justify-end gap-2">
                  <ThemeToggle />
                  <Link
                     to="/support/faq"
                     className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FDFCFD] text-[#6010D2] shadow-[0_8px_24px_rgba(36,14,62,0.08)] transition hover:bg-[#F2EAFE] dark:bg-[#1E1530] dark:text-[#C084FC] dark:hover:bg-[#2A1D40]"
                     aria-label="Help"
                  >
                     <HelpCircle className="h-6 w-6" />
                  </Link>
               </div>

               <main className="flex flex-1 flex-col justify-center">
                  <section className="rounded-[28px] border border-[#E7D8FF] bg-[#FDFCFD] px-5 py-7 shadow-[0_18px_50px_rgba(36,14,62,0.08)] dark:border-[#2D1F4A] dark:bg-[#160F28] sm:px-7">
                     <div className="mb-7 flex flex-col items-center text-center">
                        <div className="mb-5 flex h-[196px] w-[196px] items-center justify-center overflow-hidden rounded-[28px] border border-[#DCC7FF] bg-white shadow-[0_12px_28px_rgba(36,14,62,0.06)] dark:border-[#2D1F4A] dark:bg-[#1E1530]">
                           <img
                              src="/hippos/hippo-friendly-lock.webp"
                              alt="Moodeng holding a lock"
                              className="h-full w-full object-contain drop-shadow-[0_12px_22px_rgba(36,14,62,0.10)]"
                           />
                        </div>
                        <p className="mb-2 text-sm font-extrabold uppercase tracking-[0.18em] text-[#8336F0] dark:text-[#C084FC]">
                           Account access
                        </p>
                        <h1 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.04em] text-[#040033] dark:text-[#F0EAFF]">
                           This link did not work
                        </h1>
                        <p className="mt-3 max-w-[350px] text-base font-medium leading-6 tracking-[-0.02em] text-[#70617F] dark:text-[#A89BB8]">
                           {isRecoveryContext
                              ? 'Reset links can be opened only once and expire quickly. Request a fresh 8-digit code and enter it directly — no link needed.'
                              : showCodeRecovery
                                ? 'Open the latest Moodeng email and enter the 8-digit code below to finish confirming your account.'
                                : 'Open the latest Moodeng email and try again, or sign in to request a new link.'}
                        </p>
                     </div>

                     <p className="mb-5 rounded-2xl border border-[#FFD2D8] bg-[#FFF0F2] px-4 py-3 text-sm font-semibold leading-5 text-[#B60413] dark:border-[#4A1A20] dark:bg-[#2A0F14] dark:text-[#FF8090]">
                        {error}
                     </p>

                     <Link
                        {...(isRecoveryContext
                           ? { to: '/forgot-password' }
                           : showCodeRecovery
                             ? codePage({ email: pendingVerificationEmail })
                             : { to: '/sign-in' })}
                        className="flex h-14 w-full items-center justify-center rounded-2xl bg-[#6010D2] text-base font-semibold tracking-[-0.02em] text-[#FDFCFD] transition hover:opacity-95"
                     >
                        {isRecoveryContext
                           ? 'Request a new reset code'
                           : showCodeRecovery
                             ? 'Enter the code from your email'
                             : 'Back to sign in'}
                     </Link>
                     {isRecoveryContext || showCodeRecovery ? (
                        <Link
                           to="/sign-in"
                           className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl border border-[#E0D7E8] text-sm font-semibold text-[#4D4359] transition hover:bg-[#F8F4FC] dark:border-[#2D1F4A] dark:text-[#A89BB8] dark:hover:bg-[#1E1530]"
                        >
                           Back to sign in
                        </Link>
                     ) : null}
                  </section>
               </main>
            </div>
         </div>
      );
   }

   return <Loading />;
}
