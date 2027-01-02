import { useEffect, useMemo, useRef, useState } from 'react';

import posthog from 'posthog-js';
import { useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { DividerWithText, FacebookAuthButton, PasswordlessAuthForm, SocialAuthButtons, useFacebookPrimary } from '@/components/auth';

import { usePreKycGate } from '@/hooks/usePreKycGate';
import { getSignedInReturnPath } from '@/hooks/useSignedInRedirect';

import { rememberNextPath } from '@/lib/authNext';
import { buildAndroidIntentUrl, detectInAppBrowser, openInSafari, watchForFailedHandOff } from '@/lib/inAppBrowser';
import { carryTouch } from '@/lib/openInBrowserPrompt';
import type { RootState } from '@/store/store';

// moodeng.app/continue — "pick up where you left off". The Messenger bot links here after it confirms a
// borrower who signed up inside Facebook's / Messenger's browser (sendpulse-messenger-verify), and the home
// page links here when this browser is still signed in (public/landing/site.js). On iPhone, Messenger's
// browser is thrown away when they close it to paste their code, so this is their way back.
//   * Signed in here: straight on to their next step (same rule as /sign-in for signed-in people).
//   * Not signed in: this is a different browser from the one they started in (Messenger's vs Facebook's,
//     or Safari). On Android, Messenger opens the link in its own browser, which doesn't share Facebook's
//     sign-in: 30 Android devices landed here signed out in the 2 weeks to 2026-11-23. The page used to
//     say only "go back to where you started", behind a "Sign in here instead" link that hit the
//     open-in-Chrome prompt. One borrower tapped it, then the link again, and left. So the code sign-in
//     (mobile number first in the Philippines) is right here now, and it comes back here once signed in,
//     which sends them on to their next step. Guest accounts (email typed in Facebook, never confirmed)
//     can't sign in again, so "go back to the Facebook app" stays under the form.
//   * ?how=google|phone|email (the bot's "You're connected" link, which knows the account): lead with that way in and
//     no Facebook button. It used to lead with Facebook for everyone, and somebody whose account is with Google got a
//     second, empty account from it (2027-01-03). Google can't sign in inside Messenger, so there the button opens
//     Chrome, where they are usually still signed in.

const track = (event: string, properties: Record<string, unknown>) => {
   try {
      posthog.capture(event, properties);
   } catch {
      // Analytics unavailable — the page works the same.
   }
};

type KnownWay = 'google' | 'phone' | 'email';
const knownWay = (how: string | null): KnownWay | null => (how === 'google' || how === 'phone' || how === 'email' ? how : null);

// Their account is with Google, and this is Messenger's / Facebook's browser, where Google refuses to sign in.
function OpenInRealBrowser({ os, onTap, onFailed }: { os: 'ios' | 'android'; onTap: () => void; onFailed: () => void }) {
   const [failed, setFailed] = useState(false);
   const stopWatching = useRef<(() => void) | null>(null);
   useEffect(() => () => stopWatching.current?.(), []);

   const handleTap = () => {
      onTap();
      if (os === 'ios') openInSafari(carryTouch(window.location.href));
      stopWatching.current?.();
      stopWatching.current = watchForFailedHandOff(() => {
         setFailed(true);
         onFailed();
      });
   };
   const look =
      'flex min-h-[56px] w-full max-w-[400px] items-center justify-center rounded-2xl bg-[#6010D2] px-4 text-[17px] font-semibold text-white transition-opacity hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6010D2]';

   return (
      <div className="w-full">
         {os === 'android' ? (
            <a href={buildAndroidIntentUrl(carryTouch(window.location.href))} onClick={handleTap} className={look}>
               Open in Chrome
            </a>
         ) : (
            <button type="button" onClick={handleTap} className={look}>
               Open in Safari
            </button>
         )}
         {failed ? (
            <p role="status" className="mt-3 text-[16px] leading-[22px] text-[#594d65]">
               {os === 'android'
                  ? 'Nothing opened? Tap ⋮ at the top right, then “Open in Chrome”.'
                  : 'Nothing opened? Tap ••• at the top, then “Open in Browser”.'}
            </p>
         ) : null}
      </div>
   );
}

export default function ContinuePage() {
   const navigate = useNavigate();
   const [searchParams] = useSearchParams();
   const via = searchParams.get('via') ?? 'direct';
   const how = knownWay(searchParams.get('how'));
   const user = useSelector((state: RootState) => state.auth.user);
   const username = useSelector((state: RootState) => state.auth.username);
   const isAuthChecked = useSelector((state: RootState) => state.auth.isAuthChecked);
   const isLoading = useSelector((state: RootState) => state.auth.isLoading);
   const gate = usePreKycGate();
   const signedIn = Boolean(user?.id && username);
   const settled = isAuthChecked && !isLoading;
   const tracked = useRef(false);
   const formTouched = useRef(false);
   const inApp = useMemo(() => detectInAppBrowser(), []);
   // Facebook first: one tap back in for anyone whose account has Facebook (email/phone code below for the rest).
   const facebookPrimary = useFacebookPrimary() && !how;
   const googleElsewhere = how === 'google' && inApp.isInApp && (inApp.os === 'android' || inApp.os === 'ios');

   useEffect(() => {
      if (!settled || tracked.current) return;
      tracked.current = true;
      track('continue_opened', { signed_in: signedIn, via, how, in_app: inApp.isInApp, app: inApp.appName, os: inApp.os });
      // Signing in from the form below comes back here (the code screen reads it), then on to their step.
      if (!signedIn) rememberNextPath(`/continue?via=${encodeURIComponent(via)}${how ? `&how=${how}` : ''}`);
   }, [settled, signedIn, via, how, inApp]);

   useEffect(() => {
      if (!settled || !signedIn || gate.isLoading) return;
      let cancelled = false;
      // With the journey and pre-screening answers, so people on the pre-screening path go to /screen.
      void getSignedInReturnPath(user, gate.isGated, gate.v2, gate.prescreen)
         .catch(() => '/request-board')
         .then((path) => {
            if (!cancelled) navigate(path, { replace: true });
         });
      return () => {
         cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [settled, signedIn, gate.isLoading, gate.isGated, user?.id, navigate]);

   if (!settled || signedIn) {
      return (
         <div className="flex min-h-screen items-center justify-center bg-white dark:bg-[#08040f]">
            <img alt="" className="h-24 w-auto animate-pulse" src="/hippos/connect/hello.webp" width={366} height={480} />
         </div>
      );
   }

   return (
      <div className="connect-ui flex min-h-screen items-start justify-center bg-gradient-to-b from-[#fbfafd] to-white px-4 pt-10 dark:from-[#08040f] dark:via-[#12091f] dark:to-[#08040f]">
         <div className="flex w-full max-w-[400px] flex-col items-center gap-4 text-center">
            <img alt="" className="h-28 w-auto" src="/hippos/connect/approved.webp" width={355} height={480} />
            <h1 className="text-[24px] font-extrabold leading-[30px] text-[#26143f]">
               {how === 'google' ? 'Your account is with Google' : 'Sign in to continue'}
            </h1>
            <p className="text-[16px] leading-[22px] text-[#594d65]">
               {googleElsewhere
                  ? inApp.os === 'ios'
                     ? 'Google doesn\u2019t work in this browser. Open Moodeng in Safari to continue.'
                     : 'Google doesn\u2019t work in this browser. Open Moodeng in Chrome to continue.'
                  : how === 'google'
                    ? 'Tap the Google button to continue.'
                    : how === 'phone'
                      ? 'Your account is the one with your phone number.'
                      : how === 'email'
                        ? 'Your account is the one with your email.'
                        : facebookPrimary
                          ? 'Signed up with Facebook? Tap it below. Otherwise use your number or email and we\u2019ll send you a code.'
                          : 'Use the number or email you signed up with. We\u2019ll send you a code.'}
            </p>
            {how === 'google' ? (
               <>
                  {googleElsewhere ? (
                     <OpenInRealBrowser
                        os={inApp.os === 'ios' ? 'ios' : 'android'}
                        onTap={() => track('continue_open_browser_tapped', { via, os: inApp.os, app: inApp.appName })}
                        onFailed={() => track('continue_open_browser_failed', { via, os: inApp.os, app: inApp.appName })}
                     />
                  ) : (
                     <SocialAuthButtons isSignUp={false} onTelegramAuth={() => {}} onlyGoogle />
                  )}
                  <DividerWithText text="OR" lineColor="#9285A0" textColor="#877897" />
               </>
            ) : null}
            {facebookPrimary ? (
               <>
                  <div className="flex w-full justify-center">
                     <FacebookAuthButton isSignUp={false} variant="full" />
                  </div>
                  <DividerWithText text="OR" lineColor="#9285A0" textColor="#877897" />
               </>
            ) : null}
            <div
               className="flex w-full justify-center"
               onFocusCapture={() => {
                  if (formTouched.current) return;
                  formTouched.current = true;
                  track('continue_sign_in_tapped', { via, inline: true });
               }}
            >
               <PasswordlessAuthForm
                  inApp={inApp}
                  mode="signin"
                  initialChannel={how === 'phone' ? 'sms' : how === 'google' || how === 'email' ? 'email' : undefined}
               />
            </div>
            {how === 'google' ? null : (
               <p className="mt-2 text-[15px] leading-[21px] text-[#877897]">
                  Started in the <b>Facebook</b> app? You can also just go back there: it&apos;s already updated.
               </p>
            )}
         </div>
      </div>
   );
}
