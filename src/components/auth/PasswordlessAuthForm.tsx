import { type ChangeEvent, type FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { ArrowRight, ChevronDown, LoaderCircle } from 'lucide-react';
import posthog from 'posthog-js';
import { useDispatch } from 'react-redux';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { PhFlag } from '@/components/auth/PhFlag';

import { useResendCooldown } from '@/hooks/useResendCooldown';

import { codePage, PENDING_VERIFICATION_EMAIL_KEY, SIGNUP_RESEND_STORAGE_KEY, SMS_RESEND_STORAGE_KEY } from '@/lib/authPaths';
import { isFacebookPrimaryHere } from '@/lib/facebookAuth';
import { buildAndroidIntentUrl, type InAppBrowserInfo, isFacebookInApp, openInSafari, setInAppNoticeHidden } from '@/lib/inAppBrowser';
import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';
import { getLastUsedAuth } from '@/lib/lastUsedAuth';
import { MESSENGER_SIGNIN_OFFER, MESSENGER_SIGNIN_PATH, useMessengerSigninOn } from '@/lib/messengerSignin';
import { describeOtpError } from '@/lib/otpErrors';
import { savePendingCode } from '@/lib/pendingCode';
import {
   areSmsCodesOn,
   checkPhPhone,
   isSmsLoginEnabled,
   isSmsSignupEnabled,
   phNetwork,
   SIGNUP_NEEDS_EMAIL_MESSAGE,
   SMS_NON_PH_MESSAGE
} from '@/lib/phoneAuth';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { GuestEmailTakenError, type OtpChannel, type OtpMode, requestOtpCode, startGuestSignup } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';

type Props = {
   mode: OtpMode;
   inApp: InAppBrowserInfo;
   initialEmail?: string;
   /** Start in this mode (e.g. the sign-in page's "Text me a code" button). */
   initialChannel?: OtpChannel;
   /** A number already typed elsewhere (the sign-in page's email box): opens on phone with it. */
   initialPhone?: string;
   /** Sign-in only: show "Use password instead" for people who set a password. */
   onUsePassword?: () => void;
   /** Outlined (not solid purple) submit: a bold Facebook button above is the main choice. */
   quietSubmit?: boolean;
   /**
    * Sign-in's short look (George, 2026-11-25): no label or helper line, the phone box sends with an arrow
    * inside it and shows "Globe ✓" / "DITO ✓" in the box. Warnings and errors still show below.
    */
   compact?: boolean;
   /** Told which box shows (phone or email), on mount and on every switch. */
   onChannelChange?: (channel: OtpChannel) => void;
   /** Just opened by their tap: the keyboard comes up with it. */
   focusOnOpen?: boolean;
};

// Same screen a brand-new account lands on after verifying a code.
const GUEST_CREATED_PATH = '/auth-success?type=created&new=1';

const inAppName = (inApp: InAppBrowserInfo) => (inApp.isInApp ? (inApp.appName ?? 'unknown') : null);

// Typing a letter or "@" means an email; digits (or +) mean a phone number.
const looksLikeEmail = (value: string) => /[a-z@]/i.test(value);
const looksLikePhone = (value: string) => /^\s*\+?[\d\s\-().]+$/.test(value) && /\d/.test(value);

/** Phone or email to start with: the way they logged in last time, else phone for visitors in the Philippines. */
export function pickInitialChannel(options: {
   smsEnabled: boolean;
   initialChannel?: OtpChannel;
   initialEmail?: string;
   method?: string | null;
   lastUsed?: string | null;
   inPhilippines: boolean;
}): OtpChannel {
   if (!options.smsEnabled || options.initialEmail) return 'email';
   if (options.initialChannel) return options.initialChannel;
   if (options.method === 'phone') return 'sms';
   if (options.method === 'email') return 'email';
   if (options.lastUsed === 'phone') return 'sms';
   if (options.lastUsed === 'email' || options.lastUsed === 'google') return 'email';
   return options.inPhilippines ? 'sms' : 'email';
}

/**
 * One way in for sign-up and sign-in: one field that takes a Philippine mobile number (SMS code)
 * or an email (email code). The pill on the left shows which ("🇵🇭 +63 ▾" / "✉️ ▾") and switches
 * it; typing a letter or "@" switches to email, digits to phone. Sign-up creates the account;
 * sign-in never does. The code screen is /auth/verify-code.
 */
export function PasswordlessAuthForm({
   mode,
   inApp,
   initialEmail = '',
   initialChannel,
   initialPhone = '',
   onUsePassword,
   quietSubmit = false,
   compact = false,
   onChannelChange,
   focusOnOpen = false
}: Props) {
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();
   const [searchParams] = useSearchParams();
   // Sign-up never offers a phone number (phoneAuth.ts, SMS_SIGNUP_ON); sign-in does, as before.
   const smsSignup = useMemo(() => isSmsSignupEnabled(), []);
   const smsEnabled = useMemo(() => (mode === 'signup' ? smsSignup : isSmsLoginEnabled()), [mode, smsSignup]);
   // No text codes (phoneAuth.ts, SMS_CODES_ON): a number typed to log in goes on to the link on Messenger.
   const smsCodes = useMemo(() => areSmsCodesOn(), []);
   const [channel, setChannel] = useState<OtpChannel>(() =>
      pickInitialChannel({
         smsEnabled,
         initialChannel: initialPhone ? 'sms' : initialChannel,
         initialEmail,
         method: searchParams.get('method'),
         lastUsed: getLastUsedAuth(),
         inPhilippines: isLikelyPhilippines()
      })
   );
   const [value, setValue] = useState(initialEmail || initialPhone);
   const [error, setError] = useState<string | null>(null);
   const [notice, setNotice] = useState<string | null>(null);
   const [noAccount, setNoAccount] = useState(false);
   // The number a sign-in text could not be sent to: offered a link on Messenger instead (lib/messengerSignin).
   const [messengerLinkPhone, setMessengerLinkPhone] = useState<string | null>(null);
   const messengerSigninOn = useMessengerSigninOn();
   const [isSending, setIsSending] = useState(false);
   // After "Philippine numbers only", typing digits must not flip straight back to phone.
   const [stayOnEmail, setStayOnEmail] = useState(false);
   const inputRef = useRef<HTMLInputElement>(null);
   const emailCooldown = useResendCooldown(SIGNUP_RESEND_STORAGE_KEY);
   const smsCooldown = useResendCooldown(SMS_RESEND_STORAGE_KEY);
   const facebookInApp = isFacebookInApp(inApp);
   const isSms = channel === 'sms';
   // Email-first sign-up (guest account, no code until after Facebook) — in-app browsers only,
   // behind the guest_signup_enabled setting. Not where "Continue with Facebook" leads (Facebook/Messenger/
   // Instagram since 2026-11-24): 0 of 24 guests made in Nov were approved and guests can't sign in again
   // outside Facebook, so there the email box sends a real code instead. The Facebook kill switch brings guests back.
   const [guestSignupEnabled, setGuestSignupEnabled] = useState(false);
   const [emailTaken, setEmailTaken] = useState(false);
   // UniSMS's shared sender can't text Smart, TNT or Sun numbers, so a Smart-looking prefix goes
   // straight to "use email". A number that moved off Smart is rare; email works for them too.
   const phoneCheck = isSms ? checkPhPhone(value) : null;
   // The network only matters for a text: the Messenger link reaches every number.
   const network = smsCodes && phoneCheck?.kind === 'ok' ? phNetwork(phoneCheck.e164) : null;
   const smartBlocked = network === 'smart';
   const networkOk = network === 'globe' || network === 'dito';
   // Compact box: the send button is an arrow inside it, for phone and email alike (Smart numbers get
   // "Log in with email" instead). Purple once what's typed can be sent.
   const compactArrow = compact && !smartBlocked;
   // The line under the box (otp-help) is left out in the compact box, except to say a Smart number can't get a text.
   const showsHelp = !compactArrow;
   const readyToSend = isSms ? phoneCheck?.kind === 'ok' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
   // "Use phone number instead" is for the Philippines (SMS codes are PH-only): left off the compact email box elsewhere.
   const offerSwitch = smsEnabled && !smartBlocked && (!compact || isSms || isLikelyPhilippines());
   useEffect(() => {
      onChannelChange?.(channel);
   }, [channel, onChannelChange]);
   useEffect(() => {
      if (mode !== 'signup' || !inApp.isInApp || isFacebookPrimaryHere(inApp)) return;
      let cancelled = false;
      void Promise.resolve(getSupabaseBrowserClient().rpc('get_guest_signup_enabled'))
         .then(({ data }) => {
            if (!cancelled) setGuestSignupEnabled(data === true);
         })
         .catch(() => undefined);
      return () => {
         cancelled = true;
      };
   }, [mode, inApp.isInApp]);

   useLayoutEffect(() => {
      if (focusOnOpen) inputRef.current?.focus();
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once, inside the tap that opened it (iPhones need that)
   }, []);

   // Carried over from the sign-in page's email box mid-typing: keep the keyboard up where they were.
   useEffect(() => {
      if (!initialPhone) return;
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   // The "Open Moodeng in your browser" banner says Google doesn't work here, which reads as if
   // nothing works here. This form does, so the banner stays hidden on it.
   useEffect(() => {
      if (!inApp.isInApp) return;
      setInAppNoticeHidden(true);
      return () => setInAppNoticeHidden(false);
   }, [inApp.isInApp]);

   const switchTo = (next: OtpChannel, options: { keepValue?: boolean; message?: string | null; focus?: boolean } = {}) => {
      setChannel(next);
      if (!options.keepValue) setValue('');
      setNotice(options.message ?? null);
      setError(null);
      setNoAccount(false);
      if (next === 'sms') setStayOnEmail(false);
      if (options.focus !== false) window.requestAnimationFrame(() => inputRef.current?.focus());
   };

   const redirectNonPh = (source: 'input' | 'hook') => {
      if (import.meta.env.PROD) posthog.capture('sms_non_ph_redirected', { source, mode, in_app_browser: inAppName(inApp) });
      setStayOnEmail(true);
      switchTo('email', { message: SMS_NON_PH_MESSAGE });
   };

   const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value;
      setError(null);
      setNotice(null);
      setNoAccount(false);
      setMessengerLinkPhone(null);
      if (isSms) {
         if (looksLikeEmail(next)) {
            switchTo('email', { keepValue: true });
            setValue(next);
            return;
         }
         if (checkPhPhone(next).kind === 'non_ph') {
            redirectNonPh('input');
            return;
         }
      } else if (smsEnabled && !stayOnEmail && looksLikePhone(next)) {
         switchTo('sms', { keepValue: true });
         setValue(next);
         if (checkPhPhone(next).kind === 'non_ph') redirectNonPh('input');
         return;
      }
      setValue(next);
   };

   const trackRequested = (sentChannel: OtpChannel, target: string) => {
      if (!import.meta.env.PROD) return;
      const capture = (newUser: boolean | null) =>
         posthog.capture('otp_requested', { channel: sentChannel, new_user: newUser, mode, in_app_browser: inAppName(inApp) });
      if (sentChannel === 'sms') {
         // Unknown until the code is verified (no phone lookup from the browser).
         capture(null);
         return;
      }
      void Promise.resolve(getSupabaseBrowserClient().rpc('email_exists', { p_email: target }))
         .then(({ data, error: rpcError }) => capture(rpcError ? null : !data))
         .catch(() => capture(null));
   };

   // One code at a time, from the tap itself: a second text makes the first code useless.
   const sending = useRef(false);
   const send = async (requestMode: OtpMode) => {
      if (sending.current) return;
      sending.current = true;
      try {
         await sendCode(requestMode);
      } finally {
         sending.current = false;
      }
   };
   const sendCode = async (requestMode: OtpMode) => {
      setError(null);
      setNotice(null);
      setNoAccount(false);

      if (isSms) {
         // "Create account" on the sign-in page with a number in the box: new accounts start on the sign-up page.
         if (requestMode === 'signup' && !smsSignup) {
            navigate('/sign-up');
            return;
         }
         const check = checkPhPhone(value);
         if (check.kind === 'non_ph') {
            redirectNonPh('input');
            return;
         }
         if (check.kind !== 'ok') {
            setError('Enter a Philippine mobile number, like 0917 123 4567.');
            return;
         }
         if (!smsCodes) {
            navigate(MESSENGER_SIGNIN_PATH, { state: { phone: check.e164, ask: true } });
            return;
         }
         // Phone sign-up texts a code straight away (George, 2026-10-20): it lands on the same phone and
         // the keyboard offers it, so unlike an email code nobody has to leave Facebook.
         setIsSending(true);
         try {
            await dispatch(requestOtpCode({ channel: 'sms', phone: check.e164, mode: requestMode })).unwrap();
            smsCooldown.startCooldown();
            savePendingCode({ channel: 'sms', target: check.e164, mode: requestMode });
            trackRequested('sms', check.e164);
            const page = codePage({ phone: check.e164 });
            navigate(page.to, { state: page.state });
         } catch (err) {
            const view = describeOtpError(err, 'sms');
            // No text code for a sign-in: someone whose only way in is this number can get a link on Messenger.
            if (requestMode === 'signin' && !view.nonPh && !view.noAccount) setMessengerLinkPhone(check.e164);
            if (view.nonPh) redirectNonPh('hook');
            else if (view.noAccount) {
               setNoAccount(true);
               setError(view.message);
            } else if (view.switchToEmail) {
               setStayOnEmail(true);
               switchTo('email', { message: view.message });
            } else setError(view.message);
         } finally {
            setIsSending(false);
         }
         return;
      }

      const email = value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
         // A number typed on sign-up: say why nothing happens, in their words.
         setError(mode === 'signup' && !smsSignup && looksLikePhone(value) ? SIGNUP_NEEDS_EMAIL_MESSAGE : 'Enter your email address.');
         return;
      }
      if (import.meta.env.PROD && facebookInApp) {
         posthog.capture(mode === 'signup' ? 'signup_inapp_email_submitted' : 'signin_inapp_email_submitted', {
            app: inApp.appName,
            os: inApp.os
         });
      }
      setEmailTaken(false);
      if (requestMode === 'signup' && guestSignupEnabled) {
         setIsSending(true);
         try {
            await dispatch(startGuestSignup({ email })).unwrap();
            if (import.meta.env.PROD) posthog.capture('guest_signup_started', { in_app_browser: inAppName(inApp) });
            navigate(GUEST_CREATED_PATH, { replace: true });
         } catch (err) {
            if ((err as { name?: string })?.name === new GuestEmailTakenError().name) {
               setEmailTaken(true);
               setError('This email already has a Moodeng account. We can email you a code to sign in.');
            } else {
               setError(describeOtpError(err, 'email').message);
            }
         } finally {
            setIsSending(false);
         }
         return;
      }
      setIsSending(true);
      try {
         await dispatch(requestOtpCode({ channel: 'email', email, mode: requestMode })).unwrap();
         emailCooldown.startCooldown();
         sessionStorage.setItem(PENDING_VERIFICATION_EMAIL_KEY, email);
         savePendingCode({ channel: 'email', target: email, mode: requestMode });
         trackRequested('email', email);
         const page = codePage({ email });
         navigate(page.to, { state: page.state });
      } catch (err) {
         const view = describeOtpError(err, 'email');
         setNoAccount(Boolean(view.noAccount));
         setError(view.message);
      } finally {
         setIsSending(false);
      }
   };

   const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      void send(mode);
   };

   const browserName = inApp.os === 'ios' ? 'Safari' : 'Chrome';
   const helper = isSms
      ? smsCodes
         ? "Globe, TM or DITO number. We'll text you a code."
         : 'We send a sign-in link to your Messenger.'
      : mode === 'signup' && guestSignupEnabled
        ? // Email-first sign-up: no code now; they confirm the email after they're approved.
          'Used Google before? Type the same Gmail. No code needed now.'
        : inApp.isInApp
          ? "Used Google before? Type your Gmail and we'll email you a code."
          : "We'll email you a code.";

   return (
      <form onSubmit={handleSubmit} className="flex w-full max-w-[400px] flex-col gap-3" noValidate>
         <label
            htmlFor="otp-input"
            className={compact ? 'sr-only' : 'text-base font-semibold tracking-[-0.02em] text-[#040033] dark:text-[#F8F4FF]'}
         >
            {isSms ? 'Mobile number' : 'Email address'}
         </label>
         <div
            className={`flex h-14 items-center gap-2 rounded-2xl border border-[#B5ACBE] bg-[#FBFAFD] pl-1.5 ${compactArrow ? 'pr-1.5' : 'pr-4'} shadow-[0_2px_4px_rgba(27,28,29,0.04)] focus-within:border-[#8336F0] dark:border-[#3D2D5A] dark:bg-[#1E1530]`}
         >
            <button
               type="button"
               onClick={() => (smsEnabled ? switchTo(isSms ? 'email' : 'sms') : undefined)}
               disabled={!smsEnabled}
               aria-label={smsEnabled ? (isSms ? 'Using phone. Switch to email' : 'Using email. Switch to phone') : 'Email'}
               className="flex h-11 shrink-0 items-center gap-1 rounded-xl bg-[#F2EEF7] px-2.5 text-base font-semibold text-[#250650] disabled:cursor-default dark:bg-[#2A1D40] dark:text-[#F8F4FF]"
            >
               {isSms ? <PhFlag /> : <span aria-hidden>✉️</span>}
               {isSms ? <span>+63</span> : null}
               {/* Compact phone box: no ▾ ("Use email instead" sits right under it), so the number has room. */}
               {smsEnabled && !compactArrow ? <ChevronDown className="h-4 w-4 text-[#70617F]" aria-hidden /> : null}
            </button>
            <input
               id="otp-input"
               ref={inputRef}
               type={isSms ? 'tel' : 'email'}
               inputMode={isSms ? 'tel' : 'email'}
               autoComplete={isSms ? 'tel-national' : 'email'}
               placeholder={isSms ? '0917 123 4567' : 'you@example.com'}
               value={value}
               onChange={handleChange}
               enterKeyHint="send"
               aria-invalid={error ? true : undefined}
               aria-describedby={[showsHelp ? 'otp-help' : '', error ? 'otp-error' : ''].filter(Boolean).join(' ') || undefined}
               className="min-w-0 flex-1 bg-transparent text-base text-[#040033] outline-none placeholder:text-[#70617F] dark:text-[#F0EAFF] dark:placeholder:text-[#6B5880]"
            />
            {compactArrow && networkOk ? (
               <span className="shrink-0 whitespace-nowrap rounded-full bg-[#E9F6EE] px-1.5 py-0.5 text-[11px] font-bold text-[#1B5E36] dark:bg-[#12301F] dark:text-[#8FE0AE]">
                  {network === 'globe' ? 'Globe ✓' : 'DITO ✓'}
               </span>
            ) : null}
            {compactArrow ? (
               <button
                  key="arrow-submit"
                  type="submit"
                  disabled={isSending}
                  aria-label={isSms ? (smsCodes ? 'Text me a code' : 'Get my sign-in link') : 'Email me a code'}
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white transition-opacity hover:opacity-95 disabled:opacity-70 ${
                     readyToSend ? 'bg-[#6010D2]' : 'bg-[#CFC6DA] dark:bg-[#3D2D5A]'
                  }`}
               >
                  {isSending ? (
                     <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden />
                  ) : (
                     <ArrowRight className="h-5 w-5" aria-hidden />
                  )}
               </button>
            ) : null}
         </div>
         {!showsHelp ? null : isSms && networkOk ? (
            <p
               id="otp-help"
               role="status"
               className="rounded-2xl bg-[#E9F6EE] px-4 py-2.5 text-sm font-semibold leading-5 text-[#1B5E36] dark:bg-[#12301F] dark:text-[#8FE0AE]"
            >
               <span aria-hidden>✓ </span>
               {network === 'globe' ? "Globe or TM number · we'll text you a code" : "DITO number · we'll text you a code"}
            </p>
         ) : isSms && smartBlocked ? (
            <p
               id="otp-help"
               role="status"
               className="rounded-2xl bg-[#FDF1E3] px-4 py-2.5 text-sm font-semibold leading-5 text-[#7A4508] dark:bg-[#2A1E0A] dark:text-[#F3C77A]"
            >
               <span aria-hidden>✕ </span>
               Smart number · we can&apos;t text Smart yet
            </p>
         ) : (
            <p id="otp-help" className="text-sm leading-5 text-[#5b5470] dark:text-[#A89BB8]">
               {helper}
            </p>
         )}

         {notice ? (
            <p
               role="status"
               className="rounded-2xl border border-[#F8E08A] bg-[#FFF9E0] px-4 py-3 text-sm font-semibold leading-5 text-[#6B5500] dark:border-[#4A3D10] dark:bg-[#2A230A] dark:text-[#F8D860]"
            >
               {notice}
            </p>
         ) : null}
         {error ? (
            <div
               id="otp-error"
               role="alert"
               className="rounded-2xl border border-[#FFD2D8] bg-[#FFF0F2] px-4 py-3 text-sm font-semibold leading-5 text-[#B60413] dark:border-[#4A1A20] dark:bg-[#2A0F14] dark:text-[#FF8090]"
            >
               <p>{error}</p>
               {emailTaken ? (
                  <button
                     type="button"
                     onClick={() => void send('signin')}
                     className="mt-2 rounded-xl bg-[#6010D2] px-3 py-2 text-sm font-semibold text-white"
                  >
                     Email me a code
                  </button>
               ) : null}
               {noAccount ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                     <button
                        type="button"
                        onClick={() => void send('signup')}
                        className="rounded-xl bg-[#6010D2] px-3 py-2 text-sm font-semibold text-white"
                     >
                        Create account
                     </button>
                     {smsEnabled ? (
                        <button
                           type="button"
                           onClick={() => switchTo(isSms ? 'email' : 'sms')}
                           className="rounded-xl border border-[#B5ACBE] bg-white px-3 py-2 text-sm font-semibold text-[#250650] dark:bg-transparent dark:text-[#F8F4FF]"
                        >
                           {isSms ? 'Use email instead' : 'Use phone instead'}
                        </button>
                     ) : null}
                  </div>
               ) : null}
            </div>
         ) : null}

         {messengerSigninOn && messengerLinkPhone ? (
            <Link
               to={MESSENGER_SIGNIN_PATH}
               state={{ phone: messengerLinkPhone }}
               className="flex h-12 w-full items-center justify-center rounded-2xl border border-[#8336F0] text-[15px] font-semibold text-[#6010D2] transition hover:bg-[#F2EAFE] dark:text-[#C084FC] dark:hover:bg-[#2A1D40]"
            >
               {MESSENGER_SIGNIN_OFFER}
            </Link>
         ) : null}

         {smartBlocked ? (
            <button
               key="smart-use-email"
               type="button"
               onClick={(e) => {
                  // This button turns into the submit button on re-render; without this the same tap
                  // would also submit the (now empty) email form.
                  e.preventDefault();
                  setStayOnEmail(true);
                  switchTo('email');
               }}
               className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold tracking-[-0.02em] text-[#FDFCFD] transition-opacity hover:opacity-95"
               style={{ backgroundColor: '#6010D2' }}
            >
               {mode === 'signup' ? 'Sign up with email' : 'Log in with email'}
            </button>
         ) : compactArrow ? null : (
            <button
               key="submit"
               type="submit"
               disabled={isSending}
               className={`flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold tracking-[-0.02em] transition-opacity hover:opacity-95 disabled:opacity-70 ${
                  quietSubmit
                     ? 'border-2 border-[#6010D2] bg-transparent text-[#6010D2] dark:border-[#C084FC] dark:text-[#C084FC]'
                     : 'bg-[#6010D2] text-[#FDFCFD]'
               }`}
            >
               {isSending ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden /> : null}
               {isSending
                  ? 'Sending…'
                  : mode === 'signup'
                    ? 'Continue'
                    : isSms
                      ? smsCodes
                         ? 'Text me a code'
                         : 'Get my sign-in link'
                      : compact
                        ? 'Send code'
                        : 'Email me a code'}
            </button>
         )}

         {/* One line of "instead" links: phone screen offers email; email screen offers phone and,
             on sign-in, a password (passwords go with an email). */}
         {offerSwitch || (onUsePassword && !isSms) ? (
            <p className="self-center text-center text-sm text-[#70617F] dark:text-[#A89BB8]">
               Use{' '}
               {offerSwitch ? (
                  <button
                     type="button"
                     onClick={() => switchTo(isSms ? 'email' : 'sms')}
                     className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] font-semibold text-[#6010D2] underline underline-offset-4 dark:text-[#C084FC]"
                  >
                     {isSms ? 'email' : 'phone number'}
                  </button>
               ) : null}
               {offerSwitch && onUsePassword && !isSms ? ' or ' : null}
               {onUsePassword && !isSms ? (
                  <button
                     type="button"
                     onClick={onUsePassword}
                     className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] font-semibold text-[#6010D2] underline underline-offset-4 dark:text-[#C084FC]"
                  >
                     password
                  </button>
               ) : null}{' '}
               instead
            </p>
         ) : null}

         {/* Not in Facebook/Messenger: kept short there (George, 2026-10-19). */}
         {inApp.isInApp && !facebookInApp ? (
            <p className="text-center text-xs leading-5 text-[#70617F] dark:text-[#A89BB8]">
               Signed up with Telegram or LINE?{' '}
               {inApp.os === 'android' ? (
                  <a
                     href={buildAndroidIntentUrl(window.location.href)}
                     className="font-semibold text-[#6010D2] underline underline-offset-2 dark:text-[#C084FC]"
                  >
                     Open in Chrome
                  </a>
               ) : (
                  <button
                     type="button"
                     onClick={() => openInSafari(window.location.href, inApp)}
                     className="font-semibold text-[#6010D2] underline underline-offset-2 dark:text-[#C084FC]"
                  >
                     {`Open in ${browserName}`}
                  </button>
               )}
               .
            </p>
         ) : null}
      </form>
   );
}
