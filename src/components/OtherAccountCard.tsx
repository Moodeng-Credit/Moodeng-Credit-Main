import { useMemo } from 'react';

import { detectInAppBrowser, openInChrome } from '@/lib/inAppBrowser';
import { type OtherAccount, type OtherAccountLang, otherAccountText, otherSignInPath } from '@/lib/otherAccount';

// Two accounts, one person (lib/otherAccount). One kind card, one purple button, nothing red; fits 320×568.
//   signup  — "You already have a Moodeng account" · "It's the one with your phone number ••••1234." ·
//             [Sign in to that account] · This isn't me
//   cashout — "Your $15 is on your other account" · "Sign in with your phone number ••••1234 to cash out." ·
//             [Sign in to that account] · (inside Facebook / Messenger) Open in Chrome
export interface OtherAccountCardProps {
   variant: 'signup' | 'cashout';
   info: OtherAccount;
   lang: OtherAccountLang;
   busy?: boolean;
   onSignIn: () => void;
   /** Sign-up card only: the quiet "This isn't me" link. */
   onNotMe?: () => void;
   className?: string;
}

const ART = { signup: '/hippos/connect/hello.webp', cashout: '/hippos/connect/cashout.webp' };

export default function OtherAccountCard({ variant, info, lang, busy = false, onSignIn, onNotMe, className = '' }: OtherAccountCardProps) {
   const inApp = useMemo(() => detectInAppBrowser(), []);
   const title = otherAccountText(variant === 'signup' ? 'signupTitle' : 'cashoutTitle', lang, info);
   const line = otherAccountText(variant === 'signup' ? 'signupWhich' : 'cashoutHow', lang, info);
   // Inside Facebook / Messenger / Instagram the sign-in works better in the phone's own browser.
   const showBrowserHint = variant === 'cashout' && inApp.isInApp;
   const chromeTarget = () => `${window.location.origin}${otherSignInPath(info.method)}`;

   return (
      <section
         data-testid={`other-account-${variant}`}
         className={`rounded-[20px] bg-white px-5 pb-5 pt-4 text-center shadow-[0_2px_12px_rgba(64,0,128,0.08)] dark:bg-[#17121F] ${className}`}
      >
         <img src={ART[variant]} alt="" className="mx-auto h-[88px] w-auto object-contain" />
         <h2 className="mt-2 text-[22px] font-bold leading-[1.2] tracking-[-0.03em] text-[#040033] dark:text-[#F0EAFF]">{title}</h2>
         <p className="mt-2 text-base leading-6 text-[#4B3F5C] dark:text-[#C9BEDA]">{line}</p>
         <button
            type="button"
            onClick={onSignIn}
            disabled={busy}
            className="mt-5 h-14 w-full rounded-2xl text-base font-semibold tracking-[-0.02em] text-[#FDFCFD] transition-opacity hover:opacity-95 disabled:opacity-70"
            style={{ backgroundColor: '#6010D2' }}
         >
            {busy ? otherAccountText('busy', lang) : otherAccountText('signIn', lang)}
         </button>
         {variant === 'signup' && onNotMe ? (
            <button
               type="button"
               onClick={onNotMe}
               disabled={busy}
               className="mt-4 text-sm font-medium text-[#70617F] underline underline-offset-4 dark:text-[#A89BB8]"
            >
               {otherAccountText('notMe', lang)}
            </button>
         ) : null}
         {showBrowserHint ? (
            inApp.os === 'android' ? (
               <button
                  type="button"
                  onClick={() => openInChrome(chromeTarget(), inApp)}
                  className="mt-4 text-sm font-medium text-[#6010D2] underline underline-offset-4 dark:text-[#C084FC]"
               >
                  {otherAccountText('openChrome', lang)}
               </button>
            ) : (
               <p className="mt-4 text-sm leading-5 text-[#70617F] dark:text-[#A89BB8]">{otherAccountText('iosHint', lang)}</p>
            )
         ) : null}
      </section>
   );
}
