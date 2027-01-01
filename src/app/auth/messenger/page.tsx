import { type FormEvent, type JSX, useEffect, useMemo, useRef, useState } from 'react';

import { ArrowLeft, HelpCircle, LoaderCircle } from 'lucide-react';
import posthog from 'posthog-js';
import { useDispatch } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { MessengerGlyph, messengerSupportLinkProps } from '@/components/support/MessengerChatButton';
import { ThemeToggle } from '@/components/ThemeToggle';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import {
   askForMessengerSigninLink,
   MESSENGER_SIGNIN_COPY,
   MESSENGER_SIGNIN_PATH,
   messengerSigninLanguage,
   messengerSigninTokenFrom,
   openMessengerSigninLink
} from '@/lib/messengerSignin';
import { readPendingCode } from '@/lib/pendingCode';
import { checkPhPhone, formatPhLocal } from '@/lib/phoneAuth';
import { getPostSignInPath } from '@/lib/postSignInPath';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { clearPreviousAccountData, fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';

// Two screens on one address.
//   /auth/messenger            "Sign in with Messenger": type the number, then send us hi on Messenger.
//   /auth/messenger?token=…    the link from our Messenger reply: signs in at once, on the device that opened it.
// Why, and what keeps it safe: src/lib/messengerSignin.ts.

type LinkProblem = 'used' | 'expired' | 'unknown' | 'failed';

const roundButton =
   'flex h-11 w-11 items-center justify-center rounded-full bg-[#FDFCFD] text-[#6010D2] shadow-[0_8px_24px_rgba(36,14,62,0.08)] transition hover:bg-[#F2EAFE] dark:bg-[#1E1530] dark:text-[#C084FC] dark:hover:bg-[#2A1D40]';
const mainButton =
   'flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#6010D2] text-base font-semibold tracking-[-0.02em] text-[#FDFCFD] transition hover:opacity-95 disabled:bg-[#BDB5C7] disabled:text-[#FDFCFD] dark:disabled:bg-[#2D1F4A] dark:disabled:text-[#6B5880]';
const quietLink = 'text-base font-semibold text-[#6010D2] underline underline-offset-2 dark:text-[#C084FC]';

export default function MessengerSignInPage(): JSX.Element {
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();
   const location = useLocation();
   const copy = MESSENGER_SIGNIN_COPY[messengerSigninLanguage(useOptionalLocalization()?.locale)];

   // Read once: the secret leaves the address bar before anything else runs.
   const token = useMemo(() => messengerSigninTokenFrom(window.location.search), []);
   const [linkProblem, setLinkProblem] = useState<LinkProblem | null>(null);
   const openedRef = useRef(false);

   useEffect(() => {
      if (!token || openedRef.current) return;
      // The link works once: a second run of this effect must not spend it again.
      openedRef.current = true;
      window.history.replaceState(window.history.state, '', MESSENGER_SIGNIN_PATH);

      const run = async () => {
         const supabase = getSupabaseBrowserClient();
         const { data: before } = await supabase.auth.getSession();
         const opened = await openMessengerSigninLink(token);
         if (import.meta.env.PROD) posthog.capture('messenger_signin_link_opened', { result: opened.ok ? 'signed_in' : opened.reason });
         if (!opened.ok) {
            setLinkProblem(opened.reason);
            return;
         }
         const { data: stored, error: sessionError } = await supabase.auth.setSession(opened.session);
         if (sessionError || !stored.session) {
            setLinkProblem('failed');
            return;
         }
         // Another account was signed in on this device: its saved data must not show under this one.
         if (before.session && before.session.user.id !== stored.session.user.id) clearPreviousAccountData();
         const user = await dispatch(fetchUser()).unwrap();
         const nextPath = user.userRole
            ? await getPostSignInPath({ id: user.id, accountStatus: user.accountStatus ?? undefined, userRole: user.userRole })
            : '/onboarding/role';
         navigate(nextPath, { replace: true });
      };
      run().catch(() => setLinkProblem('failed'));
   }, [token, dispatch, navigate]);

   // The number they already typed on the sign-in screen, or the one a code was last sent to.
   const startPhone = useMemo(() => {
      const fromPage = (location.state as { phone?: unknown } | null)?.phone;
      if (typeof fromPage === 'string' && checkPhPhone(fromPage).kind === 'ok') return fromPage;
      const pending = readPendingCode();
      return pending?.channel === 'sms' && checkPhPhone(pending.target).kind === 'ok' ? pending.target : '';
   }, [location.state]);
   const [phone, setPhone] = useState(() => (startPhone ? formatPhLocal(startPhone) : ''));
   const [step, setStep] = useState<'ask' | 'send'>('ask');
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const messengerLink = messengerSupportLinkProps('signin_link', copy.firstMessage);
   // The log-in box sent them here with their number: ask at once, they already tapped for it.
   const [asksNow, setAsksNow] = useState(() => !token && startPhone !== '' && (location.state as { ask?: unknown } | null)?.ask === true);
   const askedRef = useRef(false);

   const ask = async () => {
      if (busy) return;
      const check = checkPhPhone(phone);
      if (check.kind !== 'ok') {
         setError(copy.badNumber);
         return;
      }
      setError(null);
      setBusy(true);
      const arrived = await askForMessengerSigninLink(check.e164);
      setBusy(false);
      if (import.meta.env.PROD) posthog.capture('messenger_signin_link_asked', { arrived });
      if (!arrived) {
         setError(copy.askFailed);
         return;
      }
      setStep('send');
   };

   useEffect(() => {
      if (!asksNow || askedRef.current) return;
      askedRef.current = true;
      // Once: a reload or Back must not ask again by itself.
      navigate(MESSENGER_SIGNIN_PATH, { replace: true, state: { phone: startPhone } });
      void ask().finally(() => setAsksNow(false));
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
   }, []);

   const shell = (content: JSX.Element) => (
      <div className="min-h-screen bg-[#FBFAFD] px-4 py-4 text-[#040033] dark:bg-[#0D0B14] dark:text-[#F0EAFF] sm:px-6 sm:py-10">
         <div className="mx-auto flex w-full max-w-[480px] flex-col">
            <div className="mb-3 flex items-center justify-between">
               <Link to="/sign-in?with=phone" className={roundButton} aria-label={copy.back}>
                  <ArrowLeft className="h-5 w-5" />
               </Link>
               <div className="flex items-center gap-2">
                  <ThemeToggle />
                  <Link to="/support/faq" className={roundButton} aria-label="Help">
                     <HelpCircle className="h-5 w-5" />
                  </Link>
               </div>
            </div>
            <main>
               <section className="rounded-[28px] border border-[#E7D8FF] bg-[#FDFCFD] px-5 py-6 shadow-[0_18px_50px_rgba(36,14,62,0.08)] dark:border-[#2D1F4A] dark:bg-[#160F28] sm:px-7">
                  {content}
               </section>
            </main>
         </div>
      </div>
   );

   const heading = (text: string) => (
      <div className="mb-4 flex items-center gap-3">
         <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#DCC7FF] bg-white p-3 dark:border-[#2D1F4A] dark:bg-[#1E1530]">
            <MessengerGlyph />
         </span>
         <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] text-[#040033] [text-wrap:balance] dark:text-[#F0EAFF]">
            {text}
         </h1>
      </div>
   );

   if (token) {
      if (!linkProblem) {
         return shell(
            <div className="flex flex-col items-center gap-4 py-8 text-center" role="status">
               <LoaderCircle className="h-8 w-8 animate-spin text-[#6010D2] dark:text-[#C084FC]" aria-hidden />
               <p className="text-xl font-semibold tracking-[-0.02em]">{copy.opening}</p>
            </div>
         );
      }
      return shell(
         <>
            {heading(copy[linkProblem])}
            <Link to={MESSENGER_SIGNIN_PATH} reloadDocument className={mainButton}>
               {copy.newLink}
            </Link>
            <p className="mt-5 text-center">
               <Link to="/sign-in" className={quietLink}>
                  {copy.back}
               </Link>
            </p>
         </>
      );
   }

   if (asksNow) {
      return shell(
         <div className="flex flex-col items-center gap-4 py-8 text-center" role="status">
            <LoaderCircle className="h-8 w-8 animate-spin text-[#6010D2] dark:text-[#C084FC]" aria-hidden />
            <p className="text-xl font-semibold tracking-[-0.02em]">{copy.asking}</p>
         </div>
      );
   }

   if (step === 'send') {
      return shell(
         <>
            {heading(copy.sendTitle)}
            <p className="text-lg leading-7 text-[#4D4359] dark:text-[#A89BB8]">{copy.sendBody}</p>
            <a {...messengerLink} className={`${mainButton} mt-6`}>
               {copy.openMessenger}
            </a>
            <p className="mt-5 text-base leading-6 text-[#4D4359] dark:text-[#A89BB8]">{copy.noLink}</p>
            <p className="mt-4">
               <button type="button" onClick={() => setStep('ask')} className={quietLink}>
                  {copy.otherNumber}
               </button>
            </p>
            <p className="mt-4">
               <Link to="/sign-in?with=facebook" className={quietLink}>
                  {copy.otherWay}
               </Link>
            </p>
         </>
      );
   }

   return shell(
      <form
         onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void ask();
         }}
         noValidate
      >
         {heading(copy.askTitle)}
         <p className="text-lg leading-7 text-[#4D4359] dark:text-[#A89BB8]">{copy.askBody}</p>
         <label
            htmlFor="messenger-signin-phone"
            className="mt-6 block text-base font-semibold tracking-[-0.02em] text-[#040033] dark:text-[#F0EAFF]"
         >
            {copy.numberLabel}
         </label>
         <input
            id="messenger-signin-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="0917 123 4567"
            value={phone}
            onChange={(event) => {
               setPhone(event.target.value);
               setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'messenger-signin-error' : undefined}
            className="mt-2 h-14 w-full rounded-2xl border border-[#B5ACBE] bg-[#FBFAFD] px-4 text-xl font-semibold tracking-[-0.01em] text-[#040033] shadow-[0_2px_4px_rgba(27,28,29,0.04)] outline-none placeholder:font-medium placeholder:text-[#8A7F96] focus:border-[#6010D2] focus:ring-2 focus:ring-[#E7D8FF] dark:border-[#3D2D5A] dark:bg-[#1E1530] dark:text-[#F0EAFF] dark:focus:ring-[#3D2D5A]"
         />
         {error ? (
            <p
               id="messenger-signin-error"
               role="alert"
               className="mt-3 rounded-2xl border border-[#FFD2D8] bg-[#FFF0F2] px-4 py-3 text-base font-semibold leading-6 text-[#B60413] dark:border-[#4A1A20] dark:bg-[#2A0F14] dark:text-[#FF8090]"
            >
               {error}
            </p>
         ) : null}
         <button type="submit" disabled={busy} className={`${mainButton} mt-5`}>
            {busy ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden /> : null}
            {busy ? copy.asking : copy.askButton}
         </button>
      </form>
   );
}
