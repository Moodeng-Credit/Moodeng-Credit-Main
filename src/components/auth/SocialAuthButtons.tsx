import { useEffect, useMemo, useRef, useState } from 'react';

import posthog from 'posthog-js';

import LineLoginButton from '@/components/LineLoginButton';
import TikTokLoginButton from '@/components/TikTokLoginButton';

import { getAuthRedirectUrl } from '@/lib/authRedirect';
import { isFacebookLoginEnabled, isFacebookPrimaryHere } from '@/lib/facebookAuth';
import { buildAndroidIntentUrl, detectInAppBrowser, isFacebookInApp, openInSafari, watchForFailedHandOff } from '@/lib/inAppBrowser';
import { getLastUsedAuth, setLastUsedAuth } from '@/lib/lastUsedAuth';
import { carryTouch } from '@/lib/openInBrowserPrompt';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { isTikTokButtonVisible } from '@/lib/tiktokAuth';

import LastUsedBadge from './LastUsedBadge';
import TelegramLoginTile from './TelegramLoginTile';

interface SocialAuthButtonsProps {
   isSignUp: boolean;
   onGoogleSuccess?: (credential: string) => void;
   onGoogleError?: () => void;
   onTelegramAuth: (authData: Record<string, string>) => void;
   /** The page already shows the big Facebook button elsewhere (sign-up puts it above email). */
   hideFacebook?: boolean;
   /**
    * Philippines (+63 page): Google is the only extra tile on sign-up (Telegram stays on sign-in for the few
    * who signed up with it; LINE and TikTok go — 2 and 1 accounts ever, 2026-11-24).
    */
   philippines?: boolean;
   /** Sign-in's short look: the small tiles sit centered under the Facebook button / number box. */
   centered?: boolean;
   /** Their account is known to be with Google: one full Google button and nothing else. Not for in-app browsers. */
   onlyGoogle?: boolean;
}

const btnBase =
   'w-full min-w-0 flex flex-row justify-center items-center gap-2.5 px-4 py-1.5 min-h-[56px] rounded-xl transition-opacity hover:opacity-95 cursor-pointer overflow-hidden';

const FacebookLogo = ({ size = 30, color = '#1877F2' }: { size?: number; color?: string }) => (
   <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
      <path
         fill={color}
         d="M24 12c0-6.627-5.373-12-12-12S0 5.373 0 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078V12h3.047V9.356c0-3.007 1.792-4.668 4.533-4.668 1.312 0 2.686.234 2.686.234v2.953H15.83c-1.491 0-1.956.925-1.956 1.874V12h3.328l-.532 3.469h-2.796v8.385C19.612 22.954 24 17.99 24 12z"
      />
   </svg>
);

const GoogleLogo = () => (
   <svg width="20" height="20" viewBox="0 0 24 24" className="shrink-0">
      <path
         fill="#4285F4"
         d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
         fill="#34A853"
         d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
         fill="#FBBC05"
         d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
         fill="#EA4335"
         d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
   </svg>
);

/** True inside TikTok's own browser (once TikTok login is on): sign-up there is TikTok only. */
export function useTikTokPrimary(): boolean {
   return useMemo(() => detectInAppBrowser().appName === 'TikTok' && isTikTokButtonVisible(), []);
}

/** True when "Continue with Facebook" is the main button on this page (normal browsers + Facebook/Messenger/Instagram). */
export function useFacebookPrimary(): boolean {
   return useMemo(() => isFacebookPrimaryHere(detectInAppBrowser()), []);
}

/**
 * Facebook login through Supabase Auth's Facebook provider (OAuth redirect, returns via /auth/confirm).
 * 'full' is the main button (normal browsers + Facebook/Messenger/Instagram, see isFacebookPrimaryHere);
 * 'tile' is the small square next to Telegram/LINE inside other apps' browsers.
 */
export function FacebookAuthButton({ isSignUp, variant, bold = false }: { isSignUp: boolean; variant: 'full' | 'tile'; bold?: boolean }) {
   const [isLoading, setIsLoading] = useState(false);
   const [error, setError] = useState('');
   const lastUsed = useMemo(() => getLastUsedAuth(), []);
   const label = 'Continue with Facebook';
   const failMessage = isSignUp
      ? 'Facebook sign-up could not start. Please try again or use email.'
      : 'Facebook sign-in could not start. Please try again or use email.';

   const handleClick = async () => {
      if (isLoading) return;
      setError('');

      if (!isSupabaseBrowserConfigured()) {
         setError('Facebook sign-in is not configured in this local app. Ask for the .env.keys file, then restart the dev server.');
         return;
      }

      setIsLoading(true);
      if (import.meta.env.PROD) {
         const inApp = detectInAppBrowser();
         posthog.capture('facebook_login_tapped', { app: inApp.appName ?? 'browser', os: inApp.os, sign_up: isSignUp, variant });
      }
      try {
         // Recorded before the redirect: the return goes through /auth/confirm, which can't tell which tile was tapped.
         setLastUsedAuth('facebook');
         const { error: oauthError } = await getSupabaseBrowserClient().auth.signInWithOAuth({
            provider: 'facebook',
            options: { redirectTo: getAuthRedirectUrl(), scopes: 'email,public_profile' }
         });
         if (oauthError) {
            console.error('[SocialAuthButtons] Facebook OAuth error:', oauthError.message);
            setError(oauthError.message || failMessage);
            setIsLoading(false);
         }
         // On success the browser redirects to Facebook — leave the loading state on
      } catch (err) {
         console.error('[SocialAuthButtons] Facebook OAuth exception:', err);
         setError(err instanceof Error ? err.message : failMessage);
         setIsLoading(false);
      }
   };

   const errorLine = error ? <p className="mt-2 text-sm font-medium leading-5 text-[#B91C1C]">{error}</p> : null;

   if (variant === 'tile') {
      return (
         <div className="relative">
            <button
               type="button"
               onClick={handleClick}
               disabled={isLoading}
               aria-label={label}
               title={label}
               className={`flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#B5ACBE] bg-[#FDFCFD] shadow-[0px_2px_4px_rgba(27,28,29,0.04)] transition-opacity hover:opacity-95 dark:border-[#40354F] dark:bg-[#17121F] ${
                  isLoading ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
               }`}
            >
               <FacebookLogo />
            </button>
            {lastUsed === 'facebook' && <LastUsedBadge size="sm" className="-top-2 left-1/2 -translate-x-1/2" />}
            {error ? <p className="absolute left-0 top-full mt-1 w-64 text-xs font-medium leading-4 text-[#B91C1C]">{error}</p> : null}
         </div>
      );
   }

   return (
      <div className="relative w-full max-w-[400px]">
         <button
            type="button"
            onClick={handleClick}
            disabled={isLoading}
            className={`${bold ? btnBase.replace('rounded-xl', 'rounded-2xl') : btnBase} font-semibold shadow-[0px_2px_4px_rgba(27,28,29,0.04)] ${
               bold
                  ? 'border border-[#1877F2] bg-[#1877F2]'
                  : 'border border-[#B5ACBE] bg-[#FDFCFD] dark:border-[#40354F] dark:bg-[#17121F]'
            } ${isLoading ? 'opacity-60 cursor-not-allowed' : ''}`}
         >
            {/* White with the blue "f" where a purple Sign In button sits below (George, 2026-11-24: a full blue
                button fought it). Solid Facebook blue (bold) where the form under it is quiet, so Facebook is
                the one obvious choice: Philippines +63 page and Facebook/Messenger (facebookLeadsCodeLayout). */}
            <FacebookLogo size={24} color={bold ? '#FFFFFF' : '#1877F2'} />
            <span
               className={`min-w-0 text-center leading-tight tracking-[-0.02em] ${bold ? 'text-[17px] font-bold text-white' : 'text-base font-semibold text-[#141218] dark:text-[#F8F4FF]'}`}
               style={{ fontFamily: 'SF Pro Display, sans-serif' }}
            >
               {isLoading ? 'Opening Facebook...' : label}
            </span>
         </button>
         {lastUsed === 'facebook' && <LastUsedBadge className="-top-2 right-3" />}
         {/* Filipino borrowers fear lending apps that shame them to their contacts: answer it before the tap. */}
         <p className="mt-2 text-center text-[13px] leading-5 text-[#70617F] dark:text-[#A89BB8]">We never post or message your friends.</p>
         {errorLine}
      </div>
   );
}

export function SocialAuthButtons({
   isSignUp,
   hideFacebook = false,
   philippines = false,
   centered = false,
   onlyGoogle = false
}: SocialAuthButtonsProps) {
   const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
   const [isGoogleLoading, setIsGoogleLoading] = useState(false);
   const [googleError, setGoogleError] = useState('');
   const lastUsed = useMemo(() => getLastUsedAuth(), []);
   // Google refuses to sign in inside an app's built-in browser (Facebook, Messenger, Instagram…):
   // 6 people tapped "Sign up with Google" inside Facebook on 2026-10-13/14 and none got through.
   // There the button hands off to Chrome (Android) or Safari (iPhone) instead, and says so.
   const inApp = useMemo(() => detectInAppBrowser(), []);
   const [handOffSteps, setHandOffSteps] = useState(false);
   const stopWatchingRef = useRef<(() => void) | null>(null);
   const googleInApp = inApp.isInApp && (inApp.os === 'android' || inApp.os === 'ios');
   // Facebook/Messenger: only 9 of 76 visitors got in (Sep–Oct 2026), while email + code did work there.
   // So Google isn't a button at all — just a small "open in Chrome" line under the other options.
   const googleAsLine = googleInApp && isFacebookInApp(inApp);
   const handOffBrowser = inApp.os === 'ios' ? 'Safari' : 'Chrome';
   const facebookEnabled = useMemo(() => isFacebookLoginEnabled(), []);
   const facebookPrimary = useMemo(() => isFacebookPrimaryHere(inApp), [inApp]);
   // Facebook first: where Facebook leads, Google is a small tile under it instead of a full-width button.
   const googleAsTile = facebookPrimary && !googleInApp && !onlyGoogle;
   // TikTok's own browser: the person is already signed in to TikTok, so its tile stays (Telegram/LINE don't).
   const tiktokInApp = useTikTokPrimary();

   const googleLabel = googleInApp
      ? `Google: open in ${inApp.os === 'ios' ? 'Safari' : 'Chrome'}`
      : isSignUp
        ? 'Sign Up with Google'
        : 'Sign In with Google';
   // Facebook stays hidden until it is switched on (VITE_FACEBOOK_LOGIN_ENABLED): no grayed "Soon" tile.

   useEffect(
      () => () => {
         stopWatchingRef.current?.();
      },
      []
   );

   const trackInAppGoogle = (event: string) => {
      if (!import.meta.env.PROD) return;
      posthog.capture(event, { app: inApp.appName ?? 'unknown', os: inApp.os, page: window.location.pathname, sign_up: isSignUp });
   };

   // Android: the button is a real intent:// link (tapped links get through Facebook's browser more
   // often than scripted ones). iPhone: try Safari's scheme. Either way, if we're still here 1.5s
   // later, show the manual steps under the button.
   const handleGoogleInApp = () => {
      trackInAppGoogle('inapp_google_tapped');
      if (inApp.os === 'ios') openInSafari(carryTouch(window.location.href), inApp);
      stopWatchingRef.current?.();
      stopWatchingRef.current = watchForFailedHandOff(() => {
         setHandOffSteps(true);
         trackInAppGoogle('inapp_google_handoff_failed');
      });
   };
   const hasGoogleClientId = typeof clientId === 'string' && clientId.trim().length > 0 && !clientId.startsWith('encrypted:');

   const handleGoogleClick = async () => {
      if (isGoogleLoading) return;
      setGoogleError('');

      if (!hasGoogleClientId || !isSupabaseBrowserConfigured()) {
         setGoogleError('Google sign-up is not configured in this local app. Ask for the .env.keys file, then restart the dev server.');
         return;
      }

      setIsGoogleLoading(true);
      try {
         const supabase = getSupabaseBrowserClient();
         const redirectTo = getAuthRedirectUrl();

         // Record the provider before we redirect away — the OAuth redirect flow returns
         // through AuthInitializer, which has no way to know which tile was tapped. Best-effort.
         setLastUsedAuth('google');

         const { error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo }
         });
         if (error) {
            console.error('[SocialAuthButtons] Google OAuth error:', error.message);
            setGoogleError(error.message || 'Google sign-up could not start. Please try again.');
            setIsGoogleLoading(false);
         }
         // If successful, the browser redirects — no need to reset loading state
      } catch (err) {
         console.error('[SocialAuthButtons] Google OAuth exception:', err);
         setGoogleError(err instanceof Error ? err.message : 'Google sign-up could not start. Please try again.');
         setIsGoogleLoading(false);
      }
   };

   return (
      <div className="flex w-full max-w-[400px] min-w-0 flex-col gap-4">
         {/* Facebook first: one person rarely has two Facebook accounts (anyone can make a new Gmail) */}
         {facebookPrimary && !hideFacebook && !onlyGoogle ? <FacebookAuthButton isSignUp={isSignUp} variant="full" /> : null}

         {/* Google inside an app's browser: hand off to Chrome/Safari, where Google sign-in works */}
         {clientId && googleInApp && !googleAsLine ? (
            <div className="w-full">
               <a
                  href={inApp.os === 'android' ? buildAndroidIntentUrl(carryTouch(window.location.href)) : undefined}
                  role={inApp.os === 'android' ? undefined : 'button'}
                  onClick={handleGoogleInApp}
                  className={`${btnBase} border border-[#B5ACBE] bg-[#FDFCFD] shadow-[0px_2px_4px_rgba(27,28,29,0.04)] dark:border-[#40354F] dark:bg-[#17121F]`}
               >
                  <GoogleLogo />
                  <span
                     className="min-w-0 text-center leading-tight text-base font-medium tracking-[-0.02em] text-[#141218] dark:text-[#F8F4FF]"
                     style={{ fontFamily: 'SF Pro Display, sans-serif' }}
                  >
                     {googleLabel}
                  </span>
               </a>
               <p className="mt-2 text-sm leading-5 text-[#5b5470] dark:text-[#B5ACBE]">
                  {handOffSteps ? (
                     inApp.os === 'ios' ? (
                        <>
                           Tap <b>•••</b> at the top, choose <b data-i18n-skip="">Open in Browser</b>, then tap Google there. Or use email
                           below.
                        </>
                     ) : (
                        <>
                           Tap <b>⋮</b> at the top right, choose <b data-i18n-skip="">Open in Chrome</b>, then tap Google there. Or use
                           email below.
                        </>
                     )
                  ) : (
                     <>
                        {`Google sign-in doesn't work inside ${inApp.appName ?? 'this app'}.`}{' '}
                        {facebookPrimary
                           ? 'Facebook and email work here.'
                           : tiktokInApp
                             ? 'TikTok and email work here.'
                             : 'Email works here.'}
                     </>
                  )}
               </p>
            </div>
         ) : null}

         {/* Google: uses Supabase OAuth redirect flow */}
         {clientId && !googleInApp && !googleAsTile && (
            <div className="relative w-full">
               <button
                  type="button"
                  onClick={handleGoogleClick}
                  disabled={isGoogleLoading}
                  className={`${btnBase} border border-[#B5ACBE] bg-[#FDFCFD] shadow-[0px_2px_4px_rgba(27,28,29,0.04)] dark:border-[#40354F] dark:bg-[#17121F] ${
                     isGoogleLoading ? 'opacity-60 cursor-not-allowed' : ''
                  }`}
               >
                  <GoogleLogo />
                  <span
                     className="min-w-0 text-center leading-tight text-base font-medium tracking-[-0.02em] text-[#141218] dark:text-[#F8F4FF]"
                     style={{ fontFamily: 'SF Pro Display, sans-serif' }}
                  >
                     {isGoogleLoading ? 'Redirecting...' : googleLabel}
                  </span>
               </button>
               {lastUsed === 'google' && <LastUsedBadge className="-top-2 right-3" />}
            </div>
         )}
         {googleError ? <p className="text-sm font-medium leading-5 text-[#B91C1C]">{googleError}</p> : null}

         {/* Secondary providers as small logo-square tiles, left-aligned under the Google button. Not inside
             an app's browser (Facebook, Messenger, Instagram…): there it's phone or email only, and the
             form says "Signed up with Telegram or LINE? Open in Chrome" (George, 2026-10-15).
             Exception: inside TikTok's browser the TikTok tile still shows, on its own. */}
         <div
            className={
               onlyGoogle || (inApp.isInApp && !tiktokInApp)
                  ? 'hidden'
                  : `flex w-full min-w-0 items-center gap-3 ${centered ? 'justify-center' : 'justify-start'}`
            }
         >
            {/* Google as a small tile when Facebook leads */}
            {clientId && googleAsTile ? (
               <div className="relative">
                  <button
                     type="button"
                     onClick={handleGoogleClick}
                     disabled={isGoogleLoading}
                     aria-label={googleLabel}
                     title={googleLabel}
                     className={`flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#B5ACBE] bg-[#FDFCFD] shadow-[0px_2px_4px_rgba(27,28,29,0.04)] transition-opacity hover:opacity-95 dark:border-[#40354F] dark:bg-[#17121F] ${
                        isGoogleLoading ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                     }`}
                  >
                     <GoogleLogo />
                  </button>
                  {lastUsed === 'google' && <LastUsedBadge size="sm" className="-top-2 left-1/2 -translate-x-1/2" />}
               </div>
            ) : null}

            {inApp.isInApp ? null : (
               <>
                  {/* Telegram: plain icon tile that redirects to Telegram OAuth (no embedded widget). Not on the
                      Philippines sign-up (Indonesia signs up with Telegram at /id). */}
                  {philippines && isSignUp ? null : (
                     <div className="relative empty:hidden">
                        <TelegramLoginTile />
                        {lastUsed === 'telegram' && <LastUsedBadge size="sm" className="-top-2 left-1/2 -translate-x-1/2" />}
                     </div>
                  )}

                  {/* LINE: sign-in only, for the 2 accounts made with it (none since Oct 2026); not in the Philippines.
                      Redirects to LINE Login OAuth, handled by the line-login edge fn. */}
                  {isSignUp || philippines ? null : (
                     <div className="relative empty:hidden">
                        <LineLoginButton isSignUp={isSignUp} iconOnly />
                        {lastUsed === 'line' && <LastUsedBadge size="sm" className="-top-2 left-1/2 -translate-x-1/2" />}
                     </div>
                  )}
               </>
            )}

            {/* TikTok: redirects to TikTok Login Kit, handled by the tiktok-login edge fn (hidden until the app is approved / ?tiktok=1).
                Philippines page: only inside TikTok's own browser. */}
            {philippines && !tiktokInApp ? null : (
               <div className="relative empty:hidden">
                  <TikTokLoginButton isSignUp={isSignUp} iconOnly />
                  {lastUsed === 'tiktok' && <LastUsedBadge size="sm" className="-top-2 left-1/2 -translate-x-1/2" />}
               </div>
            )}

            {/* Facebook: a small tile only inside other apps' browsers (the big button above everywhere else) */}
            {facebookEnabled && !facebookPrimary ? <FacebookAuthButton isSignUp={isSignUp} variant="tile" /> : null}
         </div>

         {/* Google inside Facebook/Messenger: a small line, not a button (email above is the way in) */}
         {clientId && googleAsLine ? (
            <p className="text-sm leading-5 text-[#5b5470] dark:text-[#B5ACBE]">
               {handOffSteps ? (
                  inApp.os === 'ios' ? (
                     <>
                        For Google, tap <b>•••</b> at the top, choose <b data-i18n-skip="">Open in Browser</b>, then tap Google there.
                     </>
                  ) : (
                     <>
                        For Google, tap <b>⋮</b> at the top right, choose <b data-i18n-skip="">Open in Chrome</b>, then tap Google there.
                     </>
                  )
               ) : (
                  <>
                     {`Google sign-in works in ${handOffBrowser}, not inside ${inApp.appName}.`}{' '}
                     {inApp.os === 'android' ? (
                        <a
                           href={buildAndroidIntentUrl(carryTouch(window.location.href))}
                           onClick={handleGoogleInApp}
                           className="font-semibold text-[#8336F0] underline underline-offset-2"
                        >
                           Open in Chrome
                        </a>
                     ) : (
                        <button
                           type="button"
                           onClick={handleGoogleInApp}
                           className="font-semibold text-[#8336F0] underline underline-offset-2"
                        >
                           Open in Safari
                        </button>
                     )}
                  </>
               )}
            </p>
         ) : null}
      </div>
   );
}
