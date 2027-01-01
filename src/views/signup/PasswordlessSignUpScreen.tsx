import { useEffect, useMemo, useState } from 'react';

import posthog from 'posthog-js';
import { useDispatch } from 'react-redux';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import {
   AuthFooter,
   DividerWithText,
   FacebookAuthButton,
   PasswordlessAuthForm,
   SocialAuthButtons,
   useFacebookPrimary,
   useTikTokPrimary
} from '@/components/auth';
import Loading from '@/components/Loading';
import TikTokLoginButton from '@/components/TikTokLoginButton';
import { useToast } from '@/components/ToastSystem/hooks/useToast';

import { facebookLeadsCodeLayout } from '@/lib/facebookAuth';
import { detectInAppBrowser, isFacebookInApp } from '@/lib/inAppBrowser';
import { getLastUsedAuth } from '@/lib/lastUsedAuth';
import { isSmsSignupEnabled } from '@/lib/phoneAuth';
import { type OtpChannel, registerWithGoogle, registerWithTelegram } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import '@/views/signup/styles/signup.css';

const LINK_PURPLE = '#8336F0';

// dispatch(...).unwrap() throws Redux Toolkit's SerializedError, a plain object
// (not an Error instance) that still carries the original `message` string. An
// `instanceof Error` check misses it entirely, so every rejected thunk fell back
// to the generic 'Authentication failed' regardless of the real failure reason.
function getErrorMessage(err: unknown, fallback: string): string {
   if (err instanceof Error) return err.message;
   if (typeof err === 'object' && err !== null && typeof (err as { message?: unknown }).message === 'string') {
      const message = (err as { message: string }).message;
      if (message) return message;
   }
   return fallback;
}

/**
 * Slack/Notion-style sign-up: an email, then a code. No password (they can add one later). A phone number is not
 * offered to new accounts since 2027-01-02 (phoneAuth.ts, SMS_SIGNUP_ON); the old wording comes back with that switch. Shown inside Facebook/Messenger's browser, where Google sign-in can't work; see
 * showPasswordlessSignup in lib/phoneAuth for the switch to show it everywhere.
 */
export default function PasswordlessSignUpScreen({
   initialChannel,
   phoneFirst = false,
   onInviteCode
}: {
   initialChannel?: OtpChannel;
   phoneFirst?: boolean;
   /** The small "Have an invite code?" link; left out when they already have one. */
   onInviteCode?: () => void;
} = {}) {
   const navigate = useNavigate();
   const [searchParams] = useSearchParams();
   const dispatch = useDispatch<AppDispatch>();
   const toast = useToast();
   const initialEmail = searchParams.get('email')?.trim() ?? '';
   // Inside Facebook's (or any app's) browser Google sign-in can't work, so the code form leads there.
   const inApp = useMemo(() => detectInAppBrowser(), []);
   const inAppBrowser = inApp.isInApp;
   // Facebook/Messenger: a phone/email code is the way in (Google is only a small "open in Chrome" line).
   const facebookInApp = isFacebookInApp(inApp);
   // Inside Facebook/Messenger/Instagram (once Facebook login is on) "Continue with Facebook" leads, above the code form.
   const facebookPrimary = useFacebookPrimary();
   // Inside TikTok's browser the person is already signed in to TikTok: sign-up is TikTok only (no email/phone form).
   const tiktokPrimary = useTikTokPrimary();
   const [isLoading, setIsLoading] = useState(false);
   // Philippines +63 page and Facebook/Messenger: one bold blue Facebook button, and the phone/email form
   // waits behind "Use phone number" — unless this phone last used a code (then the form shows as before).
   const facebookLeads = useMemo(
      () => !tiktokPrimary && (inAppBrowser || phoneFirst) && facebookLeadsCodeLayout(facebookPrimary, getLastUsedAuth()),
      [tiktokPrimary, inAppBrowser, phoneFirst, facebookPrimary]
   );
   // Sent here for one of the two (the code screen's "Use email instead", Back): the form is open on it.
   const askedFor = searchParams.get('method');
   const smsSignup = useMemo(() => isSmsSignupEnabled(), []);
   const askedChannel: OtpChannel | undefined = askedFor === 'email' ? 'email' : askedFor === 'phone' && smsSignup ? 'sms' : undefined;
   // Asked for the phone box while new accounts get none: the form still opens, on email.
   const [showCodeForm, setShowCodeForm] = useState(() => !facebookLeads || Boolean(askedChannel) || askedFor === 'phone');
   const [openedByTap, setOpenedByTap] = useState(false);
   const useCodeLabel = !smsSignup ? 'Use email' : phoneFirst || initialChannel === 'sms' ? 'Use phone number' : 'Use phone or email';

   useEffect(() => {
      if (import.meta.env.PROD && facebookInApp) posthog.capture('signup_inapp_email_shown', { app: inApp.appName, os: inApp.os });
   }, [facebookInApp, inApp]);

   const processAuthResult = (result: unknown) => {
      const data = result as { user?: { id?: string; userRole?: string | null } };
      navigate(data?.user?.userRole ? '/dashboard' : '/onboarding/role', { replace: true });
   };

   const handleProviderError = (errorMsg: string) => {
      const lower = (errorMsg || '').toLowerCase();
      // "Failed to fetch" / "Load failed" are raw browser fetch errors — meaningless
      // to a user. Show something actionable instead of echoing them verbatim.
      const isNetworkError = lower.includes('failed to fetch') || lower.includes('load failed') || lower.includes('network');
      toast.showToastByConfig('register_error', {
         error: isNetworkError ? 'Could not reach the server. Check your connection and try again.' : errorMsg
      });
   };

   const handleGoogleAuth = async (credential: string) => {
      setIsLoading(true);
      try {
         const result = await dispatch(registerWithGoogle({ googleCredential: credential })).unwrap();
         processAuthResult(result);
      } catch (err) {
         handleProviderError(getErrorMessage(err, 'Authentication failed'));
      } finally {
         setIsLoading(false);
      }
   };

   const handleTelegramAuth = async (authData: Record<string, string>) => {
      setIsLoading(true);
      try {
         const result = await dispatch(registerWithTelegram({ telegramAuthData: JSON.stringify(authData) })).unwrap();
         processAuthResult(result);
      } catch (err) {
         handleProviderError(getErrorMessage(err, 'Authentication failed'));
      } finally {
         setIsLoading(false);
      }
   };

   const handleOAuthError = () => {
      handleProviderError(
         smsSignup
            ? 'Google sign-in did not finish. Try again, or get a code by phone or email.'
            : 'Google sign-in did not finish. Try again, or get a code by email.'
      );
   };

   if (isLoading) {
      return <Loading />;
   }

   const codeForm = (
      <PasswordlessAuthForm
         mode="signup"
         inApp={inApp}
         initialEmail={initialEmail}
         initialChannel={askedChannel ?? initialChannel}
         focusOnOpen={openedByTap}
      />
   );
   const orDivider = <DividerWithText text="OR" lineColor="#9285A0" textColor="#877897" className="my-6" />;

   return (
      <div className="flex justify-center items-center min-h-screen py-6 sm:py-12 px-4">
         <div
            className="flex flex-col w-full max-w-[440px] min-h-[calc(100vh-3rem)] sm:min-h-[calc(100vh-6rem)] items-center rounded-[20px] overflow-y-auto shrink-0"
            style={{ isolation: 'isolate' }}
         >
            <div className="flex flex-1 flex-col items-center justify-center w-full px-5 py-6 sm:py-10">
               <img
                  src="/auth-screen.png"
                  alt="Moodeng Mascot"
                  className="w-[110px] h-[96px] sm:w-[140px] sm:h-[120px] object-contain mb-5"
               />

               <h1 className="text-[34px] font-semibold leading-[1.2] tracking-[-0.04em] text-[#040033] text-center mb-1">
                  Sign up to Moodeng
               </h1>
               <p className="text-base font-medium leading-6 tracking-[-0.02em] text-[#6D6D6D] text-center mb-5 max-w-[400px]">
                  {facebookLeads ? 'One tap with Facebook.' : 'No password needed.'}
               </p>

               {tiktokPrimary ? (
                  <div className="mb-6 w-full max-w-[400px]">
                     <TikTokLoginButton isSignUp />
                  </div>
               ) : inAppBrowser || phoneFirst ? (
                  <>
                     {facebookPrimary ? (
                        <>
                           <FacebookAuthButton isSignUp variant="full" bold={facebookLeads} />
                           {orDivider}
                        </>
                     ) : null}
                     {showCodeForm ? (
                        codeForm
                     ) : (
                        <button
                           type="button"
                           onClick={() => {
                              if (import.meta.env.PROD)
                                 posthog.capture('signup_use_code_tapped', {
                                    app: inApp.appName ?? 'browser',
                                    os: inApp.os,
                                    phone_first: phoneFirst
                                 });
                              setOpenedByTap(true);
                              setShowCodeForm(true);
                           }}
                           className="flex h-14 w-full max-w-[400px] items-center justify-center rounded-2xl border-2 border-[#6010D2] text-base font-semibold tracking-[-0.02em] text-[#6010D2] transition-opacity hover:opacity-95 dark:border-[#C084FC] dark:text-[#C084FC]"
                        >
                           {useCodeLabel}
                        </button>
                     )}
                     {/* Google and Telegram can't sign in inside Facebook/Messenger: left out there. */}
                     {facebookInApp ? null : (
                        <>
                           {orDivider}
                           <SocialAuthButtons
                              isSignUp
                              hideFacebook
                              philippines={phoneFirst}
                              onGoogleSuccess={handleGoogleAuth}
                              onGoogleError={handleOAuthError}
                              onTelegramAuth={handleTelegramAuth}
                           />
                        </>
                     )}
                     <div className="mb-4" />
                  </>
               ) : (
                  <>
                     <SocialAuthButtons
                        isSignUp
                        onGoogleSuccess={handleGoogleAuth}
                        onGoogleError={handleOAuthError}
                        onTelegramAuth={handleTelegramAuth}
                     />
                     {orDivider}
                     {codeForm}
                     <div className="mb-4" />
                  </>
               )}
               <p className="mt-2 text-center text-base text-[#4D4359] tracking-[-0.02em]">
                  Already have an account?{' '}
                  <Link to="/sign-in" className="font-semibold hover:underline" style={{ color: LINK_PURPLE }}>
                     Log In
                  </Link>
               </p>
               {facebookInApp ? null : (
                  <Link
                     to="/request-board?tour=1"
                     className="mt-4 text-center text-base font-semibold tracking-[-0.02em] text-[#8336F0] hover:underline"
                  >
                     Take a tour first
                  </Link>
               )}
               {onInviteCode ? (
                  <button
                     type="button"
                     onClick={onInviteCode}
                     className="mt-2 min-h-11 px-3 text-center text-sm font-medium tracking-[-0.02em] text-[#70617F] underline underline-offset-4 hover:text-[#6010D2] dark:text-[#A89BB8]"
                  >
                     Have an invite code?
                  </button>
               ) : null}
            </div>

            <AuthFooter short={facebookInApp} />
         </div>
      </div>
   );
}
