import { useEffect, useState } from 'react';

import posthog from 'posthog-js';
import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';

import { useSwitchToOtherAccount } from '@/hooks/useOtherAccount';

import { useLocalization } from '@/i18n';
import {
   accountMergeText,
   checkMerge,
   clearMergeTicket,
   declineMerge,
   fetchMergeOffer,
   finishMerge,
   type MergeOffer,
   moveLine,
   NO_MERGE_OFFER,
   offerLine,
   readMergeTicket,
   saveMergeTicket,
   startMerge
} from '@/lib/accountMerge';
import type { OtherAccountLang } from '@/lib/otherAccount';
import type { RootState } from '@/store/store';

// Move Facebook to the account that matters (lib/accountMerge, switch account_merge). Two cards, one over the page:
//   1. On the empty Facebook account: "Already have a Moodeng account?" [Sign in to my other account] · No, this
//      is my only account.
//   2. Back on the other account: "Use Facebook for this account?" [Connect Facebook] · Not now.
// The server decides who sees card 1 and whether card 2's ticket is good; otherwise this renders nothing.

const QUIET_PATHS = /^\/(sign-in|sign-up|sign-out|login|signup|auth|auth-success|admin|reset-password|forgot-password|mfa-challenge)(\/|$)/;

// One offer check per account per page load (the gate remounts on every page).
const offers = new Map<string, Promise<MergeOffer>>();
const declined = new Set<string>();

const track = (event: string, properties: Record<string, unknown> = {}) => {
   try {
      posthog.capture(event, properties);
   } catch {
      // Analytics off: the cards work the same.
   }
};

function MergeCard({
   title,
   line,
   button,
   no,
   busy,
   error,
   lang,
   testId,
   onYes,
   onNo
}: {
   title: string;
   line: string;
   button: string;
   no: string;
   busy: boolean;
   error: string;
   lang: OtherAccountLang;
   testId: string;
   onYes: () => void;
   onNo: () => void;
}) {
   return (
      <div
         role="dialog"
         aria-modal="true"
         aria-label={title}
         className="fixed inset-0 z-[71] flex items-end justify-center overflow-y-auto bg-[#F6F3FA] px-4 pb-6 pt-6 dark:bg-[#08040f] sm:items-center"
      >
         <section
            data-testid={testId}
            className="w-full max-w-[400px] rounded-[20px] bg-white px-5 pb-5 pt-4 text-center shadow-[0_2px_12px_rgba(64,0,128,0.08)] dark:bg-[#17121F]"
         >
            <img src="/hippos/connect/hello.webp" width={366} height={480} alt="" className="mx-auto h-[88px] w-auto object-contain" />
            <h2 className="mt-2 text-[22px] font-bold leading-[1.2] tracking-[-0.03em] text-[#040033] dark:text-[#F0EAFF]">{title}</h2>
            <p className="mt-2 text-base leading-6 text-[#4B3F5C] dark:text-[#C9BEDA]">{line}</p>
            <button
               type="button"
               onClick={onYes}
               disabled={busy}
               className="mt-5 h-14 w-full rounded-2xl text-base font-semibold tracking-[-0.02em] text-[#FDFCFD] transition-opacity hover:opacity-95 disabled:opacity-70"
               style={{ backgroundColor: '#6010D2' }}
            >
               {busy ? accountMergeText('busy', lang) : button}
            </button>
            {error ? <p className="mt-3 text-sm leading-5 text-[#70617F] dark:text-[#A89BB8]">{error}</p> : null}
            <button
               type="button"
               onClick={onNo}
               disabled={busy}
               className="mt-4 text-sm font-medium text-[#70617F] underline underline-offset-4 dark:text-[#A89BB8]"
            >
               {no}
            </button>
         </section>
      </div>
   );
}

export function AccountMergeGate() {
   const user = useSelector((state: RootState) => state.auth.user);
   const { locale } = useLocalization();
   const { pathname } = useLocation();
   const lang: OtherAccountLang = locale === 'fil' ? 'fil' : 'en';
   const userId = user?.id ?? '';
   const quiet = !userId || QUIET_PATHS.test(pathname);

   const [offer, setOffer] = useState<MergeOffer>(NO_MERGE_OFFER);
   const [move, setMove] = useState<{ ticket: string; name: string | null } | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [hidden, setHidden] = useState(false);
   const { go } = useSwitchToOtherAccount();

   // Card 2 first: a ticket from ANOTHER account in this browser.
   useEffect(() => {
      if (quiet) return;
      const t = readMergeTicket();
      if (!t || t.from === userId) return;
      let live = true;
      void checkMerge(t.ticket).then((r) => {
         if (!live) return;
         if (!r.ok) {
            clearMergeTicket();
            return;
         }
         setMove({ ticket: t.ticket, name: r.facebookName });
         track('account_merge_move_shown');
      });
      return () => {
         live = false;
      };
   }, [quiet, userId]);

   // Card 1: only for accounts that aren't approved (the server checks the rest).
   const offerEligible = !quiet && user?.loanAccessStatus !== 'approved' && !declined.has(userId);
   useEffect(() => {
      if (!offerEligible) {
         setOffer(NO_MERGE_OFFER);
         return;
      }
      let live = true;
      let pending = offers.get(userId);
      if (!pending) {
         pending = fetchMergeOffer();
         offers.set(userId, pending);
      }
      void pending.then((o) => {
         if (!live) return;
         setOffer(o);
         if (o.offer) track('account_merge_offer_shown', { method: o.method });
      });
      return () => {
         live = false;
      };
   }, [offerEligible, userId]);

   if (quiet || hidden) return null;

   if (move) {
      return (
         <MergeCard
            testId="account-merge-move"
            lang={lang}
            busy={busy}
            error={error}
            title={accountMergeText('moveTitle', lang)}
            line={moveLine(move.name, locale)}
            button={accountMergeText('moveButton', lang)}
            no={accountMergeText('moveNo', lang)}
            onYes={() => {
               if (busy) return;
               setBusy(true);
               setError('');
               track('account_merge_move_tapped');
               void finishMerge(move.ticket).then((left) => {
                  // On success the page is on its way to Facebook: stay busy.
                  if (left) return;
                  track('account_merge_move_failed');
                  setBusy(false);
                  setError(accountMergeText('failed', lang));
               });
            }}
            onNo={() => {
               track('account_merge_move_skipped');
               clearMergeTicket();
               setMove(null);
               setHidden(true);
            }}
         />
      );
   }

   if (!offer.offer || !offerEligible) return null;

   return (
      <MergeCard
         testId="account-merge-offer"
         lang={lang}
         busy={busy}
         error={error}
         title={accountMergeText('offerTitle', lang)}
         line={offerLine(offer, lang)}
         button={accountMergeText('offerButton', lang)}
         no={accountMergeText('offerNo', lang)}
         onYes={() => {
            if (busy) return;
            setBusy(true);
            track('account_merge_offer_tapped', { method: offer.method });
            void startMerge().then((ticket) => {
               if (ticket) saveMergeTicket(ticket, userId);
               // Signs this account out and opens the other one's sign-in (even without a ticket they get there).
               void go(offer.method, 'merge');
            });
         }}
         onNo={() => {
            track('account_merge_offer_declined');
            declined.add(userId);
            setHidden(true);
            void declineMerge();
         }}
      />
   );
}
